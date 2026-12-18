// Worked examples, built at request time from the cached models.
//
// Pure functions of the parsed models, so the browser can build an example
// with no server. They never read a judge's input and cannot stand in for one:
// the SARS-CoV-2 example is chosen by feature (exposed sites under measured
// antibody pressure versus buried silent sites), and the influenza one is a
// retrospective replay of the development holdout, labelled as such.

import { AA } from "./aminoacids.ts";
import type { Bundle } from "./escape.ts";
import { medianRsa, scoreSubstitution } from "./escape.ts";
import type { FluBundle } from "./flu.ts";
import type { ReplayTables } from "./parse.ts";

// A fixed stream so an example is identical on every machine and in the
// recorded demo, without reaching for Math.random.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export type Example = {
  fasta: string;
  key: { [k: string]: unknown };
};

const wrap = (seq: string[]) => (seq.join("").match(/.{1,60}/g) ?? []).join("\n");

export function sarsExample(bundle: Bundle): Example {
  const ref = bundle.reference.sequence;
  const medRsa = medianRsa(bundle);
  const next = rng(1308);

  type Cand = { site: number; from: string; to: string; score: number };
  const escapePool: Cand[] = [];
  const decoyPool: Cand[] = [];

  for (let site = 14; site <= 1197; site++) {
    const wt = ref[site - 1];
    if (!AA.includes(wt)) continue;
    const rsa = bundle.sites.rsa[site - 1];
    const esc = bundle.sites.ab_escape[site - 1];
    const exposed = rsa !== null && rsa !== undefined && rsa > 0.35;
    const buried = rsa !== null && rsa !== undefined && rsa < 0.08;
    const pressured = esc !== null && esc !== undefined && esc > 0.8;

    for (const to of AA) {
      if (to === wt) continue;
      // Only consider substitutions the protein can plausibly tolerate, so a
      // decoy is genuinely silent rather than simply lethal.
      const s = scoreSubstitution(bundle, site, wt, to, medRsa);
      if (s.features.esm_llr < -6) continue;
      // An escape mutation that abolishes ACE2 binding is a dead virus, not a
      // threat, and real variants of concern keep their receptor. Requiring
      // viability here is what makes the example resemble an actual VOC rather
      // than a laboratory curiosity that cannot infect anything.
      if (!s.viable) continue;
      if (exposed && pressured) escapePool.push({ site, from: wt, to, score: s.score });
      else if (buried && !pressured) decoyPool.push({ site, from: wt, to, score: s.score });
    }
  }

  escapePool.sort((a, b) => b.score - a.score);
  decoyPool.sort((a, b) => a.score - b.score);

  const pick = (pool: Cand[], count: number, window: number) => {
    const out: Cand[] = [];
    const used = new Set<number>();
    const span = Math.min(window, pool.length);
    let guard = 0;
    while (out.length < count && guard++ < 500 && span > 0) {
      const c = pool[Math.floor(next() * span)];
      if (!c || used.has(c.site)) continue;
      used.add(c.site);
      out.push(c);
    }
    return out;
  };

  const escapes = pick(escapePool, 4, 300);
  const decoys = pick(decoyPool, 4, 400);

  // Compensation. Antibody escape usually costs receptor affinity, and a
  // variant that only sheds affinity dies out rather than spreading. Real
  // variants of concern pair escape with affinity-restoring substitutions,
  // which is why Omicron carries N501Y and Q498R alongside its escape set. So
  // once the escape set is chosen, add the measured affinity-enhancing
  // substitutions needed to bring the variant back to roughly neutral.
  const escapeCost = escapes.reduce((sum, c) => {
    const v = bundle.dms.bind[`${c.site}:${c.to}`];
    return sum + (typeof v === "number" ? v : 0);
  }, 0);

  const compensators: Cand[] = [];
  if (escapeCost < -0.5) {
    const used = new Set(escapes.map((c) => c.site));
    const boosters: Cand[] = [];
    for (const [key, value] of Object.entries(bundle.dms.bind)) {
      if (value <= 0.1) continue;
      const [siteStr, to] = key.split(":");
      const site = Number(siteStr);
      if (used.has(site) || !AA.includes(to)) continue;
      const wt = ref[site - 1];
      if (!AA.includes(wt) || wt === to) continue;
      boosters.push({ site, from: wt, to, score: value });
    }
    boosters.sort((a, b) => b.score - a.score);
    let recovered = 0;
    for (const b of boosters) {
      if (recovered >= -escapeCost || compensators.length >= 6) break;
      if (used.has(b.site)) continue;
      used.add(b.site);
      compensators.push(b);
      recovered += b.score;
    }
  }

  const chosen = [...escapes, ...compensators, ...decoys].sort((a, b) => a.site - b.site);
  const seq = ref.split("");
  for (const c of chosen) seq[c.site - 1] = c.to;

  // The header deliberately does not say which is which. Separating them is the
  // job the system is being asked to do.
  const label = (c: Cand) => `${c.from}${c.site}${c.to}`;
  return {
    fasta: `>blind_mutant_example ${chosen.length} substitutions, composition withheld\n${wrap(seq)}\n`,
    key: {
      intendedEscape: escapes.map(label),
      intendedCompensators: compensators.map(label),
      intendedDecoys: decoys.map(label),
      note:
        "Escape candidates were drawn from exposed sites with measured antibody pressure; " +
        "decoys from buried sites with none. Both were selected by feature, not by known outcome.",
    },
  };
}

