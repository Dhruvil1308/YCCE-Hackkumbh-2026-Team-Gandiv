"""Pack the cached artifacts into what the live app actually loads.

The Python side writes .npz, which Node cannot read. This step emits a single
compact JSON plus one little-endian Float32 blob, so the running app opens two
files and no parsing library.

    py pipeline/export_runtime.py

Everything written here is derived from cache/raw/ and is committed, so the
demo runs with networking off.
"""

from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sources  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SPIKE = ROOT / "cache" / "spike"
OUT = ROOT / "cache" / "runtime"


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)

    mode = "masked" if (SPIKE / "esm2_masked.npz").exists() else "wt"
    npz = np.load(SPIKE / f"esm2_{mode}.npz")
    llr = np.asarray(npz["llr"], dtype=np.float32)
    L, V = llr.shape

    blob = struct.pack("<ff", 0, 0)[:0] + llr.tobytes(order="C")
    (OUT / "esm_llr.bin").write_bytes(blob)

    site = json.loads((SPIKE / "site_features.json").read_text(encoding="utf-8"))
    dms = json.loads((SPIKE / "dms.json").read_text(encoding="utf-8"))
    model = json.loads((SPIKE / "model.json").read_text(encoding="utf-8"))
    receptors = json.loads((SPIKE / "receptors.json").read_text(encoding="utf-8"))
    evaluation = json.loads((SPIKE / "evaluation.json").read_text(encoding="utf-8"))

    bundle = {
        "reference": {
            "uniprot": sources.SPIKE_UNIPROT,
            "gene": sources.SPIKE_GENE,
            "length": site["length"],
            "sequence": site["sequence"],
        },
        "esm": {
            "file": "esm_llr.bin",
            "mode": mode,
            "rows": L,
            "cols": V,
            "alphabet": "ACDEFGHIKLMNPQRSTVWY",
            "dtype": "float32-le",
        },
        "sites": {
            "rsa": site["rsa"],
            "ace2_distance": site["ace2_distance"],
            "ab_escape": site["ab_escape"],
            "pre_entropy": site["pre_entropy"],
        },
        "dms": {"bind": dms["bind"], "expr": dms["expr"]},
        "model": {
            "kind": model["kind"],
            "fitted_on_frequency_labels": model["fitted_on_frequency_labels"],
            "features": model["features"],
            "terms": model["terms"],
            "mean": model["mean"],
            "sd": model["sd"],
            "cutoff": model["cutoff"],
            "threat_threshold": model["threat_threshold"],
            "score_quantiles": model["score_quantiles"],
        },
        "receptors": receptors,
        "headline": {
            "auroc": evaluation["results"]["pathoshield_ensemble"]["auroc"],
            "random_auroc": evaluation["results"]["random_baseline"]["auroc"],
            "site_recall_at_50": evaluation["results"]["pathoshield_ensemble"][
                "site_recall_at_50"
            ],
            "cutoff": evaluation["task"]["cutoff"],
            "holdout_positives": evaluation["task"]["holdout_positives"],
            "candidates": evaluation["task"]["candidates"],
        },
        "provenance": site["provenance"],
    }

    path = OUT / "bundle.json"
    path.write_text(json.dumps(bundle, separators=(",", ":")), encoding="utf-8")

    print(f"esm mode        : {mode}")
    print(f"esm_llr.bin     : {len(blob):,} bytes  ({L} x {V} float32)")
    print(f"bundle.json     : {path.stat().st_size:,} bytes")
    print(f"headline AUROC  : {bundle['headline']['auroc']:.4f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
