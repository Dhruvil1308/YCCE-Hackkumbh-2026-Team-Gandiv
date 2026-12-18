"""Package the trained influenza model for the live app.

    py pipeline/flu_export.py

The app must run the SAME model the report measures. The model that inner
cross-validation selected for the primary task is a boosted-tree ensemble, so
this script refits it on exactly the evaluated training examples, writes the
trees out as plain arrays, and the TypeScript scorer walks them. A parity
fixture records scikit-learn's own predictions so tests can prove the two
agree.

Everything written here is derived from the TRAINING split and the model fitted
on it. The test period contributes nothing to any exported number except the
headline figures copied from evaluation.json for display.

Writes public/model/flu.json, flu_tables.bin and flu_replay.json (served to the
browser and the portable demo as /model/...) and tests/flu-parity.fixture.json.
"""

from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import flu_eval as fe  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FLU = ROOT / "cache" / "flu"
OUT = ROOT / "public" / "model"
TESTS = ROOT / "tests"


def tree_arrays(predictor) -> dict:
    """One fitted tree as plain arrays. Leaf values already include shrinkage."""
    nodes = predictor.nodes
    return {
        "feature": [int(v) for v in nodes["feature_idx"]],
        "threshold": [float(v) for v in nodes["num_threshold"]],
        "left": [int(v) for v in nodes["left"]],
        "right": [int(v) for v in nodes["right"]],
        "value": [float(v) for v in nodes["value"]],
        "leaf": [bool(v) for v in nodes["is_leaf"]],
    }


def predict_trees(model_json: dict, x: np.ndarray) -> float:
    """Reference implementation of exactly what the TypeScript scorer does."""
    raw = model_json["baseline"]
    for t in model_json["trees"]:
        n = 0
        while not t["leaf"][n]:
            n = t["left"][n] if x[t["feature"][n]] <= t["threshold"][n] else t["right"][n]
        raw += t["value"][n]
    return 1.0 / (1.0 + np.exp(-raw))


