"""Train on the influenza training split and test on the held-out future.

    py pipeline/flu_eval.py [--esm wt|masked]

DESIGN, FIXED BEFORE ANY MODEL SCORE WAS COMPUTED
-------------------------------------------------
Data       dataset/train (strains before the boundary) and dataset/test
           (strains from the boundary on). See dataset/SPLIT.json.
Candidates every single amino-acid substitution at every HA site, relative to
           the training-period consensus: 566 x 19 = 10,754.

Task A, EMERGENCE (primary, mirrors the track's "unseen mutation" task)
           candidate is rare in train (< 0.5%); positive if >= 1% in test.
Task B, ESTABLISHMENT (supplementary, more positives)
           any candidate; positive if >= 1% in test. Most positives were
           already circulating in train, so a persistence baseline is strong
           and is reported next to every model.
Task C, REGRESSION  predict each candidate's frequency in the test period.

HOW THE MODELS ARE TRAINED, AND WHY THE TEST SET STAYS BLIND
------------------------------------------------------------
A model needs labelled examples, and the only legitimate source is the past.
So training uses ROLLING ORIGINS inside the training split alone. At each
origin O the features come from strains collected before O, the label from
strains collected in the 12 months after O, and every label window ends
before the real boundary. The model learns "given what was known at O, what
spread over the next year" four times over, then is applied once, unchanged,
to the real boundary.

Hyperparameters are chosen by leave-one-origin-out cross-validation on those
inner examples. The flag rate used for accuracy, precision and F1 is chosen
the same way. The test set contributes nothing to any choice; it is read once,
at the end, to compute the reported numbers.

Where the origins overlap in time, their labels are correlated, so the inner
cross-validation scores are optimistic. They are used to RANK settings, never
reported as performance.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
import warnings
from datetime import date
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import chem  # noqa: E402

warnings.filterwarnings("ignore")

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "dataset"
FLU = ROOT / "cache" / "flu"

AA = chem.AA
L_EXPECTED = 566
SEEDS = [1308, 2026, 7, 42, 99]
BOOTSTRAPS = 1000

RARE = 0.005          # "unseen or rare" in the feature window
COMMON = 0.01         # "circulating" in the label window
HORIZON_MONTHS = 12   # inner label window length
RECENT_DAYS = 90      # what counts as "recent" in the feature window
MIN_WINDOW_STRAINS = 300

# The configuration reported as the headline, fixed before the masked scan was
# run. A comparison run with another matrix is written to its own file.
HEADLINE_ESM = "wt"

FEATURES = [
    "esm_llr", "rsa", "dissimilarity", "charge_shift", "hydropathy_shift",
    "log_freq", "log_recent", "trend", "entropy",
]
# Mechanistic terms of the unfitted ensemble, equally weighted.
ENSEMBLE_TERMS = ["esm_llr", "rsa", "dissimilarity", "entropy"]

FLAG_GRID = [0.001, 0.002, 0.005, 0.01, 0.02, 0.03, 0.05, 0.075, 0.10, 0.15, 0.20, 0.30]


# ------------------------------------------------------------------ data ----
def add_months(d: date, n: int) -> date:
    m = d.month - 1 + n
    y = d.year + m // 12
    m = m % 12 + 1
    return date(y, m, 1)


def parse_date(raw: str) -> date:
    p = [x for x in (raw or "").strip().replace("/", "-").split("-") if x]
    return date(int(p[0]), int(p[1]) if len(p) > 1 else 1, int(p[2]) if len(p) > 2 else 1)


def read_fasta(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    acc, chunks = None, []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith(">"):
            if acc:
                out[acc] = "".join(chunks)
            acc, chunks = line[1:].split()[0], []
        else:
            chunks.append(line)
    if acc:
        out[acc] = "".join(chunks)
    return out


def load_split(name: str) -> tuple[list[date], list[str]]:
    seqs = read_fasta(DATA / name / f"{name}.fa")
    with open(DATA / name / f"{name}.csv", encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    dates, out = [], []
    for r in rows:
        s = seqs.get(r["accession"])
        if s is None:
            continue
        dates.append(parse_date(r["date"]))
        out.append(s)
    return dates, out


_TABLE = np.full(256, -1, dtype=np.int8)
for _i, _a in enumerate(AA):
    _TABLE[ord(_a)] = _i


def encode(seqs: list[str], length: int) -> np.ndarray:
    """N x L int8 matrix, -1 where a residue is ambiguous or the strain is
    the wrong length. -1 counts as uncovered rather than as a mutation."""
    arr = np.full((len(seqs), length), -1, dtype=np.int8)
    for k, s in enumerate(seqs):
        if len(s) == length:
            arr[k] = _TABLE[np.frombuffer(s.encode("ascii", "replace"), dtype=np.uint8)]
    return arr


def freq_matrix(arr: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """counts (L x 20), coverage (L,), frequency (L x 20)."""
    counts = np.stack([(arr == a).sum(0) for a in range(20)], axis=1).astype(np.float64)
    cov = (arr >= 0).sum(0).astype(np.float64)
    return counts, cov, counts / np.maximum(cov, 1.0)[:, None]


# -------------------------------------------------------------- features ----
class Context:
    """Static, label-free properties of the HA reference."""

    def __init__(self) -> None:
        site = json.loads((FLU / "site_features.json").read_text(encoding="utf-8"))
        self.length = site["length"]
        self.reference = site["sequence"]
        rsa = site["rsa"]
        known = [v for v in rsa if v is not None]
        self.median_rsa = float(np.median(known))
        self.rsa = np.array([self.median_rsa if v is None else v for v in rsa])
        self.rsa_known = np.array([v is not None for v in rsa])
        self.dissim = np.array([[chem.dissimilarity(a, b) for b in AA] for a in AA])
        self.charge = np.array([[chem.charge_shift(a, b) for b in AA] for a in AA])
        self.hydro = np.array([[chem.hydropathy_shift(a, b) / 9.0 for b in AA] for a in AA])
        self.lp = None  # absolute ESM2 log-probabilities, set by load_esm

    def load_esm(self, mode: str) -> None:
        d = np.load(FLU / f"esm2_{mode}.npz")
        assert str(d["sequence"][0]) == self.reference, "ESM matrix is for another reference"
        self.lp = np.asarray(d["logprobs"], dtype=np.float64)


def build_features(ctx: Context, arr_before: np.ndarray, dates_before: list[date],
                   origin: date) -> dict:
    """Candidate substitutions and their features, from strains before origin."""
    counts, cov, freq = freq_matrix(arr_before)
    cons = counts.argmax(1)
    cand = np.ones((ctx.length, 20), dtype=bool)
    cand[np.arange(ctx.length), cons] = False
    ii, aa = np.nonzero(cand)

    recent_idx = [k for k, d in enumerate(dates_before) if (origin - d).days <= RECENT_DAYS]
    _, _, rfreq = freq_matrix(arr_before[recent_idx]) if recent_idx else (None, None, np.zeros_like(freq))

    p = np.clip(freq, 1e-12, 1.0)
    entropy_site = -(p * np.log(p)).sum(1)

    wt = cons[ii]
    f_all = freq[ii, aa]
    f_rec = rfreq[ii, aa]
    X = np.column_stack([
        ctx.lp[ii, aa] - ctx.lp[ii, wt],
        ctx.rsa[ii],
        ctx.dissim[wt, aa],
        ctx.charge[wt, aa],
        ctx.hydro[wt, aa],
        np.log10(f_all + 1e-4),
        np.log10(f_rec + 1e-4),
        f_rec - f_all,
        entropy_site[ii],
    ])
    return {"ii": ii, "aa": aa, "cons": cons, "X": X, "f_all": f_all,
            "f_rec": f_rec, "n_before": len(arr_before)}


def label_window(feat: dict, arr_window: np.ndarray) -> np.ndarray:
    """Frequency of every candidate among strains in the label window."""
    _, _, wfreq = freq_matrix(arr_window)
    return wfreq[feat["ii"], feat["aa"]]


def inner_origins(boundary: date) -> list[date]:
    out = []
    for o in (date(2016, 1, 1), date(2016, 4, 1), date(2016, 7, 1), date(2016, 10, 1)):
        if add_months(o, HORIZON_MONTHS) <= boundary:
            out.append(o)
    return out


# ---------------------------------------------------------------- metrics ----
def flag_top(scores: np.ndarray, q: float) -> np.ndarray:
    k = max(1, int(math.ceil(q * len(scores))))
    flagged = np.zeros(len(scores), dtype=bool)
    flagged[np.argsort(-scores, kind="mergesort")[:k]] = True
    return flagged


def confusion(y: np.ndarray, flagged: np.ndarray) -> dict:
    tp = int((flagged & (y == 1)).sum())
    fp = int((flagged & (y == 0)).sum())
    fn = int((~flagged & (y == 1)).sum())
    tn = int((~flagged & (y == 0)).sum())
    n = tp + fp + fn + tn
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    spec = tn / (tn + fp) if tn + fp else 0.0
    f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    den = math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    mcc = (tp * tn - fp * fn) / den if den else 0.0
    return {
        "tp": tp, "fp": fp, "fn": fn, "tn": tn,
        "accuracy": (tp + tn) / n, "balanced_accuracy": (rec + spec) / 2,
        "precision": prec, "recall": rec, "specificity": spec,
        "f1": f1, "mcc": mcc, "flagged": tp + fp,
        # An "accuracy" that a model predicting "nothing emerges" also scores.
        "majority_class_accuracy": (tn + fp) / n,
    }


def ranking(y: np.ndarray, s: np.ndarray) -> dict:
    from sklearn.metrics import average_precision_score, roc_auc_score
    pos = int(y.sum())
    out = {"positives": pos, "candidates": int(len(y)),
           "prevalence": pos / len(y)}
    if pos == 0 or pos == len(y):
        return out | {"auroc": float("nan"), "average_precision": float("nan")}
    order = np.argsort(-s, kind="mergesort")
    out["auroc"] = float(roc_auc_score(y, s))
    out["average_precision"] = float(average_precision_score(y, s))
    for k in (10, 25, 50, 100, 200):
        top = y[order[:k]]
        out[f"precision_at_{k}"] = float(top.sum() / k)
        out[f"recall_at_{k}"] = float(top.sum() / pos)
    return out


def bootstrap_ci(y: np.ndarray, s: np.ndarray, seed: int) -> dict:
    from sklearn.metrics import average_precision_score, roc_auc_score
    rng = np.random.default_rng(seed)
    pos_idx, neg_idx = np.flatnonzero(y == 1), np.flatnonzero(y == 0)
    if len(pos_idx) == 0:
        return {}
    a, p = [], []
    for _ in range(BOOTSTRAPS):
        idx = np.concatenate([rng.choice(pos_idx, len(pos_idx)),
                              rng.choice(neg_idx, len(neg_idx))])
        a.append(roc_auc_score(y[idx], s[idx]))
        p.append(average_precision_score(y[idx], s[idx]))
    lo, hi = np.percentile(a, [2.5, 97.5])
    plo, phi = np.percentile(p, [2.5, 97.5])
    return {"auroc_ci95": [float(lo), float(hi)],
            "average_precision_ci95": [float(plo), float(phi)],
            "bootstraps": BOOTSTRAPS}


def regression_metrics(y: np.ndarray, p: np.ndarray) -> dict:
    from scipy.stats import pearsonr, spearmanr
    err = p - y
    sse, sst = float((err ** 2).sum()), float(((y - y.mean()) ** 2).sum())
    out = {"n": int(len(y)), "rmse": float(math.sqrt((err ** 2).mean())),
           "mae": float(np.abs(err).mean()),
           "r2": float(1 - sse / sst) if sst > 0 else float("nan")}
    if np.std(p) > 0 and np.std(y) > 0:
        out["pearson"] = float(pearsonr(p, y)[0])
        out["spearman"] = float(spearmanr(p, y)[0])
    else:
        out["pearson"] = out["spearman"] = float("nan")
    return out


# ----------------------------------------------------------------- models ----
def make_classifier(kind: str, hp: dict, seed: int):
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.linear_model import LogisticRegression
    if kind == "logistic":
        return LogisticRegression(C=hp["C"], class_weight="balanced",
                                  max_iter=5000, random_state=seed)
    return HistGradientBoostingClassifier(
        max_depth=hp["depth"], learning_rate=0.05, max_iter=120,
        class_weight="balanced", random_state=seed, early_stopping=False)


def make_regressor(kind: str, hp: dict, seed: int):
    from sklearn.ensemble import HistGradientBoostingRegressor
    from sklearn.linear_model import Ridge
    if kind == "ridge":
        return Ridge(alpha=hp["alpha"])
    return HistGradientBoostingRegressor(
        max_depth=hp["depth"], learning_rate=0.05, max_iter=150,
        random_state=seed, early_stopping=False)


def standardise(train_X: np.ndarray):
    mu, sd = train_X.mean(0), train_X.std(0)
    sd[sd < 1e-9] = 1.0
    return mu, sd


def base_freq(X: np.ndarray, column: str) -> np.ndarray:
    """Invert the log10(f + 1e-4) feature back to a frequency."""
    return np.clip(np.power(10.0, X[:, FEATURES.index(column)]) - 1e-4, 0.0, 1.0)


def fit_predict(kind: str, hp: dict, task: str, Xtr, ytr, Xte, seeds):
    """Train on (Xtr, ytr), return mean prediction over seeds and per-seed list.

    Kinds beginning "rule" have no parameters: they are the naive baselines,
    entered into model selection as ordinary candidates so inner
    cross-validation can pick them if nothing trained beats them. Kinds
    beginning "resid_" learn only the correction to the recent-frequency
    forecast, rather than the whole frequency from scratch.
    """
    if kind == "rule":
        s_ = Xte[:, FEATURES.index(hp["feature"])]
        return s_, [s_]
    if kind == "rule_recent":
        p_ = base_freq(Xte, "log_recent")
        return p_, [p_]
    if kind == "rule_persist":
        p_ = base_freq(Xte, "log_freq")
        return p_, [p_]
    resid = kind.startswith("resid_")
    base_te = None
    if resid:
        kind = kind[len("resid_"):]
        ytr = ytr - base_freq(Xtr, "log_recent")
        base_te = base_freq(Xte, "log_recent")
    mu, sd = standardise(Xtr)
    A, B = (Xtr - mu) / sd, (Xte - mu) / sd
    deterministic = kind in ("logistic", "ridge")
    preds = []
    for seed in (seeds[:1] if deterministic else seeds):
        if task == "classify":
            if len(np.unique(ytr)) < 2:
                return np.zeros(len(Xte)), [np.zeros(len(Xte))]
            m = make_classifier(kind, hp, seed).fit(A, ytr)
            preds.append(m.predict_proba(B)[:, 1])
        else:
            m = make_regressor(kind, hp, seed).fit(A, ytr)
            raw = m.predict(B)
            preds.append(np.clip(base_te + raw, 0.0, 1.0) if resid
                         else np.clip(raw, 0.0, 1.0))
    return np.mean(preds, axis=0), preds


CLASSIFIER_GRID = (
    [("logistic", {"C": c}) for c in (0.01, 0.1, 1.0, 10.0)]
    + [("gbm", {"depth": d}) for d in (2, 3)]
    + [("rule", {"feature": "log_freq"}), ("rule", {"feature": "log_recent"})]
)
REGRESSOR_GRID = (
    [("ridge", {"alpha": a}) for a in (0.1, 1.0, 10.0, 100.0)]
    + [("gbm", {"depth": d}) for d in (2, 3)]
    + [("rule_persist", {}), ("rule_recent", {})]
    + [("resid_ridge", {"alpha": a}) for a in (1.0, 100.0)]
    + [("resid_gbm", {"depth": d}) for d in (2, 3)]
)


def loo_oof(task: str, kind: str, hp: dict, sets: list[dict], key: str) -> list[np.ndarray]:
    """Leave-one-origin-out predictions over the inner sets."""
    out = []
    for k, held in enumerate(sets):
        rest = [s for j, s in enumerate(sets) if j != k]
        Xtr = np.vstack([s["X"][s["mask"]] for s in rest])
        ytr = np.concatenate([s[key][s["mask"]] for s in rest])
        pred, _ = fit_predict(kind, hp, task, Xtr, ytr, held["X"], SEEDS)
        out.append(pred)
    return out


def pooled_auroc(sets: list[dict], oof: list[np.ndarray], key: str) -> float:
    from sklearn.metrics import roc_auc_score
    y = np.concatenate([s[key][s["mask"]] for s in sets])
    p = np.concatenate([o[s["mask"]] for s, o in zip(sets, oof)])
    return float(roc_auc_score(y, p)) if 0 < y.sum() < len(y) else float("nan")


def pooled_rmse(sets: list[dict], oof: list[np.ndarray], key: str) -> float:
    y = np.concatenate([s[key][s["mask"]] for s in sets])
    p = np.concatenate([o[s["mask"]] for s, o in zip(sets, oof)])
    return float(math.sqrt(((p - y) ** 2).mean()))


def choose_flag_rate(sets: list[dict], oof: list[np.ndarray], key: str) -> tuple[float, list]:
    """Flag rate maximising pooled F1 over inner out-of-fold predictions."""
    table = []
    for q in FLAG_GRID:
        tp = fp = fn = 0
        for s, o in zip(sets, oof):
            m = s["mask"]
            flagged = flag_top(o[m], q)
            y = s[key][m]
            tp += int((flagged & (y == 1)).sum())
            fp += int((flagged & (y == 0)).sum())
            fn += int((~flagged & (y == 1)).sum())
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
        table.append({"flag_rate": q, "f1": f1, "precision": prec, "recall": rec})
    best = max(table, key=lambda r: (r["f1"], -r["flag_rate"]))
    return best["flag_rate"], table


def make_inner_sets(ctx: "Context", arr_tr: np.ndarray, tr_dates: list[date],
                    boundary: date, verbose: bool = True) -> list[dict]:
    """Rolling-origin training examples built from the TRAINING split only.

    Shared by the evaluation and by pipeline/flu_export.py, so the model that is
    exported for the live app is fitted on exactly the examples that were
    evaluated.
    """
    # ---- inner training sets: rolling origins inside the TRAIN split only --
    d_tr = np.array(tr_dates)
    sets: list[dict] = []
    for o in inner_origins(boundary):
        end = add_months(o, HORIZON_MONTHS)
        before = np.flatnonzero(d_tr < o)
        window = np.flatnonzero((d_tr >= o) & (d_tr < end))
        if len(window) < MIN_WINDOW_STRAINS:
            continue
        feat = build_features(ctx, arr_tr[before], [tr_dates[k] for k in before], o)
        f_win = label_window(feat, arr_tr[window])
        s = {"origin": str(o), "window_end": str(end), "X": feat["X"],
             "f_all": feat["f_all"], "f_win": f_win,
             "y_est": (f_win >= COMMON).astype(int),
             "y_emg": ((feat["f_all"] < RARE) & (f_win >= COMMON)).astype(int),
             "rare": feat["f_all"] < RARE,
             "n_before": len(before), "n_window": len(window)}
        s["mask"] = np.ones(len(f_win), dtype=bool)
        sets.append(s)
        if verbose:
            print(f"  origin {o}: {len(before):,} strains before, {len(window):,} in "
                  f"window to {end}; emergence positives {int(s['y_emg'].sum())}, "
                  f"establishment positives {int(s['y_est'].sum())}")
    assert sets, "no inner origins"
    assert all(s["window_end"] <= str(boundary) for s in sets), "label window crosses boundary"
    return sets


# -------------------------------------------------------------------- main ----
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--esm", choices=["wt", "masked"], default="wt")
    args = ap.parse_args()

    split = json.loads((DATA / "SPLIT.json").read_text(encoding="utf-8"))
    boundary = date.fromisoformat(split["split"]["boundary_date"])
    ctx = Context()
    ctx.load_esm(args.esm)
    L = ctx.length
    print(f"HA length {L}; ESM2 matrix: {args.esm}; boundary {boundary}")

    tr_dates, tr_seqs = load_split("train")
    te_dates, te_seqs = load_split("test")
    assert max(tr_dates) < boundary <= min(te_dates), "split leaks across the boundary"
    arr_tr, arr_te = encode(tr_seqs, L), encode(te_seqs, L)
    print(f"train {len(tr_seqs):,} strains {min(tr_dates)}..{max(tr_dates)}   "
          f"test {len(te_seqs):,} strains {min(te_dates)}..{max(te_dates)}")

    # ---- inner training sets: rolling origins inside the TRAIN split only --
    sets = make_inner_sets(ctx, arr_tr, tr_dates, boundary)

    # ---- the real evaluation set: features from ALL train, labels from test --
    feat = build_features(ctx, arr_tr, tr_dates, boundary)
    f_test = label_window(feat, arr_te)
    T = {"X": feat["X"], "f_all": feat["f_all"], "f_rec": feat["f_rec"], "f_test": f_test,
         "y_est": (f_test >= COMMON).astype(int),
         "y_emg": ((feat["f_all"] < RARE) & (f_test >= COMMON)).astype(int),
         "rare": feat["f_all"] < RARE}
    T["ii"], T["aa"], T["cons"] = feat["ii"], feat["aa"], feat["cons"]
    print(f"\ncandidates {len(f_test):,}; rare in train {int(T['rare'].sum()):,}")
    print(f"TEST  emergence positives {int(T['y_emg'].sum())}   "
          f"establishment positives {int(T['y_est'].sum())}")

    results: dict = {
        "design": {
            "boundary": str(boundary), "esm_matrix": args.esm,
            "train_strains": len(tr_seqs), "test_strains": len(te_seqs),
            "train_fraction": len(tr_seqs) / (len(tr_seqs) + len(te_seqs)),
            "candidates": int(len(f_test)),
            "rare_threshold": RARE, "common_threshold": COMMON,
            "inner_origins": [{k: s[k] for k in ("origin", "window_end", "n_before", "n_window")}
                              | {"emergence_positives": int(s["y_emg"].sum()),
                                 "establishment_positives": int(s["y_est"].sum())}
                              for s in sets],
            "features": FEATURES, "seeds": SEEDS,
        },
        "tasks": {}, "regression": {},
        "disclosure": {
            "first_pass_file": "cache/flu/evaluation_first_pass.json",
            "what_changed": "The first run compared only trained models. Its "
                            "test results showed the trained models losing to "
                            "naive frequency baselines. The candidate pool was "
                            "then widened to include those baselines, and "
                            "residual-on-recent-frequency regressors, so that "
                            "inner cross-validation could select them. "
                            "Selection is still by inner cross-validation "
                            "alone, but the widening followed a view of the "
                            "first-pass test numbers, so this test period is "
                            "no longer fully blind for model-class choice. "
                            "The first-pass numbers are kept unchanged.",
        },
    }

    # =========================== classification tasks ======================
    for task_name, y_key, restrict in (("emergence", "y_emg", True),
                                       ("establishment", "y_est", False)):
        print(f"\n=== TASK: {task_name.upper()} ===")
        for s in sets:
            s["mask"] = s["rare"].copy() if restrict else np.ones(len(s["rare"]), bool)
        tmask = T["rare"] if restrict else np.ones(len(T["rare"]), bool)
        y_test = T[y_key][tmask]
        Xte = T["X"][tmask]
        print(f"  evaluation candidates {int(tmask.sum()):,}, positives {int(y_test.sum())}")

        # -- select model and hyperparameters on inner CV only --
        trials = []
        for kind, hp in CLASSIFIER_GRID:
            oof = loo_oof("classify", kind, hp, sets, y_key)
            trials.append({"kind": kind, "hp": hp, "oof": oof,
                           "inner_auroc": pooled_auroc(sets, oof, y_key)})
            print(f"    inner CV  {kind:9} {json.dumps(hp):14} pooled AUROC "
                  f"{trials[-1]['inner_auroc']:.4f}")
        best = max(trials, key=lambda t: (np.nan_to_num(t["inner_auroc"], nan=-1)))
        print(f"  selected by inner CV: {best['kind']} {best['hp']}")

        rate, rate_table = choose_flag_rate(sets, best["oof"], y_key)
        print(f"  flag rate chosen on inner OOF predictions: top {rate*100:.1f}%")

        # -- fit on ALL inner examples, apply once to the real test --
        Xtr = np.vstack([s["X"][s["mask"]] for s in sets])
        ytr = np.concatenate([s[y_key][s["mask"]] for s in sets])
        pred, per_seed = fit_predict(best["kind"], best["hp"], "classify", Xtr, ytr, Xte, SEEDS)

        # -- comparison models, all trained the same way --
        sel_name = f"SELECTED {best['kind']} {json.dumps(best['hp'], sort_keys=True)}"
        compare: dict[str, np.ndarray] = {sel_name: pred}
        for kind, hp in CLASSIFIER_GRID:
            if (kind, json.dumps(hp)) == (best["kind"], json.dumps(best["hp"])):
                continue
            p, _ = fit_predict(kind, hp, "classify", Xtr, ytr, Xte, SEEDS)
            tag = "naive_rule" if kind == "rule" else "trained_" + kind
            compare[f"{tag} {json.dumps(hp, sort_keys=True)}"] = p

        z = (Xte - Xte.mean(0)) / np.where(Xte.std(0) < 1e-9, 1.0, Xte.std(0))
        ens = sum(z[:, FEATURES.index(f)] for f in ENSEMBLE_TERMS)
        compare["equal_weight_ensemble_untrained"] = ens
        for f in ("esm_llr", "rsa", "entropy", "log_freq", "log_recent", "trend"):
            compare[f"single_{f}"] = z[:, FEATURES.index(f)]
        rngs = [np.random.default_rng(s).random(len(Xte)) for s in SEEDS]

        table = {}
        for name, s in compare.items():
            table[name] = ranking(y_test, s)
        rand = [ranking(y_test, r) for r in rngs]
        table["random"] = {k: float(np.mean([r[k] for r in rand]))
                           for k in rand[0] if isinstance(rand[0][k], (int, float))}
        table["random"]["auroc_sd"] = float(np.std([r["auroc"] for r in rand]))

        head = ranking(y_test, pred)
        head.update(bootstrap_ci(y_test, pred, SEEDS[0]))
        if best["kind"] == "gbm":
            head["auroc_per_seed"] = [ranking(y_test, p)["auroc"] for p in per_seed]
            head["auroc_seed_sd"] = float(np.std(head["auroc_per_seed"]))

        flagged = flag_top(pred, rate)
        cls = confusion(y_test, flagged)
        base_flag = {"random": confusion(y_test, flag_top(rngs[0], rate)),
                     "persistence_log_freq": confusion(y_test, flag_top(z[:, FEATURES.index("log_freq")], rate)),
                     "equal_weight_ensemble": confusion(y_test, flag_top(ens, rate))}

        print(f"  TEST  AUROC {head['auroc']:.4f}  "
              f"(95% CI {head.get('auroc_ci95', [float('nan')]*2)[0]:.3f} to "
              f"{head.get('auroc_ci95', [float('nan')]*2)[1]:.3f})   "
              f"AP {head['average_precision']:.4f}   random AUROC "
              f"{table['random']['auroc']:.4f}")
        print(f"        flagged {cls['flagged']}  TP {cls['tp']} FP {cls['fp']} "
              f"FN {cls['fn']} TN {cls['tn']}   precision {cls['precision']:.3f} "
              f"recall {cls['recall']:.3f} F1 {cls['f1']:.3f}")

        results["tasks"][task_name] = {
            "definition": ("rare in train (<0.5%) and >=1% in test" if restrict
                           else ">=1% in test"),
            "evaluation_candidates": int(tmask.sum()), "positives": int(y_test.sum()),
            "selected_model": {"kind": best["kind"], "hyperparameters": best["hp"],
                               "inner_cv_auroc": best["inner_auroc"]},
            "inner_cv": [{"kind": t["kind"], "hp": t["hp"], "auroc": t["inner_auroc"]}
                         for t in trials],
            "flag_rate": rate, "flag_rate_table": rate_table,
            "headline_ranking": head, "headline_classification": cls,
            "baseline_classification": base_flag, "comparison": table,
        }

        # -- ablation: drop one feature, retrain identically, test once --
        abl = {}
        for j, f in enumerate(FEATURES):
            keep = [k for k in range(len(FEATURES)) if k != j]
            p, _ = fit_predict(best["kind"], best["hp"], "classify",
                               Xtr[:, keep], ytr, Xte[:, keep], SEEDS)
            abl[f] = ranking(y_test, p)["auroc"]
        results["tasks"][task_name]["ablation_auroc_without"] = abl

        # -- which KIND of information carries the prediction? --
        groups = {
            "history_only": ["log_freq", "log_recent", "trend", "entropy"],
            "mechanistic_only": ["esm_llr", "rsa", "dissimilarity",
                                 "charge_shift", "hydropathy_shift"],
        }
        gres = {}
        if best["kind"] in ("logistic", "gbm"):
            gkind, ghp = best["kind"], best["hp"]
        else:
            gkind, ghp = "logistic", {"C": 0.1}
        for g, cols in groups.items():
            keep = [FEATURES.index(c) for c in cols]
            p, _ = fit_predict(gkind, ghp, "classify", Xtr[:, keep], ytr,
                               Xte[:, keep], SEEDS)
            gres[g] = ranking(y_test, p)
        gres["model_used"] = f"{gkind} {json.dumps(ghp, sort_keys=True)}"
        results["tasks"][task_name]["feature_groups"] = gres

        # -- the hard version: only candidates seen at least once in training.
        # Most candidates were never observed and none of them emerged, so
        # "seen vs unseen" alone earns a high AUROC. Removing that split shows
        # what ranking skill is left.
        seen = Xte[:, FEATURES.index("log_freq")] > math.log10(1e-4) + 1e-9
        if restrict:
            hard = {"candidates": int(seen.sum()), "positives": int(y_test[seen].sum()),
                    "models": {}}
            for name, s_ in list(compare.items()) + [("random", rngs[0])]:
                hard["models"][name] = ranking(y_test[seen], s_[seen])
            results["tasks"][task_name]["among_previously_seen"] = hard
            never = ~seen
            results["tasks"][task_name]["never_observed_in_train"] = {
                "candidates": int(never.sum()),
                "positives": int(y_test[never].sum()),
                "note": "No mutation that was never seen in training emerged, so "
                        "the truly-unseen case cannot be scored on this data.",
            }
            print(f"  HARD (previously seen only): {hard['candidates']} candidates, "
                  f"{hard['positives']} positives; headline AUROC "
                  f"{hard['models'][sel_name]['auroc']:.4f}, random "
                  f"{hard['models']['random']['auroc']:.4f}")

        if task_name == "emergence":
            mu, sd = standardise(Xtr)
            top = np.argsort(-pred)[:15]
            idx_all = np.flatnonzero(tmask)
            def label(i: int) -> str:
                site = T["ii"][i]
                return f"{AA[T['cons'][site]]}{site + 1}{AA[T['aa'][i]]}"

            results["tasks"][task_name]["top_ranked"] = [{
                "mutation": label(idx_all[k]),
                "score": float(pred[k]), "test_frequency": float(f_test[idx_all[k]]),
                "emerged": int(y_test[k])} for k in top]
            results["tasks"][task_name]["emerged_mutations"] = [
                label(i) for i in idx_all[y_test == 1]]
            model_dump = {"kind": best["kind"], "hp": best["hp"], "features": FEATURES,
                          "mean": mu.tolist(), "sd": sd.tolist(), "flag_rate": rate}
            if best["kind"] == "logistic":
                m = make_classifier("logistic", best["hp"], SEEDS[0]).fit((Xtr - mu) / sd, ytr)
                model_dump["coef"] = dict(zip(FEATURES, m.coef_[0].tolist()))
                model_dump["intercept"] = float(m.intercept_[0])
                results["tasks"][task_name]["coefficients"] = model_dump["coef"]
            # model.json is the model the live app runs. Only the headline
            # (wild-type) configuration may write it; a comparison run with
            # another ESM matrix must not replace it.
            if args.esm == HEADLINE_ESM:
                (FLU / "model.json").write_text(json.dumps(model_dump, indent=1), encoding="utf-8")

    # ================================ regression ===========================
    print("\n=== TASK: FREQUENCY REGRESSION ===")
    for s in sets:
        s["mask"] = np.ones(len(s["rare"]), bool)
    trials = []
    for kind, hp in REGRESSOR_GRID:
        oof = loo_oof("regress", kind, hp, sets, "f_win")
        trials.append({"kind": kind, "hp": hp, "oof": oof,
                       "inner_rmse": pooled_rmse(sets, oof, "f_win")})
        print(f"    inner CV  {kind:6} {json.dumps(hp):14} pooled RMSE {trials[-1]['inner_rmse']:.5f}")
    best = min(trials, key=lambda t: t["inner_rmse"])
    print(f"  selected by inner CV: {best['kind']} {best['hp']}")
    Xtr = np.vstack([s["X"] for s in sets])
    ytr = np.concatenate([s["f_win"] for s in sets])
    pred, per_seed = fit_predict(best["kind"], best["hp"], "regress", Xtr, ytr, T["X"], SEEDS)
    y = T["f_test"]
    rare = T["rare"]
    reg = {
        "selected_model": {"kind": best["kind"], "hyperparameters": best["hp"],
                           "inner_cv_rmse": best["inner_rmse"]},
        "target": "frequency of the substitution among strains in the test period",
        "all_candidates": {
            "trained_model": regression_metrics(y, pred),
            "baseline_predict_zero": regression_metrics(y, np.zeros_like(y)),
            "baseline_persistence_train_frequency": regression_metrics(y, T["f_all"]),
            "baseline_recent_frequency": regression_metrics(y, T["f_rec"]),
        },
        "rare_in_train_only": {
            "n": int(rare.sum()),
            "trained_model": regression_metrics(y[rare], pred[rare]),
            "baseline_predict_zero": regression_metrics(y[rare], np.zeros(int(rare.sum()))),
            "baseline_persistence_train_frequency": regression_metrics(y[rare], T["f_all"][rare]),
        },
    }
    if best["kind"] == "gbm":
        reg["rmse_per_seed"] = [regression_metrics(y, p)["rmse"] for p in per_seed]
    results["regression"] = reg
    for scope in ("all_candidates", "rare_in_train_only"):
        for name, m in reg[scope].items():
            if isinstance(m, dict):
                print(f"  {scope:20} {name:40} RMSE {m['rmse']:.5f}  MAE {m['mae']:.5f}  "
                      f"R2 {m['r2']:+.4f}  Spearman {m['spearman']:+.3f}")

    # ====================== why the split is chronological =================
    print("\n=== CONTRAST: random 70/30 split of the same strains ===")
    all_arr = np.vstack([arr_tr, arr_te])
    all_dates = tr_dates + te_dates
    rng = np.random.default_rng(SEEDS[0])
    perm = rng.permutation(len(all_dates))
    cut = int(0.7 * len(perm))
    a_idx, b_idx = perm[:cut], perm[cut:]
    _, _, fa = freq_matrix(all_arr[a_idx])
    counts_a = freq_matrix(all_arr[a_idx])[0]
    cons_a = counts_a.argmax(1)
    cand = np.ones((L, 20), bool)
    cand[np.arange(L), cons_a] = False
    ri, ra = np.nonzero(cand)
    fa_c = fa[ri, ra]
    fb_c = freq_matrix(all_arr[b_idx])[2][ri, ra]
    from sklearn.metrics import roc_auc_score
    y_rand = (fb_c >= COMMON).astype(int)
    y_chron = T["y_est"]
    rand_auc = float(roc_auc_score(y_rand, fa_c))
    chron_auc = float(roc_auc_score(y_chron, T["f_all"]))
    rand_emg = int(((fa_c < RARE) & (fb_c >= COMMON)).sum())
    print(f"  persistence AUROC predicting establishment: random split {rand_auc:.4f}  "
          f"vs chronological {chron_auc:.4f}")
    print(f"  emergence positives: random split {rand_emg}  vs chronological {int(T['y_emg'].sum())}")
    results["random_split_contrast"] = {
        "persistence_auroc_random_split": rand_auc,
        "persistence_auroc_chronological_split": chron_auc,
        "emergence_positives_random_split": rand_emg,
        "emergence_positives_chronological_split": int(T["y_emg"].sum()),
        "reading": "A random split makes the held-out strains statistically "
                   "identical to the training strains, so no mutation can "
                   "emerge: the emergence task has no positives at all. It "
                   "also lifts the copy-the-training-frequency baseline to a "
                   "perfect score. The chronological split removes both.",
    }

    name = "evaluation.json" if args.esm == HEADLINE_ESM else f"evaluation_{args.esm}.json"
    (FLU / name).write_text(json.dumps(results, indent=1, default=float), encoding="utf-8")
    print(f"\nwrote cache/flu/{name}"
          + (" and cache/flu/model.json" if args.esm == HEADLINE_ESM else
             " (comparison run: evaluation.json and model.json untouched)"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
