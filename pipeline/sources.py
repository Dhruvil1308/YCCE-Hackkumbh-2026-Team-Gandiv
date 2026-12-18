"""Canonical, open data sources for the MED-02 PathoShield pipeline.

Every source here is public and licence-compatible. Nothing in this file is
keyed to a judge input: these are reference sequences, structures, published
deep-mutational-scanning measurements and date-windowed surveillance
frequencies used to FIT and to EVALUATE the model before the stage run.

The temporal cutoff is the single most important constant in the project.
Anything dated on or after CUTOFF is holdout and must never reach training,
feature fitting, threshold selection or model selection.
"""

from __future__ import annotations

# --- Temporal holdout -------------------------------------------------------
# Pre-Omicron. B.1.1.529 was designated a VOC by WHO on 2021-11-26; the first
# deposited genomes are dated 2021-11-11. We cut a clear margin before that so
# no Omicron-lineage sequence can leak into the training window.
CUTOFF = "2021-11-01"
TRAIN_FROM = "2019-12-01"
TRAIN_TO = "2021-10-31"
HOLDOUT_FROM = "2021-11-01"
HOLDOUT_TO = "2023-12-31"

# --- Reference target -------------------------------------------------------
# SARS-CoV-2 spike glycoprotein, Wuhan-Hu-1. 1273 aa.
SPIKE_UNIPROT = "P0DTC2"
SPIKE_GENE = "S"

# Receptor-binding domain, as used by Starr et al. 2020 DMS.
RBD_START = 331
RBD_END = 531

USER_AGENT = "PathoShield-AI/0.1 (HackKumbh MED-02 research pipeline)"

# --- Downloads --------------------------------------------------------------
# name -> (url, kind). kind drives parsing downstream.
DOWNLOADS: dict[str, tuple[str, str]] = {
    # Reference sequence.
    "spike_reference.fasta": (
        f"https://rest.uniprot.org/uniprotkb/{SPIKE_UNIPROT}.fasta",
        "fasta",
    ),
    # Structures. 6M0J is the RBD bound to human ACE2 and gives us the true receptor
    # contact set; 6VXX is the closed prefusion trimer and gives whole-ectodomain
    # solvent accessibility in a biologically assembled context.
    "6M0J.pdb": ("https://files.rcsb.org/download/6M0J.pdb", "pdb"),
    "6VXX.pdb": ("https://files.rcsb.org/download/6VXX.pdb", "pdb"),
    # Bloom lab antibody-escape maps (Greaney/Starr et al.). Published and
    # deposited well before the cutoff; used for weight fitting only.
    "rbd_antibody_escape.csv": (
        "https://raw.githubusercontent.com/jbloomlab/SARS2_RBD_Ab_escape_maps"
        "/main/processed_data/escape_calculator_data.csv",
        "csv",
    ),
    # Starr et al. 2020 RBD DMS: ACE2-binding (delta log10 Ka) and RBD
    # expression per single mutant. Git-LFS, so fetched via the media host.
    "rbd_dms_binding_expression.csv": (
        "https://media.githubusercontent.com/media/jbloomlab/SARS-CoV-2-RBD_DMS"
        "/master/results/single_mut_effects/single_mut_effects.csv",
        "csv",
    ),
}

# --- Surveillance frequency windows ----------------------------------------
# GenSpectrum LAPIS over the Nextstrain *open* (GenBank-derived) SARS-CoV-2
# dataset. Date-filtered, so the pre/post cutoff split is enforced at the
# query itself rather than by post-hoc filtering we could get wrong.
LAPIS_BASE = "https://lapis.cov-spectrum.org/open/v2/sample/aminoAcidMutations"
LAPIS_WINDOWS = {
    "freq_pre_cutoff.json": {
        "dateFrom": TRAIN_FROM,
        "dateTo": TRAIN_TO,
        "minProportion": "0.0001",
    },
    "freq_post_cutoff.json": {
        "dateFrom": HOLDOUT_FROM,
        "dateTo": HOLDOUT_TO,
        "minProportion": "0.0001",
    },
}

# --- Host receptor / entry-factor expression -------------------------------
# Human Protein Atlas consensus tissue RNA (nTPM). These are the entry factors
# that actually gate SARS-CoV-2 tropism in the literature.
HPA_GENES = [
    "ACE2",  # primary receptor
    "TMPRSS2",  # surface priming protease -> early/plasma-membrane entry
    "CTSL",  # endosomal protease -> late/endosomal entry
    "NRP1",  # neuropilin-1, co-factor, raises neuro/olfactory entry
    "BSG",  # basigin/CD147, proposed alternative receptor
    "FURIN",  # S1/S2 precleavage
    "ANPEP",  # aminopeptidase N, gut-enriched CoV receptor
]

# HPA consensus tissues standing in for the five MED-02 compartments.
#
# HONESTY NOTE, carried through to the UI and EVAL_REPORT: the HPA consensus
# tissue set contains no nasal epithelium, nasopharynx, bronchus or trachea.
# We verified this by probing the API - those column names return no data. So
# the "nasal" compartment is an UPPER-AERODIGESTIVE PROXY built from the
# closest tissues HPA does publish. It is labelled as a proxy everywhere it
# appears. We do not invent a nasal number.
HPA_TISSUE_COLUMNS = {
    "nasal": ["salivary gland", "tonsil", "tongue", "esophagus"],
    "lung": ["lung"],
    "gut": ["small intestine", "duodenum", "colon", "rectum"],
    "cns": [
        "cerebral cortex",
        "hippocampal formation",
        "hypothalamus",
        "basal ganglia",
        "midbrain",
        "cerebellum",
        "choroid plexus",  # blood-CSF barrier, the documented CNS entry route
        "spinal cord",
    ],
    "liver": ["liver"],
}

# Compartments whose expression is a proxy rather than a direct measurement.
PROXY_COMPARTMENTS = {"nasal"}

COMPARTMENTS = ["nasal", "lung", "gut", "cns", "liver"]

# --- Leakage control on the antibody-escape maps ---------------------------
# The Bloom escape maps mix antibodies elicited by pre-Omicron infection with
# antibodies elicited by BA.1/BA.2/BA.5 infection. The latter encode knowledge
# of post-cutoff variants and must never reach weight fitting. We keep only
# conditions whose eliciting virus is pre-Omicron.
ESCAPE_ELICITING_ALLOWED = {
    "SARS-CoV-2;pre-Omicron SARS-CoV-2",
    "SARS-CoV-1 then SARS-CoV-2",
}
ESCAPE_ELICITING_BLOCKED_SUBSTRING = "BA."