def main() -> int:
    ev = json.loads((FLU / "evaluation.json").read_text(encoding="utf-8"))
    emg = ev["tasks"]["emergence"]
    sel = emg["selected_model"]
    if sel["kind"] != "gbm":
        print(f"Selected model is {sel['kind']}; this exporter handles gbm. "
              "Add the other family before exporting.")
        return 1
    hp = sel["hyperparameters"]
    flag_rate = emg["flag_rate"]

    split = json.loads((ROOT / "dataset" / "SPLIT.json").read_text(encoding="utf-8"))
    boundary = date.fromisoformat(split["split"]["boundary_date"])

    ctx = fe.Context()
    ctx.load_esm("wt")
    L = ctx.length
    tr_dates, tr_seqs = fe.load_split("train")
    arr_tr = fe.encode(tr_seqs, L)

    # --- refit the selected model on the evaluated examples ----------------
    sets = fe.make_inner_sets(ctx, arr_tr, tr_dates, boundary, verbose=False)
    for s in sets:
        s["mask"] = s["rare"].copy()
    Xtr = np.vstack([s["X"][s["mask"]] for s in sets])
    ytr = np.concatenate([s["y_emg"][s["mask"]] for s in sets])
    mu, sd = fe.standardise(Xtr)
    A = (Xtr - mu) / sd

    models = {seed: fe.make_classifier("gbm", hp, seed).fit(A, ytr) for seed in (fe.SEEDS[0], fe.SEEDS[-1])}
    first = models[fe.SEEDS[0]]

    # --- features for every candidate at the boundary -----------------------
    feat = fe.build_features(ctx, arr_tr, tr_dates, boundary)
    rare = feat["f_all"] < fe.RARE
    Xb = (feat["X"] - mu) / sd
    p_sklearn = first.predict_proba(Xb)[:, 1]

    spread = float(np.abs(p_sklearn - models[fe.SEEDS[-1]].predict_proba(Xb)[:, 1]).max())
    print(f"max prediction difference between seed {fe.SEEDS[0]} and seed {fe.SEEDS[-1]}: {spread:.2e}")
    assert spread < 1e-12, "boosted model is not deterministic across seeds"

    # --- the exact model the evaluation reported ----------------------------
    p_report, _ = fe.fit_predict("gbm", hp, "classify", Xtr, ytr, feat["X"][rare], fe.SEEDS)
    assert np.allclose(p_report, p_sklearn[rare], atol=1e-12), \
        "exported model differs from the evaluated model"
    print("exported model reproduces the evaluated predictions exactly")

    # --- trees as arrays, and a check that walking them matches sklearn -----
    trees = [tree_arrays(p[0]) for p in first._predictors]
    model_json = {
        "kind": "gbm", "hyperparameters": hp,
        "baseline": float(np.asarray(first._baseline_prediction).ravel()[0]),
        "trees": trees,
        "link": "sigmoid",
        "mean": mu.tolist(), "sd": sd.tolist(), "features": fe.FEATURES,
    }
    probe = np.random.default_rng(1308).choice(len(Xb), 400, replace=False)
    worst = max(abs(predict_trees(model_json, Xb[i]) - p_sklearn[i]) for i in probe)
    print(f"tree walk vs sklearn over 400 candidates: max difference {worst:.2e}")
    assert worst < 1e-10, "tree export does not reproduce sklearn"

    # --- score distribution and the operating point, from training only -----
    scores_rare = p_sklearn[rare]
    k = int(np.ceil(flag_rate * len(scores_rare)))
    threshold = float(np.sort(scores_rare)[::-1][k - 1])
    quantiles = [float(v) for v in np.quantile(scores_rare, np.linspace(0, 1, 101))]

    # --- reference tables ----------------------------------------------------
    counts, cov, freq = fe.freq_matrix(arr_tr)
    cons = counts.argmax(1)
    reference = "".join(fe.AA[i] for i in cons)
    assert reference == ctx.reference, "boundary consensus differs from the scanned reference"
    recent_idx = [k_ for k_, d in enumerate(tr_dates) if (boundary - d).days <= fe.RECENT_DAYS]
    _, _, rfreq = fe.freq_matrix(arr_tr[recent_idx])
    p = np.clip(freq, 1e-12, 1.0)
    entropy = -(p * np.log(p)).sum(1)

    # float64, not float32: the tree thresholds were learned on float64
    # features, and a 1e-7 rounding error is enough, in principle, to send a
    # candidate down the other branch. Exact parity is the point of the export.
    tables = np.concatenate([
        ctx.lp.ravel(), freq.ravel(), rfreq.ravel(), entropy, ctx.rsa,
    ]).astype("<f8")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "flu_tables.bin").write_bytes(tables.tobytes(order="C"))

    # --- named regions, derived from the sequence rather than assumed --------
    fp = reference.find("FGAIAGFIENGWEG")
    assert fp > 0, "fusion peptide motif not found in the consensus"
    # HA2 begins G-L/I-F-G-A-I-A-G-F, so the motif's first F is the THIRD
    # residue of HA2. fp is the 0-based index of that F, hence the first HA2
    # residue is at 1-based position fp - 1 and HA1 ends at fp - 2.
    ha1_end = fp - 2
    regions = [
        {"from": 1, "to": 16, "name": "signal peptide"},
        {"from": 17, "to": ha1_end, "name": "HA1 (receptor-binding head)"},
        {"from": ha1_end + 1, "to": L, "name": "HA2 (stem)"},
    ]
    # Cross-check against known H3 architecture: a 16-residue signal peptide,
    # mature HA1 of 329 residues and HA2 of about 221.
    assert 16 + 329 - 1 <= ha1_end <= 16 + 329 + 1, f"HA1 ends at {ha1_end}"
    assert 219 <= L - ha1_end <= 223, f"HA2 is {L - ha1_end} residues"

    hold = ev["tasks"]["emergence"]
    est = ev["tasks"]["establishment"]
    bundle = {
        "pathogen": "influenza",
        "label": "Influenza A (H3N2) hemagglutinin",
        "reference": {"sequence": reference, "length": L,
                      "description": "consensus of the training-period strains"},
        "tables": {"file": "flu_tables.bin", "rows": L, "cols": 20, "alphabet": fe.AA,
                   "dtype": "float64-le",
                   "layout": ["logprobs", "train_freq", "recent_freq", "entropy", "rsa"]},
        "esm_mode": "wt",
        "rare_threshold": fe.RARE, "common_threshold": fe.COMMON,
        "recent_days": fe.RECENT_DAYS,
        "boundary": str(boundary),
        "regions": regions,
        "model": model_json,
        "operating_point": {"flag_rate": flag_rate, "threshold": threshold,
                            "rare_candidates": int(rare.sum()),
                            "score_quantiles": quantiles},
        "headline": {
            "auroc": hold["headline_ranking"]["auroc"],
            "auroc_ci95": hold["headline_ranking"]["auroc_ci95"],
            "average_precision": hold["headline_ranking"]["average_precision"],
            "random_auroc": hold["comparison"]["random"]["auroc"],
            "hard_auroc": hold["among_previously_seen"]["models"][
                next(k_ for k_ in hold["among_previously_seen"]["models"]
                     if k_.startswith("SELECTED"))]["auroc"],
            "hard_random_auroc": hold["among_previously_seen"]["models"]["random"]["auroc"],
            "hard_recent_rule_auroc": next(
                v["auroc"] for k_, v in hold["among_previously_seen"]["models"].items()
                if k_.startswith("naive_rule") and "log_recent" in k_),
            "positives": hold["positives"],
            "candidates": hold["evaluation_candidates"],
            "tp": hold["headline_classification"]["tp"],
            "fp": hold["headline_classification"]["fp"],
            "fn": hold["headline_classification"]["fn"],
            "f1": hold["headline_classification"]["f1"],
            "establishment_f1": est["headline_classification"]["f1"],
            "train_strains": ev["design"]["train_strains"],
            "test_strains": ev["design"]["test_strains"],
        },
    }
    (OUT / "flu.json").write_text(json.dumps(bundle, separators=(",", ":")), encoding="utf-8")

    # The retrospective replay example needs the pre- and post-cutoff frequency
    # tables. They are development-holdout outcomes and are labelled as such
    # wherever the replay is shown; shipping them is what lets the browser build
    # the example with no server.
    freq = json.loads((FLU / "frequencies.json").read_text(encoding="utf-8"))
    (OUT / "flu_replay.json").write_text(json.dumps(
        {"boundary": str(boundary), "pre": freq["pre"], "post": freq["post"]},
        separators=(",", ":")), encoding="utf-8")

    # --- parity fixture: what scikit-learn says, for the TypeScript tests ----
    rng = np.random.default_rng(2026)
    seen = np.flatnonzero(rare & (feat["f_all"] > 0))
    unseen = np.flatnonzero(rare & (feat["f_all"] == 0))
    other = np.flatnonzero(~rare)
    pick = np.concatenate([rng.choice(seen, 24, replace=False),
                           rng.choice(unseen, 12, replace=False),
                           rng.choice(other, 8, replace=False)])
    cases = []
    for i in pick:
        site = int(feat["ii"][i])
        cases.append({
            "site": site + 1,
            "from": fe.AA[int(feat["cons"][site])],
            "to": fe.AA[int(feat["aa"][i])],
            "features": [float(v) for v in feat["X"][i]],
            "probability": float(p_sklearn[i]),
            "rare": bool(rare[i]),
        })
    fixture = {"features_order": fe.FEATURES, "threshold": threshold, "cases": cases}
    (TESTS / "flu-parity.fixture.json").write_text(json.dumps(fixture, indent=1), encoding="utf-8")

    print(f"\ntrees {len(trees)}, flag threshold {threshold:.6f} "
          f"(top {flag_rate*100:.1f}% of {int(rare.sum()):,} rare candidates)")
    print(f"regions: {[(r['name'], r['from'], r['to']) for r in regions]}")
    for name in ("flu.json", "flu_tables.bin", "flu_replay.json"):
        print(f"wrote public/model/{name}  ({(OUT / name).stat().st_size:,} bytes)")
    print(f"wrote tests/flu-parity.fixture.json ({len(cases)} cases)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
