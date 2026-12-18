// FASTA parsing and translation for live judge input.
//
// The stage input is a blind mutant FASTA that may arrive as protein or as
// nucleotide, in any frame, with ambiguity codes and wrapped lines. Nothing
// here recognises a particular record: every sequence is processed by the
// same rules.

import { AA_SET } from "./aminoacids.ts";

export const MAX_BYTES = 32 * 1024 * 1024;

export type Record = {
  id: string;
  description: string;
  sequence: string;
  /** "protein" | "nucleotide", decided by residue composition. */
  kind: string;
  /** Reading frame used when translating, 0-based; null for protein input. */
  frame: number | null;
  /** Residues that were not standard amino acids after translation. */
  ambiguous: number;
};

const CODONS: Record0 = {};
type Record0 = { [codon: string]: string };

// Standard genetic code.
const BASES = "TCAG";
const AA_ORDER =
  "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";
let k = 0;
for (const b1 of BASES) {
  for (const b2 of BASES) {
    for (const b3 of BASES) {
      CODONS[b1 + b2 + b3] = AA_ORDER[k++];
    }
  }
}

const NUCLEOTIDES = new Set("ACGTUNRYSWKMBDHV".split(""));

/** Split FASTA text into records, preserving header text. */
export function parseFasta(text: string): { id: string; description: string; raw: string }[] {
  const clean = text.replace(/^\uFEFF/, "");
  const out: { id: string; description: string; raw: string }[] = [];
  let header: string | null = null;
  let chunks: string[] = [];

  const flush = () => {
    if (header === null) return;
    const space = header.search(/\s/);
    const id = space === -1 ? header : header.slice(0, space);
    const description = space === -1 ? "" : header.slice(space + 1).trim();
    out.push({ id: id || `record_${out.length + 1}`, description, raw: chunks.join("") });
    chunks = [];
  };

  for (const line of clean.split(/\r\n?|\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith(">")) {
      flush();
      header = trimmed.slice(1).trim();
    } else if (trimmed.startsWith(";")) {
      continue; // legacy FASTA comment
    } else {
      if (header === null) header = `record_${out.length + 1}`;
      chunks.push(trimmed.replace(/[\s\d]/g, ""));
    }
  }
  flush();
  return out;
}

/** Decide whether a raw sequence is nucleotide or protein. */
export function classify(raw: string): string {
  const letters = raw.toUpperCase().replace(/[^A-Z]/g, "");
  if (!letters) return "empty";
  let nuc = 0;
  for (const ch of letters) if (NUCLEOTIDES.has(ch)) nuc++;
  // Protein sequences do contain A, C, G, T and N as amino acids, but a real
  // nucleotide sequence is almost entirely drawn from the nucleotide set.
  return nuc / letters.length >= 0.9 ? "nucleotide" : "protein";
}

/** Translate one reading frame. Ambiguous codons become X. */
export function translateFrame(dna: string, frame: number): string {
  const s = dna.toUpperCase().replace(/U/g, "T");
  const out: string[] = [];
  for (let i = frame; i + 2 < s.length; i += 3) {
    out.push(CODONS[s.slice(i, i + 3)] ?? "X");
  }
  return out.join("");
}

/**
 * Translate a nucleotide sequence, choosing the frame that best matches the
 * reference protein. Matching is done on a sample of anchor k-mers, so it
 * works for a heavily mutated variant and never needs to see the whole
 * reference.
 */
export function translateBestFrame(
  dna: string,
  reference: string,
): { protein: string; frame: number } {
  let best = { protein: "", frame: 0, score: -1 };
  const anchors: string[] = [];
  for (let i = 0; i + 9 <= reference.length; i += 59) {
    anchors.push(reference.slice(i, i + 9));
  }
  for (let frame = 0; frame < 3; frame++) {
    const protein = translateFrame(dna, frame);
    let score = 0;
    for (const a of anchors) if (protein.includes(a)) score += 1;
    // Prefer frames with a long uninterrupted open stretch.
    const longest = protein.split("*").reduce((m, p) => Math.max(m, p.length), 0);
    const combined = score * 1000 + longest;
    if (combined > best.score) best = { protein, frame, score: combined };
  }
  return { protein: best.protein, frame: best.frame };
}

/** Strip a leading/trailing stop codon and surrounding untranslated tails. */
export function trimToOrf(protein: string, reference: string): string {
  // Keep the longest stop-free stretch, which for a spike CDS is the product.
  const parts = protein.split("*");
  let longest = parts[0] ?? "";
  for (const p of parts) if (p.length > longest.length) longest = p;
  // If the record was already a clean protein, the split is a no-op.
  return longest.length >= reference.length * 0.5 ? longest : protein.replace(/\*/g, "");
}

/** Full pipeline: text in, normalised amino-acid records out. */
export function readRecords(text: string, reference: string): Record[] {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > MAX_BYTES) {
    throw new Error(
      `Input is ${(bytes / 1048576).toFixed(1)} MiB; the limit is ${MAX_BYTES / 1048576} MiB.`,
    );
  }
  const parsed = parseFasta(text);
  if (!parsed.length) throw new Error("No FASTA records found. Start a record with '>'.");

  return parsed.map((rec) => {
    const raw = rec.raw.replace(/[-.*]/g, (m) => (m === "*" ? "*" : ""));
    const kind = classify(raw);
    if (kind === "empty") {
      throw new Error(`Record '${rec.id}' has a header but no sequence.`);
    }
    let sequence: string;
    let frame: number | null = null;
    if (kind === "nucleotide") {
      const t = translateBestFrame(raw, reference);
      sequence = trimToOrf(t.protein, reference);
      frame = t.frame;
    } else {
      sequence = raw.toUpperCase().replace(/\*/g, "");
    }
    let ambiguous = 0;
    for (const ch of sequence) if (!AA_SET.has(ch)) ambiguous++;
    return {
      id: rec.id,
      description: rec.description,
      sequence,
      kind,
      frame,
      ambiguous,
    };
  });
}
