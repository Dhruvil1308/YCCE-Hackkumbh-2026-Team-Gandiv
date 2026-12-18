"""Export the detailed development-holdout metrics for the /predict page.

Reads cache/spike/evaluation.json and cache/flu/evaluation.json, which the
fitting pipelines already wrote, and copies the numbers into
public/model/performance.json. Nothing is typed in by hand and nothing here
is fitted or tuned: it only reshapes measured results so the page can show
accuracy, precision, recall, F1, the confusion matrix and RMSE next to the
AUROC.

The SARS-CoV-2 confusion matrix is derived: the evaluation file stores the
holdout sensitivity and the number of flagged substitutions at the threshold
fixed on pre-cutoff data, so TP, FP, FN and TN follow by arithmetic. The
record marks it as derived.

Run: py pipeline/export_performance.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(rel: str) -> dict:
    return json.loads((ROOT / rel).read_text(encoding="utf8"))


def clean(x):
    """NaN (an undefined correlation) is not valid JSON; write it as null."""
    if isinstance(x, float) and x != x:
        return None
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items()}
    if isinstance(x, list):
        return [clean(v) for v in x]
    return x


def classification(c: dict) -> dict:
    keys = ("tp", "fp", "fn", "tn", "accuracy", "balanced_accuracy", "precision",
            "recall", "specificity", "f1", "mcc", "flagged", "majority_class_accuracy")
    return {k: c[k] for k in keys}


def sars() -> dict:
    ev = load("cache/spike/evaluation.json")
    res, task = ev["results"], ev["task"]
    ens, rnd, thr = res["pathoshield_ensemble"], res["random_baseline"], res["threat_threshold"]
    n, pos = task["candidates"], task["holdout_positives"]
    flagged = thr["holdout_flagged"]
    tp = round(thr["holdout_sensitivity"] * pos)
    fp, fn = flagged - tp, pos - tp
    tn = n - tp - fp - fn
    prec = tp / flagged if flagged else 0.0
    rec = tp / pos
    spec = tn / (tn + fp)
    f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    denom = ((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn)) ** 0.5
    mcc = (tp * tn - fp * fn) / denom if denom else 0.0
    ablations = [
        ("Antibody escape only", "ablation_ab_escape_only"),
        ("Language model only", "ablation_esm_llr_only"),
        ("Surface exposure only", "ablation_rsa_only"),
    ]
    return {
        "pathogen": "sars2",
        "split": {
            "cutoff": task["cutoff"],
            "train": task["train_window"],
            "holdout": task["holdout_window"],
            "candidates": n,
            "positives": pos,
        },
        "ranking": {
            "auroc": ens["auroc"],
            "random_auroc": rnd["auroc"],
            "random_auroc_sd": rnd["auroc_sd"],
            "site_recall": [
                {"k": k, "ours": ens[f"site_recall_at_{k}"], "random": rnd[f"site_recall_at_{k}"]}
                for k in (25, 50, 100)
            ],
            "mutation_recall_at_100": {"ours": ens["recall_at_100"], "random": rnd["recall_at_100"]},
        },
        "classification": {
            "name": "Escape calls at the pre-cutoff threshold",
            "threshold": thr["value"],
            "tp": tp, "fp": fp, "fn": fn, "tn": tn,
            "accuracy": (tp + tn) / n,
            "balanced_accuracy": (rec + spec) / 2,
            "precision": prec, "recall": rec, "specificity": spec, "f1": f1, "mcc": mcc,
            "flagged": flagged,
            "majority_class_accuracy": (n - pos) / n,
            "derived": True,
        },
        "ablation": [{"name": "Full ensemble", "auroc": ens["auroc"]}]
        + [{"name": label, "auroc": res[key]["auroc"]} for label, key in ablations],
        "seeds": ev["seeds"],
    }


def influenza() -> dict:
    ev = load("cache/flu/evaluation.json")
    d, t, reg = ev["design"], ev["tasks"], ev["regression"]
    tasks = []
    for key, label, blurb in (
        ("establishment", "Establishment", "Will a substitution be common (at least 1%) in the test period?"),
        ("emergence", "Emergence", "Rare in training (under 0.5%), then spreads to 1% or more."),
    ):
        task = t[key]
        r = task["headline_ranking"]
        entry = {
            "key": key, "label": label, "blurb": blurb,
            "candidates": task["evaluation_candidates"], "positives": task["positives"],
            "auroc": r["auroc"], "auroc_ci95": r["auroc_ci95"],
            "average_precision": r["average_precision"], "prevalence": r["prevalence"],
            "flag_rate": task["flag_rate"],
            "classification": classification(task["headline_classification"]),
            "random_classification": classification(task["baseline_classification"]["random"]),
        }
        if key == "emergence":
            seen = task["among_previously_seen"]
            sel = next(v for k, v in seen["models"].items() if k.startswith("SELECTED"))
            entry["seen_only"] = {"auroc": sel["auroc"], "candidates": seen["candidates"], "positives": seen["positives"]}
        tasks.append(entry)
    rm = lambda b: {k: b[k] for k in ("n", "rmse", "mae", "r2", "pearson")}
    allc = reg["all_candidates"]
    return {
        "pathogen": "influenza",
        "split": {
            "boundary": d["boundary"], "train_strains": d["train_strains"], "test_strains": d["test_strains"],
            "candidates": d["candidates"],
        },
        "tasks": tasks,
        "regression": {
            "target": "Frequency of each substitution among test-period strains",
            "rows": [
                {"name": "Our model", **rm(allc["trained_model"])},
                {"name": "Recent-frequency rule", **rm(allc["baseline_recent_frequency"])},
                {"name": "Training-frequency persistence", **rm(allc["baseline_persistence_train_frequency"])},
                {"name": "Always predict zero", **rm(allc["baseline_predict_zero"])},
            ],
        },
        "seeds": d["seeds"],
    }


def main() -> None:
    out = {
        "note": "Development-holdout results measured offline by the fitting pipelines. "
                "They describe the model on historical data, not a score for any uploaded file.",
        "sars2": sars(),
        "influenza": influenza(),
    }
    path = ROOT / "public" / "model" / "performance.json"
    path.write_text(json.dumps(clean(out), indent=1, allow_nan=False) + "\n", encoding="utf8")
    s = out["sars2"]["classification"]
    print(f"wrote {path.relative_to(ROOT)}")
    print(f"SARS-CoV-2 derived matrix TP {s['tp']} FP {s['fp']} FN {s['fn']} TN {s['tn']} accuracy {s['accuracy']:.4f}")


if __name__ == "__main__":
    main()
