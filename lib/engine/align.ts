// Global alignment of an uploaded sequence against the spike reference, and
// the mutation calls that come out of it.
//
// Needleman-Wunsch with affine gaps and BLOSUM62. A judge's mutant may carry
// substitutions, insertions and deletions at once, so a fixed-offset
// comparison is not enough: deletions such as the NTD 69-70 drop would shift
// every downstream call by two residues and turn one real variant into
// hundreds of phantom mutations.

import { AA } from "./aminoacids.ts";

const B62_ORDER = "ARNDCQEGHILKMFPSTWYV";
// Upper triangle of BLOSUM62, row-major, including the diagonal.
const B62_PACKED = [
  [4],
  [-1, 5],
  [-2, 0, 6],
  [-2, -2, 1, 6],
  [0, -3, -3, -3, 9],
  [-1, 1, 0, 0, -3, 5],
  [-1, 0, 0, 2, -4, 2, 5],
  [0, -2, 0, -1, -3, -2, -2, 6],
  [-2, 0, 1, -1, -3, 0, 0, -2, 8],
  [-1, -3, -3, -3, -1, -3, -3, -4, -3, 4],
  [-1, -2, -3, -4, -1, -2, -3, -4, -3, 2, 4],
  [-1, 2, 0, -1, -3, 1, 1, -2, -1, -3, -2, 5],
  [-1, -1, -2, -3, -1, 0, -2, -3, -2, 1, 2, -1, 5],
  [-2, -3, -3, -3, -2, -3, -3, -3, -1, 0, 0, -3, 0, 6],
  [-1, -2, -2, -1, -3, -1, -1, -2, -2, -3, -3, -1, -2, -4, 7],
  [1, -1, 1, 0, -1, 0, 0, 0, -1, -2, -2, 0, -1, -2, -1, 4],
  [0, -1, 0, -1, -1, -1, -1, -2, -2, -1, -1, -1, -1, -2, -1, 1, 5],
  [-3, -3, -4, -4, -2, -2, -3, -2, -2, -3, -2, -3, -1, 1, -4, -3, -2, 11],
  [-2, -2, -2, -3, -2, -1, -2, -3, 2, -1, -1, -2, -1, 3, -3, -2, -2, 2, 7],
  [0, -3, -3, -3, -1, -2, -2, -3, -3, 3, 1, -2, 1, -1, -2, -2, 0, -3, -1, 4],
];

const B62 = (() => {
  const m = new Int8Array(32 * 32).fill(-4);
  const idx = (c: string) => c.charCodeAt(0) - 65;
  for (let i = 0; i < B62_ORDER.length; i++) {
    for (let j = 0; j <= i; j++) {
      const v = B62_PACKED[i][j];
      const a = idx(B62_ORDER[i]);
      const b = idx(B62_ORDER[j]);
      m[a * 32 + b] = v;
      m[b * 32 + a] = v;
    }
  }
  return m;
})();

function score(a: string, b: string): number {
  const ai = a.charCodeAt(0) - 65;
  const bi = b.charCodeAt(0) - 65;
  if (ai < 0 || ai > 31 || bi < 0 || bi > 31) return -1;
  return B62[ai * 32 + bi];
}

const GAP_OPEN = -11;
const GAP_EXTEND = -1;

export type Mutation = {
  /** 1-based position in the spike reference. */
  site: number;
  /** Reference residue. */
  from: string;
  /** Observed residue, or "-" for a deletion. */
  to: string;
  /** "substitution" | "deletion" | "insertion" */
  kind: string;
  /** Inserted residues, for an insertion. */
  inserted?: string;
};

export type Alignment = {
  mutations: Mutation[];
  identity: number;
  aligned: number;
  /** Reference sites with no observed residue because the read stops short. */
  uncovered: number;
};

/**
 * Align query to reference and return the differences.
 *
 * Affine gaps are scored with three states (match, gap-in-query,
 * gap-in-reference) so that one long deletion costs far less than many short
 * ones, which is what real variants look like.
 */
