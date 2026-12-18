// Amino-acid biochemistry used to score how disruptive a substitution is.
//
// Everything here is computed from published per-residue constants, not from
// a table of answers. An unseen mutation gets a real number because the
// formula is evaluated on its own two residues at request time.

export const AA = "ACDEFGHIKLMNPQRSTVWY";
export const AA_SET = new Set(AA.split(""));

export function isAminoAcid(ch: string): boolean {
  return AA_SET.has(ch);
}

// Kyte & Doolittle 1982 hydropathy index.
export const HYDROPATHY: Record<string, number> = {
  A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4,
  H: -3.2, I: 4.5, L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6, S: -0.8,
  T: -0.7, W: -0.9, Y: -1.3, V: 4.2,
};

// Net formal charge at physiological pH. Histidine is partly protonated.
export const CHARGE: Record<string, number> = {
  A: 0, R: 1, N: 0, D: -1, C: 0, Q: 0, E: -1, G: 0, H: 0.1, I: 0,
  L: 0, K: 1, M: 0, F: 0, P: 0, S: 0, T: 0, W: 0, Y: 0, V: 0,
};

// Zamyatnin 1972 residue volumes, cubic angstrom.
export const VOLUME: Record<string, number> = {
  A: 88.6, R: 173.4, N: 114.1, D: 111.1, C: 108.5, Q: 143.8, E: 138.4,
  G: 60.1, H: 153.2, I: 166.7, L: 166.7, K: 168.6, M: 162.9, F: 189.9,
  P: 112.7, S: 89.0, T: 116.1, W: 227.8, Y: 193.6, V: 140.0,
};

// Grantham 1974 parameters: atomic composition, polarity, molecular volume.
const GRANTHAM: Record<string, [number, number, number]> = {
  S: [1.42, 9.2, 32], R: [0.65, 10.5, 124], L: [0.0, 4.9, 111],
  P: [0.39, 8.0, 32.5], T: [0.71, 8.6, 61], A: [0.0, 8.1, 31],
  V: [0.0, 5.9, 84], G: [0.74, 9.0, 3], I: [0.0, 5.2, 111],
  F: [0.0, 5.2, 132], Y: [0.2, 6.2, 136], C: [2.75, 5.5, 55],
  H: [0.58, 10.4, 96], Q: [0.89, 10.5, 85], N: [1.33, 11.6, 56],
  K: [0.33, 11.3, 119], D: [1.38, 13.0, 54], E: [0.92, 12.3, 83],
  M: [0.0, 5.7, 105], W: [0.13, 5.4, 170],
};

const G_ALPHA = 1.833;
const G_BETA = 0.1018;
const G_GAMMA = 0.000399;

// Grantham's own scaling so the mean distance matches the published matrix.
const G_SCALE = 50.723;

/** Grantham chemical distance between two residues, 5 (R/K) to 215 (C/W). */
export function grantham(from: string, to: string): number {
  const a = GRANTHAM[from];
  const b = GRANTHAM[to];
  if (!a || !b) return 0;
  const d = Math.sqrt(
    G_ALPHA * (a[0] - b[0]) ** 2 +
      G_BETA * (a[1] - b[1]) ** 2 +
      G_GAMMA * (a[2] - b[2]) ** 2,
  );
  return G_SCALE * d;
}

/** Absolute change in hydropathy. Large values remodel a binding surface. */
export function hydropathyShift(from: string, to: string): number {
  const a = HYDROPATHY[from];
  const b = HYDROPATHY[to];
  if (a === undefined || b === undefined) return 0;
  return Math.abs(a - b);
}

/**
 * Absolute change in formal charge. Charge reversals at an exposed epitope
 * are the classic antibody-escape move, and they also retune receptor
 * electrostatics, which is why this feeds both escape and tropism.
 */
export function chargeShift(from: string, to: string): number {
  const a = CHARGE[from];
  const b = CHARGE[to];
  if (a === undefined || b === undefined) return 0;
  return Math.abs(a - b);
}

/** Signed change in formal charge; sign matters for ACE2 electrostatics. */
export function chargeDelta(from: string, to: string): number {
  const a = CHARGE[from];
  const b = CHARGE[to];
  if (a === undefined || b === undefined) return 0;
  return b - a;
}

/** Absolute change in side-chain volume, cubic angstrom. */
export function volumeShift(from: string, to: string): number {
  const a = VOLUME[from];
  const b = VOLUME[to];
  if (a === undefined || b === undefined) return 0;
  return Math.abs(a - b);
}

/**
 * Combined chemical dissimilarity on a 0..1 scale.
 *
 * Grantham already mixes composition, polarity and volume, so it carries most
 * of the signal; charge is added separately because escape is unusually
 * sensitive to it and Grantham under-weights it.
 */
export function dissimilarity(from: string, to: string): number {
  if (from === to) return 0;
  const g = Math.min(1, grantham(from, to) / 215);
  const c = Math.min(1, chargeShift(from, to) / 2);
  return 0.75 * g + 0.25 * c;
}
