"""Build influenza H3N2 HA features from the training split only.

    py pipeline/flu_build.py

Produces cache/flu/:
  reference.fasta    consensus HA derived from TRAINING sequences only
  site_features.json per-site accessibility, entropy and structure provenance
  frequencies.json   per-mutation frequency in the train and test periods

The reference is the training-period consensus, not a strain picked after the
fact. Computing it from the test period, or from a strain chosen because it
resembles later ones, would leak the future into the thing every mutation is
measured against.

Test-period sequences are read for one purpose only: to build the labels the
model is scored against. No feature is derived from them.
"""

from __future__ import annotations

import csv
import json
import math
import sys
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import chem  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "dataset"
RAW = ROOT / "cache" / "raw"
OUT = ROOT / "cache" / "flu"

AA = chem.AA
STRUCTURE = "4O5N"  # A/Victoria/361/2011 H3N2 HA, close to the 2015-18 strains
USER_AGENT = "PathoShield-AI/0.1 (HackKumbh MED-02 research pipeline)"

MAX_ASA = {
    "A": 129, "R": 274, "N": 195, "D": 193, "C": 167, "E": 223, "Q": 225,
    "G": 104, "H": 224, "I": 197, "L": 201, "K": 236, "M": 224, "F": 240,
    "P": 159, "S": 155, "T": 172, "W": 285, "Y": 263, "V": 174,
}
THREE_TO_ONE = {
    "ALA": "A", "ARG": "R", "ASN": "N", "ASP": "D", "CYS": "C", "GLU": "E",
    "GLN": "Q", "GLY": "G", "HIS": "H", "ILE": "I", "LEU": "L", "LYS": "K",
    "MET": "M", "PHE": "F", "PRO": "P", "SER": "S", "THR": "T", "TRP": "W",
    "TYR": "Y", "VAL": "V",
}


