// Decide which pathogen an uploaded FASTA is, before anything is scored.
//
// Without this the spike scorer accepts any protein. Feed it an influenza
// hemagglutinin, or a random sequence, and it aligns it badly, calls hundreds
// of "mutations" and ranks them, with no warning. A scorer that cannot say "this
// is not what I was built for" is worse than one that scores fewer inputs.
//
// Routing uses shared 5-mer containment, which needs no alignment, is nearly
// free, and separates the cases cleanly: a mutant of a reference keeps almost
// all of its 5-mers, a different protein shares almost none by chance.

import { AA_SET } from "./aminoacids.ts";
import { classify, parseFasta, translateFrame, trimToOrf, MAX_BYTES } from "./fasta.ts";

export type PathogenId = "sars2" | "influenza";

export type Reference = { id: PathogenId; label: string; sequence: string };

export type RoutedRecord = {
  id: string;
  description: string;
  kind: string;
  /** Reading frame used for nucleotide input, else null. */
  frame: number | null;
  /** Protein sequence handed to the scorer. */
  sequence: string;
  ambiguous: number;
  pathogen: PathogenId | null;
  /** Fraction of the record's 5-mers found in the winning reference. */
  match: number;
  /** Containment against every reference, for transparency. */
  scores: { [id: string]: number };
};

export const K = 5;
/**
 * A mutant keeps nearly all its 5-mers. 0.15 admits quite divergent relatives
 * (SARS-CoV-1 spike keeps about a quarter) and rejects unrelated proteins,
 * which share well under 1% by chance.
 */
export const MIN_MATCH = 0.15;

const kmerCache = new Map<string, Set<string>>();

function referenceKmers(ref: Reference): Set<string> {
  const key = ref.id + ":" + ref.sequence.length;
  let set = kmerCache.get(key);
  if (!set) {
    set = new Set();
    for (let i = 0; i + K <= ref.sequence.length; i++) set.add(ref.sequence.slice(i, i + K));
    kmerCache.set(key, set);
  }
  return set;
}

/** Fraction of the query's 5-mers present in the reference. Stops break k-mers. */
export function containment(query: string, ref: Reference): number {
  const set = referenceKmers(ref);
  let total = 0;
  let hit = 0;
  for (let i = 0; i + K <= query.length; i++) {
    const kmer = query.slice(i, i + K);
    if (kmer.includes("*") || kmer.includes("X")) continue;
    total++;
    if (set.has(kmer)) hit++;
  }
  return total ? hit / total : 0;
}

/** Parse FASTA text and route every record to a pathogen, or to none. */
export function routeRecords(text: string, refs: Reference[]): RoutedRecord[] {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > MAX_BYTES) {
    throw new Error(
      `Input is ${(bytes / 1048576).toFixed(1)} MiB; the limit is ${MAX_BYTES / 1048576} MiB.`,
    );
  }
  const parsed = parseFasta(text);
  if (!parsed.length) throw new Error("No FASTA records found. Start a record with '>'.");

  return parsed.map((rec) => {
    const raw = rec.raw.replace(/[-.]/g, "");
    const kind = classify(raw);
    if (kind === "empty") {
      throw new Error(`Record '${rec.id}' has a header but no sequence.`);
    }

    // Candidate proteins: the sequence itself, or all three frames of a
    // nucleotide record. Each is scored against every reference.
    const candidates: { protein: string; frame: number | null }[] =
      kind === "nucleotide"
        ? [0, 1, 2].map((f) => ({ protein: translateFrame(raw, f), frame: f }))
        : [{ protein: raw.toUpperCase().replace(/\*/g, ""), frame: null }];

    let best: { ref: Reference | null; protein: string; frame: number | null; score: number } = {
      ref: null,
      protein: candidates[0].protein,
      frame: candidates[0].frame,
      score: -1,
    };
    const scores: { [id: string]: number } = {};
    for (const c of candidates) {
      for (const ref of refs) {
        const s = containment(c.protein, ref);
        scores[ref.id] = Math.max(scores[ref.id] ?? 0, s);
        if (s > best.score) best = { ref, protein: c.protein, frame: c.frame, score: s };
      }
    }

    const matched = best.score >= MIN_MATCH ? best.ref : null;
    const sequence =
      kind === "nucleotide" && matched
        ? trimToOrf(best.protein, matched.sequence)
        : best.protein.replace(/\*/g, "");
    let ambiguous = 0;
    for (const ch of sequence) if (!AA_SET.has(ch)) ambiguous++;

    return {
      id: rec.id,
      description: rec.description,
      kind,
      frame: kind === "nucleotide" ? best.frame : null,
      sequence,
      ambiguous,
      pathogen: matched ? matched.id : null,
      match: Math.max(0, best.score),
      scores,
    };
  });
}

export type Routing = {
  pathogen: PathogenId;
  records: RoutedRecord[];
  /** Records that matched nothing, reported rather than silently dropped. */
  unmatched: RoutedRecord[];
};

/**
 * Pick the one pathogen a file is about.
 *
 * One upload is scored against one reference, so a file mixing both is
 * refused with an explanation rather than half-processed.
 */
export function chooseRouting(records: RoutedRecord[]): Routing {
  const matched = records.filter((r) => r.pathogen);
  const unmatched = records.filter((r) => !r.pathogen);
  if (!matched.length) {
    const best = records
      .map((r) => Object.entries(r.scores).sort((a, b) => b[1] - a[1])[0])
      .filter(Boolean)[0];
    const near = best ? ` The closest reference shares ${(best[1] * 100).toFixed(1)}% of its 5-mers.` : "";
    throw new Error(
      "These sequences do not match a supported pathogen. This build handles SARS-CoV-2 " +
        "spike and influenza A (H3N2) hemagglutinin." +
        near,
    );
  }
  const ids = new Set(matched.map((r) => r.pathogen as PathogenId));
  if (ids.size > 1) {
    throw new Error(
      "This file mixes SARS-CoV-2 spike and influenza records. Upload one pathogen at a time.",
    );
  }
  return { pathogen: [...ids][0], records: matched, unmatched };
}

/**
 * Plain-language cautions about an input the scorers will still process.
 *
 * Routing decides whether a sequence belongs to a supported pathogen at all.
 * It does not say how close a relative it is, and both scorers assume a close
 * one: a variant of concern differs from its reference in a few percent of
 * positions, and the models were fitted on such differences. A sequence far
 * from that is scored anyway, so the person is told.
 */
export function inputWarnings(
  record: { id: string; ambiguous: number },
  identity: number,
  indels: number,
  reference: { label: string; length: number },
): string[] {
  const out: string[] = [];
  if (identity < MIN_IDENTITY) {
    out.push(
      `${record.id}: only ${(identity * 100).toFixed(1)}% identical to the ${reference.label} reference. ` +
        "The models assume a close relative, so treat these calls as unreliable.",
    );
  }
  if (indels > MAX_INDEL_FRACTION * reference.length) {
    out.push(
      `${record.id}: covers only part of the protein, so ${indels} missing positions are listed as deletions. ` +
        "The substitutions that were found are still scored.",
    );
  }
  if (record.ambiguous > 0) {
    out.push(
      `${record.id}: ${record.ambiguous} ambiguous residue${record.ambiguous === 1 ? "" : "s"} ` +
        "(X, B, Z or J) are not scored, and a run of them may be reported as deletions.",
    );
  }
  return out;
}

/** A variant of concern differs from its reference in a few percent of positions. */
export const MIN_IDENTITY = 0.95;
/** More than a fifth of the reference missing means a fragment, not a full protein. */
export const MAX_INDEL_FRACTION = 0.2;
