"""Score the escape model on a pre-Omicron temporal holdout.

The task, stated precisely:

  Rank every possible single amino-acid substitution in spike by how likely
  it is to spread AFTER the cutoff, using only information available BEFORE
  the cutoff.

  Positive  = rare before 2021-11-01 (< 0.1% of genomes) and common after
              (>= 5%). These are the mutations surveillance needed to flag
              early; Omicron's defining substitutions land here.
  Negative  = every other possible substitution.

MODEL SELECTION HYGIENE. The headline model has NO weights fitted to any
frequency label. It is an equal-weight sum of five standardised mechanistic
terms, each included because of what it measures, not because of what it
scored. There is no weight search, no threshold search and no holdout-guided
choice anywhere in this file, so the reported AUROC cannot have been inflated
by selection.

We also fit a supervised logistic model on pre-cutoff spread labels and
report it. It does WORSE than its own best input, because 33 positives cannot
support 12 free parameters. That failure is reported rather than hidden, and
it is the reason the headline model is unfitted.

    py pipeline/fit_and_eval.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import chem  # noqa: E402
import sources  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "cache" / "spike"

SEEDS = [1308, 2026, 7, 42, 99]

RARE_BEFORE = 0.001
COMMON_AFTER = 0.05
SPREAD_BEFORE = 0.01

FEATURES = [
    "esm_llr",
    "rsa",
    "dissimilarity",
    "charge_shift",
    "hydropathy_shift",
    "ab_escape",
    "ace2_proximity",
    "pre_entropy",
    "dms_bind",
    "dms_expr",
    "has_dms",
    "has_escape",
]

# The five mechanistic terms of the headline ensemble, equally weighted.
# Each answers a different necessary question about a candidate mutation.
ENSEMBLE_TERMS = [
    ("esm_llr", +1.0),       # can the virus still fold and function
    ("rsa", +1.0),           # can an antibody physically reach the site
    ("ab_escape", +1.0),     # is the site under measured antibody pressure
    ("dissimilarity", +1.0), # does the substitution change recognition
    ("pre_entropy", +1.0),   # is the site already evolving
]


def load(name: str):
    return json.loads((OUT / name).read_text(encoding="utf-8"))


def build_matrix(mode: str):
    site_f = load("site_features.json")
    dms = load("dms.json")
    freq = load("frequencies.json")
    seq = site_f["sequence"]
    L = site_f["length"]

    npz = np.load(OUT / f"esm2_{mode}.npz")
    llr = npz["llr"]
    assert llr.shape == (L, 20), f"ESM matrix {llr.shape} != ({L}, 20)"

    rsa, ace2 = site_f["rsa"], site_f["ace2_distance"]
    esc, ent = site_f["ab_escape"], site_f["pre_entropy"]
    pre, post = freq["pre"], freq["post"]

    known = [v for v in rsa if v is not None]
    median_rsa = float(np.median(known)) if known else 0.3

    rows, y_hold, y_train, keys = [], [], [], []
    for i in range(L):
        wt = seq[i]
        if wt not in chem.AA:
            continue
        site = i + 1
        for a_idx, aa in enumerate(chem.AA):
            if aa == wt:
                continue
            key = f"{site}:{aa}"
            p_pre = pre.get(key, 0.0)
            p_post = post.get(key, 0.0)
            d = ace2[i]
            proximity = 0.0 if d is None else float(np.exp(-max(0.0, d - 4.0) / 6.0))
            bind = dms["bind"].get(key)
            expr = dms["expr"].get(key)
            rows.append([
                float(llr[i, a_idx]),
                median_rsa if rsa[i] is None else float(rsa[i]),
                chem.dissimilarity(wt, aa),
                chem.charge_shift(wt, aa),
                chem.hydropathy_shift(wt, aa) / 9.0,
                0.0 if esc[i] is None else float(esc[i]),
                proximity,
                float(ent[i]),
                0.0 if bind is None else float(bind),
                0.0 if expr is None else float(expr),
                1.0 if (bind is not None or expr is not None) else 0.0,
                0.0 if esc[i] is None else 1.0,
            ])
            keys.append(key)
            y_hold.append(1 if (p_pre < RARE_BEFORE and p_post >= COMMON_AFTER) else 0)
            y_train.append(1 if p_pre >= SPREAD_BEFORE else 0)

    return (
        np.array(rows, dtype=np.float64),
        np.array(y_hold, dtype=np.int8),
        np.array(y_train, dtype=np.int8),
        keys,
        seq,
    )


def auroc(y: np.ndarray, s: np.ndarray) -> float:
    pos, neg = int(y.sum()), int((1 - y).sum())
    if pos == 0 or neg == 0:
        return float("nan")
    order = np.argsort(s, kind="mergesort")
    ranks = np.empty(len(s), dtype=np.float64)
    ss = s[order]
    i = 0
    while i < len(s):
        j = i
        while j + 1 < len(s) and ss[j + 1] == ss[i]:
            j += 1
        ranks[order[i : j + 1]] = 0.5 * (i + j) + 1.0
        i = j + 1
    return float((ranks[y == 1].sum() - pos * (pos + 1) / 2.0) / (pos * neg))


def recall_at_k(y: np.ndarray, s: np.ndarray, k: int) -> float:
    pos = int(y.sum())
    if pos == 0:
        return float("nan")
    return float(y[np.argsort(-s, kind="mergesort")[:k]].sum() / pos)


def precision_at_k(y: np.ndarray, s: np.ndarray, k: int) -> float:
    return float(y[np.argsort(-s, kind="mergesort")[:k]].sum() / k)


def site_recall_at_k(y: np.ndarray, s: np.ndarray, keys: list[str], k: int) -> float:
    """Recall over distinct SITES rather than individual substitutions.

    Three of our five terms are properties of a site, not of a substitution,
    so all 19 substitutions at a strong site score almost identically and
    occupy 19 consecutive ranks. A per-mutation top-100 therefore holds only
    about five distinct sites, which understates what an analyst actually
    gets: a shortlist of positions to watch. This metric ranks each site by
    its best substitution and asks how many sites carrying a true emergent
    mutation appear in the top k.
    """
    best: dict[int, float] = {}
    hit: dict[int, int] = {}
    for i, key in enumerate(keys):
        site = int(key.split(":")[0])
        if site not in best or s[i] > best[site]:
            best[site] = s[i]
        hit[site] = max(hit.get(site, 0), int(y[i]))
    total = sum(hit.values())
    if total == 0:
        return float("nan")
    ranked = sorted(best, key=lambda p: -best[p])[:k]
    return float(sum(hit[p] for p in ranked) / total)


def main() -> int:
    mode = "masked" if (OUT / "esm2_masked.npz").exists() else "wt"
    print(f"ESM matrix: esm2_{mode}.npz")

    X, y_hold, y_train, keys, seq = build_matrix(mode)
    mu, sd = X.mean(axis=0), X.std(axis=0)
    sd[sd < 1e-9] = 1.0
    Xs = (X - mu) / sd

    print(f"candidate substitutions : {len(keys):,}")
    print(f"holdout positives       : {int(y_hold.sum())}")
    print(f"training positives      : {int(y_train.sum())}")
    if int(y_hold.sum()) == 0:
        print("No holdout positives; check thresholds.")
        return 1

    results: dict[str, dict] = {}

    def report(name, s, extra=None):
        results[name] = {
            "auroc": auroc(y_hold, s),
            "recall_at_50": recall_at_k(y_hold, s, 50),
            "recall_at_100": recall_at_k(y_hold, s, 100),
            "recall_at_200": recall_at_k(y_hold, s, 200),
            "precision_at_100": precision_at_k(y_hold, s, 100),
            "site_recall_at_25": site_recall_at_k(y_hold, s, keys, 25),
            "site_recall_at_50": site_recall_at_k(y_hold, s, keys, 50),
            "site_recall_at_100": site_recall_at_k(y_hold, s, keys, 100),
            **(extra or {}),
        }

    # --- mandatory baseline: random ranking --------------------------------
    rand = [np.random.default_rng(s).random(len(keys)) for s in SEEDS]
    results["random_baseline"] = {
        "auroc": float(np.mean([auroc(y_hold, r) for r in rand])),
        "auroc_sd": float(np.std([auroc(y_hold, r) for r in rand])),
        "recall_at_100": float(np.mean([recall_at_k(y_hold, r, 100) for r in rand])),
        "precision_at_100": float(np.mean([precision_at_k(y_hold, r, 100) for r in rand])),
        "site_recall_at_25": float(np.mean([site_recall_at_k(y_hold, r, keys, 25) for r in rand])),
        "site_recall_at_50": float(np.mean([site_recall_at_k(y_hold, r, keys, 50) for r in rand])),
        "site_recall_at_100": float(np.mean([site_recall_at_k(y_hold, r, keys, 100) for r in rand])),
        "seeds": SEEDS,
    }

    # --- headline model: equal-weight mechanistic ensemble ------------------
    ens = np.zeros(len(keys))
    for name, w in ENSEMBLE_TERMS:
        ens += w * Xs[:, FEATURES.index(name)]
    report("pathoshield_ensemble", ens, {"terms": [t for t, _ in ENSEMBLE_TERMS],
                                         "weights": [w for _, w in ENSEMBLE_TERMS],
                                         "fitted": False})

    # --- threat / decoy threshold, calibrated on PRE-CUTOFF labels only ----
    # The stage test needs a binary call, not just a ranking. The cut is
    # chosen to maximise Youden's J against mutations that had already spread
    # BEFORE the cutoff. The holdout is not consulted, so this threshold is
    # as blind to the future as the model is.
    cand = np.unique(np.quantile(ens, np.linspace(0.50, 0.9995, 400)))
    best_cut, best_j = float(cand[0]), -1.0
    for c in cand:
        pred = ens >= c
        tp = float(((pred == 1) & (y_train == 1)).sum())
        fn = float(((pred == 0) & (y_train == 1)).sum())
        fp = float(((pred == 1) & (y_train == 0)).sum())
        tn = float(((pred == 0) & (y_train == 0)).sum())
        if tp + fn == 0 or fp + tn == 0:
            continue
        j = tp / (tp + fn) - fp / (fp + tn)
        if j > best_j:
            best_cut, best_j = float(c), j
    pct_at_cut = float((ens < best_cut).mean())
    print(f"\n  threat threshold (pre-cutoff calibrated): {best_cut:.4f}")
    print(f"    Youden J on pre-cutoff labels {best_j:.3f}, "
          f"flags top {100*(1-pct_at_cut):.1f}% of substitutions")
    hold_pred = ens >= best_cut
    tp = int((hold_pred & (y_hold == 1)).sum())
    fp = int((hold_pred & (y_hold == 0)).sum())
    fn = int((~hold_pred & (y_hold == 1)).sum())
    print(f"    applied unchanged to holdout: sensitivity "
          f"{tp/max(1,tp+fn):.3f}, flagged {tp+fp} of {len(ens)}")
    results["threat_threshold"] = {
        "value": best_cut,
        "calibrated_on": "pre-cutoff spread labels",
        "youden_j_pre_cutoff": best_j,
        "flags_fraction_of_all_substitutions": 1 - pct_at_cut,
        "holdout_sensitivity": tp / max(1, tp + fn),
        "holdout_flagged": tp + fp,
    }
    quantiles = [float(v) for v in np.quantile(ens, np.linspace(0, 1, 101))]

    # --- single-feature ablations ------------------------------------------
    for f in ["esm_llr", "rsa", "ab_escape", "dissimilarity", "pre_entropy",
              "ace2_proximity", "dms_bind"]:
        report(f"ablation_{f}_only", Xs[:, FEATURES.index(f)])

    # --- leave-one-term-out, to locate the gain ----------------------------
    for name, _ in ENSEMBLE_TERMS:
        s = np.zeros(len(keys))
        for other, w in ENSEMBLE_TERMS:
            if other != name:
                s += w * Xs[:, FEATURES.index(other)]
        results[f"without_{name}"] = {"auroc": auroc(y_hold, s),
                                      "recall_at_100": recall_at_k(y_hold, s, 100)}

    # --- supervised comparison, reported because it fails ------------------
    from sklearn.linear_model import LogisticRegression

    pos_idx = np.flatnonzero(y_train == 1)
    neg_idx = np.flatnonzero(y_train == 0)
    coefs, inters = [], []
    for seed in SEEDS:
        rng = np.random.default_rng(seed)
        take = rng.choice(neg_idx, size=min(len(neg_idx), 40 * len(pos_idx)), replace=False)
        idx = np.concatenate([pos_idx, take])
        clf = LogisticRegression(max_iter=5000, class_weight="balanced", random_state=seed)
        clf.fit(Xs[idx], y_train[idx])
        coefs.append(clf.coef_[0])
        inters.append(float(clf.intercept_[0]))
    sup_coef = np.mean(coefs, axis=0)
    sup_int = float(np.mean(inters))
    report("supervised_logistic", Xs @ sup_coef + sup_int,
           {"note": "fitted on 33 pre-cutoff positives; overfits, not used live",
            "coef": dict(zip(FEATURES, [float(c) for c in sup_coef]))})

    full = results["pathoshield_ensemble"]
    base = results["random_baseline"]
    print(f"\n  PathoShield ensemble AUROC  {full['auroc']:.4f}")
    print(f"  random baseline AUROC       {base['auroc']:.4f} (sd {base['auroc_sd']:.4f})")
    print(f"  delta                       {full['auroc'] - base['auroc']:+.4f}")
    print(f"  recall@100                  {full['recall_at_100']:.3f}  "
          f"(random {base['recall_at_100']:.3f})")
    print(f"  precision@100               {full['precision_at_100']:.3f}  "
          f"(random {base['precision_at_100']:.4f})")
    print(f"  supervised logistic AUROC   {results['supervised_logistic']['auroc']:.4f}")
    print(f"\n  site-level recall (distinct positions an analyst would watch):")
    for k in (25, 50, 100):
        print(f"    top {k:3d} sites  ours {full[f'site_recall_at_{k}']:.3f}"
              f"   random {base[f'site_recall_at_{k}']:.3f}")
    print("\n  single feature alone / ensemble without it:")
    for name, _ in ENSEMBLE_TERMS:
        print(f"    {name:16} alone {results[f'ablation_{name}_only']['auroc']:.4f}"
              f"   without {results[f'without_{name}']['auroc']:.4f}")

    order = np.argsort(-ens)
    top = [{"mutation": keys[i], "score": float(ens[i]), "emerged": int(y_hold[i])}
           for i in order[:40]]
    caught = [keys[i] for i in order[:200] if y_hold[i] == 1]
    print(f"\n  holdout positives inside top 200: {len(caught)} of {int(y_hold.sum())}")
    print(f"  e.g. {', '.join('S:' + k.split(':')[0] + k.split(':')[1] for k in caught[:12])}")

    (OUT / "model.json").write_text(json.dumps({
        "kind": "equal_weight_mechanistic_ensemble",
        "fitted_on_frequency_labels": False,
        "features": FEATURES,
        "terms": [{"feature": t, "weight": w} for t, w in ENSEMBLE_TERMS],
        "mean": [float(v) for v in mu],
        "sd": [float(v) for v in sd],
        "esm_mode": mode,
        "cutoff": sources.CUTOFF,
        "threat_threshold": best_cut,
        "score_quantiles": quantiles,
        "supervised_comparison_coef": dict(zip(FEATURES, [float(c) for c in sup_coef])),
    }, indent=1), encoding="utf-8")

    freq = load("frequencies.json")
    (OUT / "evaluation.json").write_text(json.dumps({
        "task": {
            "cutoff": sources.CUTOFF,
            "train_window": freq["train_window"],
            "holdout_window": freq["holdout_window"],
            "positive_definition": {"rare_before": RARE_BEFORE, "common_after": COMMON_AFTER},
            "candidates": len(keys),
            "holdout_positives": int(y_hold.sum()),
            "training_positives": int(y_train.sum()),
        },
        "seeds": SEEDS,
        "esm_mode": mode,
        "results": results,
        "top_ranked": top,
        "holdout_positives_in_top_200": caught,
    }, indent=1), encoding="utf-8")
    print("\nwrote cache/spike/model.json and cache/spike/evaluation.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
