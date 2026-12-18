"""Derive per-site and per-mutation features for the escape model.

Reads only cache/raw/. Writes compact JSON into cache/spike/ that both the
Python evaluation and the TypeScript runtime consume. No network.

    py pipeline/build_features.py

Features, and why each is here:

  rsa                relative solvent accessibility on the closed prefusion
                     trimer (6VXX). Buried sites cannot be reached by an
                     antibody, so escape there is implausible however much the
                     language model likes the substitution.
  ace2_distance      minimum heavy-atom distance from the site to human ACE2
                     in 6M0J. Drives receptor-affinity change and therefore
                     tropism.
  ab_escape          mean antibody-escape fraction at the site, restricted to
                     antibodies elicited by PRE-OMICRON exposure.
  dms_bind/dms_expr  Starr et al. 2020 ACE2 binding and RBD expression per
                     single mutant. These are the viability constraints: a
                     mutation that destroys folding is not a threat.
  pre_entropy        Shannon entropy of observed substitutions at the site in
                     the PRE-cutoff surveillance window only.
"""

from __future__ import annotations

import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sources  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "cache" / "raw"
OUT = ROOT / "cache" / "spike"

AA = "ACDEFGHIKLMNPQRSTVWY"

# Tien et al. 2013 theoretical maximum accessible surface area, A^2.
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


def read_reference() -> str:
    text = (RAW / "spike_reference.fasta").read_text(encoding="utf-8")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    return "".join(ln for ln in lines[1:] if not ln.startswith(">"))


# --- structure --------------------------------------------------------------
def compute_rsa(seq: str) -> tuple[list[float | None], dict]:
    """Relative solvent accessibility per spike site from the 6VXX trimer."""
    from Bio.PDB import PDBParser
    from Bio.PDB.SASA import ShrakeRupley

    parser = PDBParser(QUIET=True)
    struct = parser.get_structure("6vxx", RAW / "6VXX.pdb")
    model = struct[0]

    # Keep only the three protein chains; drop waters, sugars and ligands so
    # the surface we measure is the protein surface.
    for chain in list(model):
        for res in list(chain):
            if res.id[0] != " ":
                chain.detach_child(res.id)
    for chain in list(model):
        if len(chain) == 0:
            model.detach_child(chain.id)

    ShrakeRupley().compute(model, level="R")

    rsa: list[float | None] = [None] * len(seq)
    matched = 0
    mismatched = 0
    chain = model["A"]
    for res in chain:
        one = THREE_TO_ONE.get(res.get_resname())
        if one is None:
            continue
        num = res.id[1]  # author numbering == spike numbering for 6VXX
        i = num - 1
        if not (0 <= i < len(seq)):
            continue
        if seq[i] != one:
            mismatched += 1
            continue
        matched += 1
        rsa[i] = round(min(1.5, res.sasa / MAX_ASA[one]), 4)

    info = {
        "pdb": "6VXX",
        "chain": "A",
        "residues_matched": matched,
        "residues_mismatched": mismatched,
        "coverage": round(matched / len(seq), 4),
    }
    return rsa, info


def compute_ace2_distance(seq: str) -> tuple[list[float | None], dict]:
    """Minimum heavy-atom distance from each spike site to ACE2 in 6M0J."""
    from Bio.PDB import PDBParser

    parser = PDBParser(QUIET=True)
    model = parser.get_structure("6m0j", RAW / "6M0J.pdb")[0]

    # 6M0J: chain A is ACE2, chain E is the spike RBD.
    ace2_atoms = [
        a
        for res in model["A"]
        if res.id[0] == " "
        for a in res
        if a.element != "H"
    ]
    ace2_xyz = np.array([a.coord for a in ace2_atoms], dtype=np.float32)

    dist: list[float | None] = [None] * len(seq)
    matched = 0
    for res in model["E"]:
        if res.id[0] != " ":
            continue
        one = THREE_TO_ONE.get(res.get_resname())
        if one is None:
            continue
        i = res.id[1] - 1
        if not (0 <= i < len(seq)) or seq[i] != one:
            continue
        xyz = np.array(
            [a.coord for a in res if a.element != "H"], dtype=np.float32
        )
        if not len(xyz):
            continue
        d = np.sqrt(((xyz[:, None, :] - ace2_xyz[None, :, :]) ** 2).sum(-1)).min()
        dist[i] = round(float(d), 3)
        matched += 1

    info = {
        "pdb": "6M0J",
        "spike_chain": "E",
        "ace2_chain": "A",
        "residues_matched": matched,
        "contacts_within_5A": sum(1 for d in dist if d is not None and d < 5.0),
    }
    return dist, info


