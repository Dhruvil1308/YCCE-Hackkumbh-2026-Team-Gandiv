import type { Organ } from "./evidence.ts";

export const LIMIT = 10 * 1024 * 1024;
export const sample =
  ">illustration_one\nACGTACGTACGT\n>illustration_two\nTTGGCCAATTGGCCAA";

export function inspectFasta(input: string) {
  if (input.length > LIMIT || new TextEncoder().encode(input).length > LIMIT)
    throw Error("The file exceeds 10 MiB.");
  let records = 0,
    total = 0,
    shortest = Infinity,
    longest = 0,
    current = 0;
  function finish() {
    if (!current)
      throw Error("Record " + records + " is missing sequence text.");
    shortest = Math.min(shortest, current);
    longest = Math.max(longest, current);
    total += current;
  }
  const lines = input.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (line[0] === ">") {
      if (!line.slice(1).trim())
        throw Error("Missing header text on line " + (i + 1) + ".");
      if (records) finish();
      current = 0;
      records++;
    } else {
      if (!records)
        throw Error("Start with a FASTA header, for example >record_1.");
      if (!/^[a-zA-Z*.-]+$/.test(line))
        throw Error(
          "Unexpected character on line " +
            (i + 1) +
            ". Use letters, periods, hyphens or *.",
        );
      current += line.length;
    }
  }
  if (!records) throw Error("No FASTA records found.");
  finish();
  return { records, total, shortest, longest };
}
export type Check = ReturnType<typeof inspectFasta> & { example: boolean };

// Dimensionless graphic envelopes, intentionally independent of file and anatomy.
export const defaults = { peak: 7, delay: 4 };
export type Settings = typeof defaults;
export const days = 28;
export function curves(day: number, { peak, delay }: Settings) {
  const pulse = (t: number, p: number, k: number) =>
    Math.pow(t / p, k) * Math.exp(k * (1 - t / p));
  return [
    0.93 * pulse(day, peak, 3.7),
    0.78 * pulse(Math.max(0, day - delay), peak + 3, 2.5),
  ];
}
export type Snapshot = {
  created: string;
  organ: Organ;
  settings: Settings;
  day: number;
  check: Check | null;
};
