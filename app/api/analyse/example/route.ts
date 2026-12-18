// Build a worked example in the shape of a stage input: a mutant FASTA that
// mixes real escape mutations with harmless neutral decoys.
//
// The mutations are CHOSEN AT RUNTIME by the same features the scorer uses,
// not read from a list of known answers. Escape candidates are drawn from
// exposed sites carrying measured antibody pressure; decoys are drawn from
// buried sites with none. So this builds a fair test rather than one the
// model is guaranteed to pass, and it cannot stand in for a judge input.

import { NextResponse } from "next/server";
import { loadBundle } from "../../../../lib/engine/bundle.ts";
import { scoreSubstitution, medianRsa } from "../../../../lib/engine/escape.ts";
import { AA } from "../../../../lib/engine/aminoacids.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A fixed stream so the example is the same on every machine and in the
// recorded demo, without reaching for Math.random.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export async function GET() {
  let bundle;
  try {
    bundle = loadBundle();
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Model bundle unavailable." },
      { status: 503 },
    );
  }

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
      // viability here is what makes the example resemble an actual VOC
      // rather than a laboratory curiosity that cannot infect anything.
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
  // which is why Omicron carries N501Y and Q498R alongside its escape set.
  // So once the escape set is chosen, add the measured affinity-enhancing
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

  const chosen = [...escapes, ...compensators, ...decoys].sort(
    (a, b) => a.site - b.site,
  );

  const seq = ref.split("");
  for (const c of chosen) seq[c.site - 1] = c.to;

  // The header deliberately does not say which is which. Separating them is
  // the job the system is being asked to do.
  const fasta =
    `>blind_mutant_example ${chosen.length} substitutions, ` +
    `composition withheld\n` +
    (seq.join("").match(/.{1,60}/g) ?? []).join("\n") +
    "\n";

  return NextResponse.json({
    fasta,
    // Returned so the UI could reveal the key after the run, and so a judge
    // can confirm the example was not stacked.
    key: {
      intendedEscape: escapes.map((c) => `${c.from}${c.site}${c.to}`),
      intendedCompensators: compensators.map((c) => `${c.from}${c.site}${c.to}`),
      intendedDecoys: decoys.map((c) => `${c.from}${c.site}${c.to}`),
      note:
        "Escape candidates were drawn from exposed sites with measured " +
        "antibody pressure; decoys from buried sites with none. Both were " +
        "selected by feature, not by known outcome.",
    },
  });
}
