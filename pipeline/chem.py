"""Amino-acid biochemistry, mirroring lib/engine/aminoacids.ts exactly.

The Python side fits the weights and the TypeScript side scores the judge's
upload. If these two drifted apart the reported AUROC would not describe the
thing running on stage, so tests/engine-parity.test.mjs checks them against a
shared fixture.
"""

from __future__ import annotations

AA = "ACDEFGHIKLMNPQRSTVWY"

HYDROPATHY = {
    "A": 1.8, "R": -4.5, "N": -3.5, "D": -3.5, "C": 2.5, "Q": -3.5,
    "E": -3.5, "G": -0.4, "H": -3.2, "I": 4.5, "L": 3.8, "K": -3.9,
    "M": 1.9, "F": 2.8, "P": -1.6, "S": -0.8, "T": -0.7, "W": -0.9,
    "Y": -1.3, "V": 4.2,
}

CHARGE = {
    "A": 0, "R": 1, "N": 0, "D": -1, "C": 0, "Q": 0, "E": -1, "G": 0,
    "H": 0.1, "I": 0, "L": 0, "K": 1, "M": 0, "F": 0, "P": 0, "S": 0,
    "T": 0, "W": 0, "Y": 0, "V": 0,
}

VOLUME = {
    "A": 88.6, "R": 173.4, "N": 114.1, "D": 111.1, "C": 108.5, "Q": 143.8,
    "E": 138.4, "G": 60.1, "H": 153.2, "I": 166.7, "L": 166.7, "K": 168.6,
    "M": 162.9, "F": 189.9, "P": 112.7, "S": 89.0, "T": 116.1, "W": 227.8,
    "Y": 193.6, "V": 140.0,
}

# Grantham 1974: atomic composition, polarity, molecular volume.
_G = {
    "S": (1.42, 9.2, 32), "R": (0.65, 10.5, 124), "L": (0.0, 4.9, 111),
    "P": (0.39, 8.0, 32.5), "T": (0.71, 8.6, 61), "A": (0.0, 8.1, 31),
    "V": (0.0, 5.9, 84), "G": (0.74, 9.0, 3), "I": (0.0, 5.2, 111),
    "F": (0.0, 5.2, 132), "Y": (0.2, 6.2, 136), "C": (2.75, 5.5, 55),
    "H": (0.58, 10.4, 96), "Q": (0.89, 10.5, 85), "N": (1.33, 11.6, 56),
    "K": (0.33, 11.3, 119), "D": (1.38, 13.0, 54), "E": (0.92, 12.3, 83),
    "M": (0.0, 5.7, 105), "W": (0.13, 5.4, 170),
}

_ALPHA, _BETA, _GAMMA, _SCALE = 1.833, 0.1018, 0.000399, 50.723


def grantham(a: str, b: str) -> float:
    if a not in _G or b not in _G:
        return 0.0
    ca, pa, va = _G[a]
    cb, pb, vb = _G[b]
    d = (
        _ALPHA * (ca - cb) ** 2
        + _BETA * (pa - pb) ** 2
        + _GAMMA * (va - vb) ** 2
    ) ** 0.5
    return _SCALE * d


def charge_shift(a: str, b: str) -> float:
    if a not in CHARGE or b not in CHARGE:
        return 0.0
    return abs(CHARGE[a] - CHARGE[b])


def charge_delta(a: str, b: str) -> float:
    if a not in CHARGE or b not in CHARGE:
        return 0.0
    return CHARGE[b] - CHARGE[a]


def hydropathy_shift(a: str, b: str) -> float:
    if a not in HYDROPATHY or b not in HYDROPATHY:
        return 0.0
    return abs(HYDROPATHY[a] - HYDROPATHY[b])


def volume_shift(a: str, b: str) -> float:
    if a not in VOLUME or b not in VOLUME:
        return 0.0
    return abs(VOLUME[a] - VOLUME[b])


def dissimilarity(a: str, b: str) -> float:
    if a == b:
        return 0.0
    g = min(1.0, grantham(a, b) / 215.0)
    c = min(1.0, charge_shift(a, b) / 2.0)
    return 0.75 * g + 0.25 * c
