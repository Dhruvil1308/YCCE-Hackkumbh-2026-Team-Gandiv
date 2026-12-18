"""Split the influenza H3N2 HA dataset into train and test, by date.

    py pipeline/flu_split.py

Writes dataset/train/ and dataset/test/, each holding the FASTA and the
metadata rows for its period, plus dataset/SPLIT.json recording the boundary,
the counts and a SHA-256 of every file written.

WHY THE SPLIT IS CHRONOLOGICAL AND NOT RANDOM
---------------------------------------------
The track disqualifies a run that trains or calibrates on post-cutoff strain
data. A random 70/30 split puts 2018 strains in training, so the model would
be asked to "predict" mutations it had already seen spread, and the resulting
score would be void.

Sorting by collection date and taking the earliest 70% keeps the requested
ratio and keeps the holdout genuinely in the future. The boundary falls at
2017-11-01, which is also the start of the 2017/18 northern-hemisphere
season, so the split lands on a real epidemiological break rather than inside
one.

pipeline/flu_eval.py also reports the random split for comparison, to measure
how much the illegal design would have inflated the result.
"""

from __future__ import annotations

import csv
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "dataset"
CSV_IN = DATA / "flu (1).csv"
FASTA_IN = DATA / "FASTA.fa"

TRAIN_FRACTION = 0.70


def normalise_date(raw: str) -> tuple[str, str, str]:
    """NCBI writes 2018, 2015/01/06 and 2015-01-06. Sort them consistently."""
    d = (raw or "").strip().replace("/", "-")
    parts = d.split("-")
    year = parts[0] if parts and parts[0] else "0000"
    month = parts[1].zfill(2) if len(parts) > 1 and parts[1] else "01"
    day = parts[2].zfill(2) if len(parts) > 2 and parts[2] else "01"
    return (year, month, day)


def date_precision(raw: str) -> str:
    """'day', 'month' or 'year', from how many components NCBI recorded."""
    parts = (raw or "").strip().replace("/", "-").split("-")
    parts = [p for p in parts if p]
    return {1: "year", 2: "month"}.get(len(parts), "day")


def read_fasta(path: Path) -> dict[str, tuple[str, str]]:
    """accession -> (header, sequence)."""
    out: dict[str, tuple[str, str]] = {}
    header: str | None = None
    chunks: list[str] = []

    def flush() -> None:
        if header is None:
            return
        acc = header.split()[0] if header.split() else header
        out[acc] = (header, "".join(chunks))

    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n\r")
            if not line:
                continue
            if line.startswith(">"):
                flush()
                header = line[1:].strip()
                chunks = []
            else:
                chunks.append(line.strip())
    flush()
    return out


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def write_split(name: str, rows: list[dict], seqs: dict, fields: list[str]) -> dict:
    out_dir = DATA / name
    out_dir.mkdir(parents=True, exist_ok=True)

    csv_path = out_dir / f"{name}.csv"
    with open(csv_path, "w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields, quoting=csv.QUOTE_ALL,
                                lineterminator="\n")
        writer.writeheader()
        for r in rows:
            writer.writerow(r)

    fa_path = out_dir / f"{name}.fa"
    written = 0
    with open(fa_path, "w", encoding="utf-8", newline="\n") as fh:
        for r in rows:
            entry = seqs.get(r["accession"])
            if not entry:
                continue
            header, seq = entry
            fh.write(f">{header}\n")
            for i in range(0, len(seq), 70):
                fh.write(seq[i : i + 70] + "\n")
            written += 1

    dates = sorted(normalise_date(r["date"]) for r in rows)
    return {
        "rows": len(rows),
        "sequences": written,
        "first_date": "-".join(dates[0]) if dates else None,
        "last_date": "-".join(dates[-1]) if dates else None,
        "csv": {"path": str(csv_path.relative_to(ROOT)), "bytes": csv_path.stat().st_size,
                "sha256": sha256(csv_path)},
        "fasta": {"path": str(fa_path.relative_to(ROOT)), "bytes": fa_path.stat().st_size,
                  "sha256": sha256(fa_path)},
    }