# --- deep mutational scanning ----------------------------------------------
def load_dms(seq: str) -> tuple[dict, dict]:
    """Starr et al. 2020 ACE2 binding and expression, keyed 'site:mutantAA'."""
    bind: dict[str, float] = {}
    expr: dict[str, float] = {}
    bad = 0
    with open(RAW / "rbd_dms_binding_expression.csv", newline="") as fh:
        for row in csv.DictReader(fh):
            try:
                site = int(row["site_SARS2"])
            except (TypeError, ValueError):
                continue
            wt, mut = row["wildtype"], row["mutant"]
            if mut not in AA or wt not in AA:
                continue
            if not (1 <= site <= len(seq)) or seq[site - 1] != wt:
                bad += 1
                continue
            key = f"{site}:{mut}"
            for col, store in (("bind_avg", bind), ("expr_avg", expr)):
                raw = (row.get(col) or "").strip()
                if raw and raw != "NA":
                    try:
                        store[key] = float(raw)
                    except ValueError:
                        pass
    info = {
        "source": "Starr et al. 2020 RBD DMS",
        "binding_measurements": len(bind),
        "expression_measurements": len(expr),
        "reference_mismatches_dropped": bad,
    }
    return {"bind": bind, "expr": expr}, info


def load_escape(seq: str) -> tuple[list[float | None], dict]:
    """Per-site antibody escape, PRE-OMICRON eliciting antibodies only."""
    per_site: dict[int, list[float]] = defaultdict(list)
    kept_conditions: set[str] = set()
    dropped_conditions: set[str] = set()
    kept_rows = dropped_rows = 0

    with open(RAW / "rbd_antibody_escape.csv", newline="") as fh:
        for row in csv.DictReader(fh):
            elic = (row.get("eliciting_virus") or "").strip()
            cond = row.get("condition", "")
            # Leakage control: anything elicited by a BA.* infection encodes
            # post-cutoff knowledge and is excluded.
            if sources.ESCAPE_ELICITING_BLOCKED_SUBSTRING in elic:
                dropped_conditions.add(cond)
                dropped_rows += 1
                continue
            if elic not in sources.ESCAPE_ELICITING_ALLOWED:
                dropped_conditions.add(cond)
                dropped_rows += 1
                continue
            try:
                site = int(row["site"])
                val = float(row["escape"])
            except (TypeError, ValueError):
                continue
            if not (1 <= site <= len(seq)):
                continue
            per_site[site].append(val)
            kept_conditions.add(cond)
            kept_rows += 1

    escape: list[float | None] = [None] * len(seq)
    for site, vals in per_site.items():
        escape[site - 1] = round(float(np.mean(vals)), 5)

    info = {
        "source": "Bloom lab SARS2_RBD_Ab_escape_maps",
        "rows_kept": kept_rows,
        "rows_dropped_post_cutoff_elicited": dropped_rows,
        "antibodies_kept": len(kept_conditions),
        "antibodies_dropped": len(dropped_conditions - kept_conditions),
        "allowed_eliciting_virus": sorted(sources.ESCAPE_ELICITING_ALLOWED),
        "sites_with_escape": sum(1 for e in escape if e is not None),
    }
    return escape, info


# --- surveillance -----------------------------------------------------------
def load_frequencies(window: str, seq: str) -> dict[str, float]:
    """mutation key 'site:mutantAA' -> proportion, for one date window."""
    blob = json.loads((RAW / f"freq_{window}_cutoff.json").read_text())
    out: dict[str, float] = {}
    for row in blob["data"]:
        mut_to = row.get("mutationTo")
        mut_from = row.get("mutationFrom")
        pos = row.get("position")
        if mut_to not in AA or mut_from not in AA or pos is None:
            continue
        if not (1 <= pos <= len(seq)) or seq[pos - 1] != mut_from:
            continue
        out[f"{pos}:{mut_to}"] = float(row["proportion"])
    return out