def read_fasta(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    acc: str | None = None
    chunks: list[str] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith(">"):
            if acc:
                out[acc] = "".join(chunks)
            acc = line[1:].split()[0]
            chunks = []
        else:
            chunks.append(line)
    if acc:
        out[acc] = "".join(chunks)
    return out


def consensus(seqs: list[str], length: int) -> str:
    """Most common standard residue at each position across training strains."""
    ref = []
    for i in range(length):
        counts: Counter[str] = Counter()
        for s in seqs:
            if i < len(s) and s[i] in AA:
                counts[s[i]] += 1
        ref.append(counts.most_common(1)[0][0] if counts else "X")
    return "".join(ref)


def mutation_counts(
    seqs: list[str], reference: str
) -> tuple[dict[str, int], list[int]]:
    """Count each substitution against the reference, and coverage per site.

    Every sequence here is the same length as the reference bar one, so the
    comparison is positional. Ambiguous residues are counted as uncovered
    rather than as a mutation, which stops an X at a site inflating its
    apparent variability.
    """
    counts: dict[str, int] = defaultdict(int)
    coverage = [0] * len(reference)
    for s in seqs:
        if len(s) != len(reference):
            continue
        for i, (r, q) in enumerate(zip(reference, s)):
            if q not in AA:
                continue
            coverage[i] += 1
            if q != r:
                counts[f"{i + 1}:{q}"] += 1
    return dict(counts), coverage


def to_proportion(counts: dict[str, int], coverage: list[int]) -> dict[str, float]:
    out: dict[str, float] = {}
    for key, n in counts.items():
        site = int(key.split(":")[0])
        cov = coverage[site - 1]
        if cov > 0:
            out[key] = n / cov
    return out


def site_entropy(props: dict[str, float], length: int) -> list[float]:
    by_site: dict[int, list[float]] = defaultdict(list)
    for key, p in props.items():
        by_site[int(key.split(":")[0])].append(min(1.0, p))
    ent = [0.0] * length
    for site, ps in by_site.items():
        total = min(1.0, sum(ps))
        parts = [p for p in ps if p > 0] + [max(1e-9, 1.0 - total)]
        ent[site - 1] = round(-sum(p * math.log(p) for p in parts if p > 0), 6)
    return ent


def fetch_structure() -> Path:
    RAW.mkdir(parents=True, exist_ok=True)
    dest = RAW / f"{STRUCTURE}.pdb"
    if dest.exists():
        return dest
    url = f"https://files.rcsb.org/download/{STRUCTURE}.pdb"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as resp:
        dest.write_bytes(resp.read())
    return dest


def structure_rsa(reference: str) -> tuple[list[float | None], dict]:
    """Relative accessibility per reference site, mapped through alignment.

    The PDB entry is a different strain in mature-HA numbering, while the
    reference is a full precursor including the signal peptide. Rather than
    assume a fixed offset, the structure's own sequence is aligned to the
    reference and residues are mapped through that alignment.
    """
    from Bio.Align import PairwiseAligner
    from Bio.PDB import PDBParser
    from Bio.PDB.SASA import ShrakeRupley

    path = fetch_structure()
    model = PDBParser(QUIET=True).get_structure("ha", path)[0]
    for chain in list(model):
        for res in list(chain):
            if res.id[0] != " ":
                chain.detach_child(res.id)
        if len(chain) == 0:
            model.detach_child(chain.id)
    ShrakeRupley().compute(model, level="R")

    # Local alignment, because each chain is a FRAGMENT of the precursor: HA1
    # and HA2 are cleaved from one chain, and the structure also omits the
    # signal peptide. Aligning globally charges a 173-residue HA2 chain for
    # the ~390 residues of reference it does not cover, which scored it at
    # -70 and silently dropped the whole stem from the accessibility map.
    aligner = PairwiseAligner()
    aligner.mode = "local"
    aligner.open_gap_score = -11
    aligner.extend_gap_score = -1
    aligner.match_score = 2
    aligner.mismatch_score = -1

    rsa: list[float | None] = [None] * len(reference)
    mapped = 0
    used_chains: list[str] = []

    for chain in model:
        residues = [r for r in chain if THREE_TO_ONE.get(r.get_resname())]
        if len(residues) < 40:
            continue
        chain_seq = "".join(THREE_TO_ONE[r.get_resname()] for r in residues)
        try:
            alignment = aligner.align(reference, chain_seq)[0]
        except Exception:
            continue
        # Only trust a chain that clearly corresponds to part of HA.
        if alignment.score < len(chain_seq) * 0.8:
            continue
        used_chains.append(chain.id)
        ref_idx, chain_idx = alignment.aligned
        for (rs, re_), (cs, ce) in zip(ref_idx, chain_idx):
            for k in range(re_ - rs):
                i = rs + k
                res = residues[cs + k]
                one = THREE_TO_ONE[res.get_resname()]
                if reference[i] != one:
                    continue
                value = round(min(1.5, res.sasa / MAX_ASA[one]), 4)
                if rsa[i] is None:
                    rsa[i] = value
                    mapped += 1

    info = {
        "pdb": STRUCTURE,
        "chains_used": sorted(used_chains),
        "sites_mapped": mapped,
        "coverage": round(mapped / len(reference), 4),
        "method": "Shrake-Rupley on the assembled chains, mapped by global "
                  "alignment of each chain to the training consensus",
    }
    return rsa, info


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)

    train = read_fasta(DATA / "train" / "train.fa")
    test = read_fasta(DATA / "test" / "test.fa")
    print(f"train sequences : {len(train):,}")
    print(f"test sequences  : {len(test):,}")

    lengths = Counter(len(s) for s in train.values())
    length = lengths.most_common(1)[0][0]
    print(f"modal length    : {length}")

    reference = consensus(list(train.values()), length)
    assert "X" not in reference, "consensus has an undetermined position"
    (OUT / "reference.fasta").write_text(
        f">HA_train_consensus H3N2 human, consensus of {len(train)} training "
        f"strains collected before 2017-11-01\n"
        + "\n".join(reference[i : i + 70] for i in range(0, len(reference), 70))
        + "\n",
        encoding="utf-8",
    )
    print(f"reference       : training consensus, {len(reference)} aa")

    train_counts, train_cov = mutation_counts(list(train.values()), reference)
    test_counts, test_cov = mutation_counts(list(test.values()), reference)
    pre = to_proportion(train_counts, train_cov)
    post = to_proportion(test_counts, test_cov)
    print(f"distinct substitutions: train {len(pre):,}  test {len(post):,}")

    entropy = site_entropy(pre, len(reference))

    print(f"structure       : fetching {STRUCTURE}…")
    rsa, rsa_info = structure_rsa(reference)
    print(f"                  {rsa_info['sites_mapped']} sites mapped "
          f"({rsa_info['coverage']*100:.1f}%) from chains "
          f"{','.join(rsa_info['chains_used'])}")

    (OUT / "site_features.json").write_text(
        json.dumps(
            {
                "length": len(reference),
                "sequence": reference,
                "rsa": rsa,
                "train_entropy": entropy,
                "train_coverage": train_cov,
                "test_coverage": test_cov,
                "provenance": {"rsa": rsa_info},
            },
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    (OUT / "frequencies.json").write_text(
        json.dumps(
            {
                "boundary": json.loads((DATA / "SPLIT.json").read_text())["split"][
                    "boundary_date"
                ],
                "train_sequences": len(train),
                "test_sequences": len(test),
                "pre": pre,
                "post": post,
            },
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    top = sorted(post.items(), key=lambda kv: -kv[1])[:8]
    print("\nmost common substitutions in the held-out period:")
    for key, p in top:
        site, aa = key.split(":")
        before = pre.get(key, 0.0)
        print(f"   {reference[int(site)-1]}{site}{aa:<2} test {p*100:5.1f}%   "
              f"train {before*100:5.1f}%")
    for name in ("reference.fasta", "site_features.json", "frequencies.json"):
        p = OUT / name
        print(f"wrote cache/flu/{name}  ({p.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