export function align(reference: string, query: string): Alignment {
  const n = reference.length;
  const m = query.length;
  if (!m) {
    return { mutations: [], identity: 0, aligned: 0, uncovered: n };
  }

  const NEG = -1e9;
  // Rolling score rows; full traceback grid as 2 bits per state.
  const M = new Float64Array(m + 1);
  const X = new Float64Array(m + 1); // gap in reference (insertion in query)
  const Y = new Float64Array(m + 1); // gap in query (deletion vs reference)
  const Mp = new Float64Array(m + 1);
  const Xp = new Float64Array(m + 1);
  const Yp = new Float64Array(m + 1);
  const ptr = new Uint8Array((n + 1) * (m + 1));

  Mp[0] = 0;
  Xp[0] = NEG;
  Yp[0] = NEG;
  for (let j = 1; j <= m; j++) {
    Mp[j] = NEG;
    Xp[j] = GAP_OPEN + (j - 1) * GAP_EXTEND;
    Yp[j] = NEG;
    ptr[j] = 1; // came from X
  }

  for (let i = 1; i <= n; i++) {
    M[0] = NEG;
    X[0] = NEG;
    Y[0] = GAP_OPEN + (i - 1) * GAP_EXTEND;
    ptr[i * (m + 1)] = 2; // came from Y
    const refChar = reference[i - 1];
    for (let j = 1; j <= m; j++) {
      const s = score(refChar, query[j - 1]);
      const best3 = (a: number, b: number, c: number) =>
        a >= b ? (a >= c ? 0 : 2) : b >= c ? 1 : 2;

      const mFrom = best3(Mp[j - 1], Xp[j - 1], Yp[j - 1]);
      M[j] = Math.max(Mp[j - 1], Xp[j - 1], Yp[j - 1]) + s;

      const xOpen = M[j - 1] + GAP_OPEN;
      const xExt = X[j - 1] + GAP_EXTEND;
      X[j] = Math.max(xOpen, xExt);

      const yOpen = Mp[j] + GAP_OPEN;
      const yExt = Yp[j] + GAP_EXTEND;
      Y[j] = Math.max(yOpen, yExt);

      // Pack: bits 0-1 = state that produced M, bit 2 = X extended,
      // bit 3 = Y extended.
      ptr[i * (m + 1) + j] =
        mFrom | (xExt > xOpen ? 4 : 0) | (yExt > yOpen ? 8 : 0);
    }
    Mp.set(M);
    Xp.set(X);
    Yp.set(Y);
  }

  // Traceback from the best end state.
  let i = n;
  let j = m;
  let state = Mp[m] >= Xp[m] ? (Mp[m] >= Yp[m] ? 0 : 2) : Xp[m] >= Yp[m] ? 1 : 2;

  const refOut: string[] = [];
  const qryOut: string[] = [];
  while (i > 0 || j > 0) {
    if (i === 0) {
      refOut.push("-");
      qryOut.push(query[--j]);
      continue;
    }
    if (j === 0) {
      refOut.push(reference[--i]);
      qryOut.push("-");
      continue;
    }
    const code = ptr[i * (m + 1) + j];
    if (state === 0) {
      refOut.push(reference[i - 1]);
      qryOut.push(query[j - 1]);
      state = code & 3;
      i--;
      j--;
    } else if (state === 1) {
      refOut.push("-");
      qryOut.push(query[j - 1]);
      state = (code & 4) !== 0 ? 1 : 0;
      j--;
    } else {
      refOut.push(reference[i - 1]);
      qryOut.push("-");
      state = (code & 8) !== 0 ? 2 : 0;
      i--;
    }
  }
  refOut.reverse();
  qryOut.reverse();

  // Walk the alignment and call differences against reference numbering.
  const mutations: Mutation[] = [];
  let site = 0;
  let identical = 0;
  let alignedCols = 0;
  let pendingInsert = "";

  for (let k = 0; k < refOut.length; k++) {
    const r = refOut[k];
    const q = qryOut[k];
    if (r === "-") {
      pendingInsert += q;
      continue;
    }
    site++;
    if (pendingInsert) {
      mutations.push({
        site,
        from: "",
        to: pendingInsert,
        kind: "insertion",
        inserted: pendingInsert,
      });
      pendingInsert = "";
    }
    if (q === "-") {
      mutations.push({ site, from: r, to: "-", kind: "deletion" });
      continue;
    }
    alignedCols++;
    if (q === r) {
      identical++;
    } else if (AA.includes(q)) {
      mutations.push({ site, from: r, to: q, kind: "substitution" });
    }
    // Ambiguous residues (X, B, Z) are counted as aligned but not called.
  }
  if (pendingInsert) {
    mutations.push({
      site: site + 1,
      from: "",
      to: pendingInsert,
      kind: "insertion",
      inserted: pendingInsert,
    });
  }

  return {
    mutations,
    identity: alignedCols ? identical / alignedCols : 0,
    aligned: alignedCols,
    uncovered: n - alignedCols - mutations.filter((x) => x.kind === "deletion").length,
  };
}