/**
 * Influenza: a retrospective replay, not a blind test. Substitutions rare before
 * the cutoff that did spread afterwards are mixed with rare-but-seen ones that
 * did not, and the model, fitted before the cutoff, tries to tell them apart.
 */
export function fluReplay(flu: FluBundle, replay: ReplayTables): Example {
  const ref = flu.reference.sequence;
  const next = rng(1308);
  const shuffled = <T>(xs: T[]) => {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  type Pick = { site: number; from: string; to: string };
  const parse = (key: string): Pick => {
    const [site, to] = key.split(":");
    return { site: Number(site), from: ref[Number(site) - 1], to };
  };

  const keys = Object.keys({ ...replay.pre, ...replay.post }).sort();
  const emerged = keys.filter(
    (k) => (replay.pre[k] ?? 0) < flu.rare_threshold && (replay.post[k] ?? 0) >= flu.common_threshold,
  );
  // Decoys are the hard kind: seen before the cutoff, yet never took off.
  const decoys = shuffled(
    keys.filter(
      (k) =>
        (replay.pre[k] ?? 0) > 0 &&
        (replay.pre[k] ?? 0) < flu.rare_threshold &&
        (replay.post[k] ?? 0) < 0.001,
    ),
  );

  const used = new Set<number>();
  const take = (list: string[], count: number) => {
    const out: Pick[] = [];
    for (const k of list) {
      const m = parse(k);
      if (used.has(m.site) || !AA.includes(m.to) || m.from === m.to) continue;
      used.add(m.site);
      out.push(m);
      if (out.length >= count) break;
    }
    return out;
  };
  const real = take(emerged, 12);
  const control = take(decoys, real.length);
  const chosen = [...real, ...control].sort((a, b) => a.site - b.site);

  const seq = ref.split("");
  for (const c of chosen) seq[c.site - 1] = c.to;
  const label = (c: Pick) => `${c.from}${c.site}${c.to}`;

  return {
    fasta: `>influenza_replay ${chosen.length} substitutions, composition withheld\n${wrap(seq)}\n`,
    key: {
      replay: true,
      emergedAfterCutoff: real.map(label),
      seenButDidNotSpread: control.map(label),
      note:
        `Retrospective replay. The first group were each below ${flu.rare_threshold * 100}% of training strains ` +
        `before ${flu.boundary} and reached ${flu.common_threshold * 100}% or more afterwards; the second group ` +
        "were seen before the cutoff and stayed rare. The outcomes come from the development holdout, so this " +
        "demonstrates the time-machine test and is not a blind result. The model was fitted before the cutoff.",
    },
  };
}
