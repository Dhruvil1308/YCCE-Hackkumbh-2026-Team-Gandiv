"""Build the CSV test data for the conserved-target tests (tests/data/).

Two files, both rebuilt from files already in the repository:

  spike-holdout.csv   every spike substitution observed in the sequences, with
                      its frequency before and after the 2021-11-01 cutoff and
                      whether it later spread (rare before, common after). This
                      is the temporal holdout the escape model is judged on,
                      so it is development data, never a judge input.
  variants-500.csv    500 synthetic spike variants: the reference with 1 to 30
                      random substitutions each. Seeded and logged.

The influenza test strains are not copied: tests read dataset/test/test.csv and
dataset/test/test.fa in place.

Run: py pipeline/make_target_test_data.py
"""

from __future__ import annotations

import csv
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tests" / "data"
SEED = 1308
AA = "ACDEFGHIKLMNPQRSTVWY"
# The same rule the SARS-CoV-2 task uses (cache/spike/evaluation.json).
RARE_BEFORE, COMMON_AFTER = 0.001, 0.05


def holdout() -> int:
    f = json.loads((ROOT / "cache" / "spike" / "frequencies.json").read_text(encoding="utf8"))
    keys = sorted(set(f["pre"]) | set(f["post"]), key=lambda k: (int(k.split(":")[0]), k))
    with (OUT / "spike-holdout.csv").open("w", newline="", encoding="utf8") as fh:
        w = csv.writer(fh)
        w.writerow(["site", "aa", "pre_frequency", "post_frequency", "spread"])
        for k in keys:
            site, aa = k.split(":")
            pre, post = f["pre"].get(k, 0.0), f["post"].get(k, 0.0)
            w.writerow([site, aa, f"{pre:.6g}", f"{post:.6g}", int(pre < RARE_BEFORE and post >= COMMON_AFTER)])
    return len(keys)


def variants(n: int = 500) -> int:
    ref = json.loads((ROOT / "public" / "model" / "bundle.json").read_text(encoding="utf8"))["reference"]["sequence"]
    rnd = random.Random(SEED)
    with (OUT / "variants-500.csv").open("w", newline="", encoding="utf8") as fh:
        w = csv.writer(fh)
        w.writerow(["variant_id", "n_substitutions", "substitutions"])
        for i in range(1, n + 1):
            k = rnd.randint(1, 30)
            labels = []
            for site in sorted(rnd.sample(range(14, 1198), k)):
                wt = ref[site - 1]
                labels.append(f"{wt}{site}{rnd.choice([a for a in AA if a != wt])}")
            w.writerow([f"variant_{i:03d}", k, ";".join(labels)])
    return n


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"spike-holdout.csv: {holdout()} substitutions")
    print(f"variants-500.csv : {variants()} variants (seed {SEED})")