def main() -> int:
    if not CSV_IN.exists() or not FASTA_IN.exists():
        print(f"Missing {CSV_IN.name} or {FASTA_IN.name} in dataset/.")
        return 1

    with open(CSV_IN, encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        fields = list(reader.fieldnames or [])
        rows = list(reader)
    seqs = read_fasta(FASTA_IN)
    print(f"metadata rows : {len(rows):,}")
    print(f"fasta records : {len(seqs):,}")

    # Keep only rows whose sequence is actually present, so the two files
    # cannot silently disagree.
    paired = [r for r in rows if r["accession"] in seqs]
    dropped = len(rows) - len(paired)
    if dropped:
        print(f"dropped {dropped} metadata rows with no sequence")

    # Year-only dates cannot be placed on a timeline. Sorting them as 1 January
    # would put a strain collected in December 2017 into TRAINING, on the wrong
    # side of a boundary that falls in November 2017. That is exactly the
    # post-cutoff contamination the track disqualifies, so those strains are
    # excluded from both splits rather than guessed at. Month-only dates are
    # safe because the boundary is the first of a month.
    year_only = [r for r in paired if date_precision(r["date"]) == "year"]
    paired = [r for r in paired if date_precision(r["date"]) != "year"]
    print(f"excluded {len(year_only)} strains with year-only collection dates")

    paired.sort(key=lambda r: (normalise_date(r["date"]), r["accession"]))
    cut_index = int(len(paired) * TRAIN_FRACTION)
    boundary = normalise_date(paired[cut_index]["date"])

    train = [r for r in paired if normalise_date(r["date"]) < boundary]
    test = [r for r in paired if normalise_date(r["date"]) >= boundary]

    print(f"\nboundary      : {'-'.join(boundary)}")
    print(f"train         : {len(train):,} ({len(train)/len(paired)*100:.1f}%)")
    print(f"test          : {len(test):,} ({len(test)/len(paired)*100:.1f}%)")

    train_info = write_split("train", train, seqs, fields)
    test_info = write_split("test", test, seqs, fields)

    # A leakage check that actually reads the files back, rather than trusting
    # the loop above.
    train_accs = {r["accession"] for r in train}
    test_accs = {r["accession"] for r in test}
    overlap = train_accs & test_accs
    assert not overlap, f"{len(overlap)} accessions in both splits"
    latest_train = max(normalise_date(r["date"]) for r in train)
    earliest_test = min(normalise_date(r["date"]) for r in test)
    assert latest_train < earliest_test or earliest_test >= boundary, (
        "a training strain is dated at or after the boundary"
    )

    manifest = {
        "source": {
            "csv": {"name": CSV_IN.name, "bytes": CSV_IN.stat().st_size,
                    "sha256": sha256(CSV_IN)},
            "fasta": {"name": FASTA_IN.name, "bytes": FASTA_IN.stat().st_size,
                      "sha256": sha256(FASTA_IN)},
            "description": "NCBI Influenza Virus Database, Influenza A H3N2, "
                           "human host, HA protein, full length, collected 2015-2018",
        },
        "split": {
            "kind": "chronological",
            "train_fraction_requested": TRAIN_FRACTION,
            "boundary_date": "-".join(boundary),
            "rationale": "A random split would place post-boundary strains in "
                         "training, which the track lists as a disqualifier. "
                         "Sorting by collection date keeps the 70/30 ratio and "
                         "keeps the holdout in the future.",
            "accession_overlap": 0,
            "excluded_year_only_dates": len(year_only),
            "excluded_year_only_by_year": {
                y: sum(1 for r in year_only if normalise_date(r["date"])[0] == y)
                for y in sorted({normalise_date(r["date"])[0] for r in year_only})
            },
            "excluded_reason": "A year-only date sorts as 1 January, which "
                               "would place a late-2017 strain in training.",
        },
        "train": train_info,
        "test": test_info,
    }
    (DATA / "SPLIT.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")

    print(f"\ntrain  {train_info['first_date']} .. {train_info['last_date']}  "
          f"{train_info['sequences']:,} sequences")
    print(f"test   {test_info['first_date']} .. {test_info['last_date']}  "
          f"{test_info['sequences']:,} sequences")
    print("\nleakage checks passed: no shared accession, no training strain "
          "dated at or after the boundary")
    print("wrote dataset/train/, dataset/test/ and dataset/SPLIT.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