def pre_cutoff_entropy(pre: dict[str, float], seq: str) -> list[float]:
    """Shannon entropy of observed substitution at each site, pre-cutoff only."""
    by_site: dict[int, list[float]] = defaultdict(list)
    for key, prop in pre.items():
        site = int(key.split(":")[0])
        by_site[site].append(min(1.0, prop))
    ent = [0.0] * len(seq)
    for site, props in by_site.items():
        total = min(1.0, sum(props))
        ps = [p for p in props if p > 0] + [max(1e-9, 1.0 - total)]
        ent[site - 1] = round(
            float(-sum(p * math.log(p) for p in ps if p > 0)), 5
        )
    return ent


# --- host receptor expression ----------------------------------------------
def build_receptor_profile() -> dict:
    blob = json.loads((RAW / "hpa_receptor_expression.json").read_text())
    genes = blob["genes"]
    profile: dict[str, dict[str, float]] = {}
    for comp, tissues in sources.HPA_TISSUE_COLUMNS.items():
        profile[comp] = {}
        for gene, row in genes.items():
            vals = []
            for t in tissues:
                key = f"Tissue RNA - {t} [nTPM]"
                raw = row.get(key)
                if raw is None or raw == "":
                    continue
                try:
                    vals.append(float(raw))
                except ValueError:
                    continue
            profile[comp][gene] = round(
                float(np.mean(vals)) if vals else 0.0, 4
            )
    return {
        "units": "nTPM, Human Protein Atlas consensus tissue RNA",
        "compartments": sources.COMPARTMENTS,
        "proxy_compartments": sorted(sources.PROXY_COMPARTMENTS),
        "tissue_mapping": sources.HPA_TISSUE_COLUMNS,
        "expression": profile,
    }


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    seq = read_reference()
    print(f"reference length {len(seq)}")

    print("[1/6] solvent accessibility from 6VXX…")
    rsa, rsa_info = compute_rsa(seq)
    print(f"      {rsa_info}")

    print("[2/6] ACE2 interface distances from 6M0J…")
    ace2, ace2_info = compute_ace2_distance(seq)
    print(f"      {ace2_info}")

    print("[3/6] RBD deep mutational scanning…")
    dms, dms_info = load_dms(seq)
    print(f"      {dms_info}")

    print("[4/6] antibody escape (pre-Omicron elicited only)…")
    escape, escape_info = load_escape(seq)
    print(f"      {escape_info}")

    print("[5/6] surveillance frequencies…")
    pre = load_frequencies("pre", seq)
    post = load_frequencies("post", seq)
    ent = pre_cutoff_entropy(pre, seq)
    print(f"      pre={len(pre)} post={len(post)} mutations")

    print("[6/6] host receptor expression…")
    receptors = build_receptor_profile()
    for comp in sources.COMPARTMENTS:
        e = receptors["expression"][comp]
        print(f"      {comp:6} ACE2={e['ACE2']:8.2f}  TMPRSS2={e['TMPRSS2']:7.2f}")

    (OUT / "site_features.json").write_text(
        json.dumps(
            {
                "length": len(seq),
                "sequence": seq,
                "rsa": rsa,
                "ace2_distance": ace2,
                "ab_escape": escape,
                "pre_entropy": ent,
                "provenance": {
                    "rsa": rsa_info,
                    "ace2": ace2_info,
                    "escape": escape_info,
                },
            },
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    (OUT / "dms.json").write_text(
        json.dumps({"provenance": dms_info, **dms}, separators=(",", ":")),
        encoding="utf-8",
    )
    (OUT / "frequencies.json").write_text(
        json.dumps(
            {
                "cutoff": sources.CUTOFF,
                "train_window": [sources.TRAIN_FROM, sources.TRAIN_TO],
                "holdout_window": [sources.HOLDOUT_FROM, sources.HOLDOUT_TO],
                "pre": pre,
                "post": post,
            },
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    (OUT / "receptors.json").write_text(
        json.dumps(receptors, indent=1), encoding="utf-8"
    )

    for name in ("site_features.json", "dms.json", "frequencies.json", "receptors.json"):
        p = OUT / name
        print(f"wrote {p.relative_to(ROOT)}  ({p.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
