// Mapping surface-protein mutations onto organ-level entry efficiency.
//
// The chain is mechanistic, not decorative:
//
//   RBD mutations  ->  measured change in ACE2 binding (Starr et al. DMS)
//                  ->  fold change in receptor affinity
//   organ          ->  measured ACE2, TMPRSS2, CTSL and NRP1 abundance (HPA)
//                  ->  how much receptor and which protease route is available
//   together       ->  per-organ entry rate, which is what the ODE integrates
//
// Change the affinity and every organ's entry rate changes, by an amount that
// depends on that organ's own receptor abundance. That is the quantitative
// response the track's kinetics check asks for.

import type { Bundle, Scored } from "./escape.ts";

export type OrganEntry = {
  organ: string;
  /** Saturating receptor availability from ACE2 abundance, 0..1. */
  receptor: number;
  /** Share of entry via the TMPRSS2 surface route, 0..1. */
  surfaceRoute: number;
  /** Share via the cathepsin-L endosomal route, 0..1. */
  endosomalRoute: number;
  /** Neuropilin-1 co-factor boost, >= 1. */
  nrp1Boost: number;
  /** Fold change in ACE2 affinity contributed by the uploaded mutations. */
  affinityFold: number;
  /** Relative entry rate used as the ODE's beta for this compartment. */
  entry: number;
  /** Entry normalised across organs, so the five sum to 1. */
  share: number;
  /** True where HPA publishes no tissue for this compartment. */
  proxy: boolean;
  tissues: string[];
  expression: { [gene: string]: number };
};

// Half-saturation constants in nTPM. Receptor occupancy saturates: doubling
// ACE2 from 100 to 200 nTPM does not double infection, while doubling from
// 0.5 to 1 nearly does.
//
// The ACE2 constant is NOT hand-picked. It is set to the median ACE2
// abundance across the five compartments, so the bend sits in the middle of
// the observed range and no organ is privileged by a number we chose. Picking
// it by hand is the easiest way to manufacture whichever tropism answer one
// wants, which is exactly what this model must not do.
const K_PROTEASE = 20.0;
const K_NRP1 = 40.0;

function medianAce2(b: Bundle): number {
  const vals = b.receptors.compartments
    .map((o) => b.receptors.expression[o]?.ACE2 ?? 0)
    .sort((x, y) => x - y);
  if (!vals.length) return 1;
  const mid = vals.length >> 1;
  const m = vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
  return m > 0 ? m : 1;
}

/**
 * Total change in ACE2 binding from the uploaded mutations.
 *
 * Starr et al. report bind_avg as a change in log10 of the association
 * constant, so independent mutations add in log space and the fold change is
 * the power of ten. Mutations outside the DMS construct contribute nothing
 * here rather than being guessed at.
 */
export function affinityFoldChange(mutations: Scored[]): {
  fold: number;
  logSum: number;
  measured: number;
  unmeasured: number;
} {
  let logSum = 0;
  let measured = 0;
  let unmeasured = 0;
  for (const m of mutations) {
    const v = m.features.dms_bind;
    const has = m.features.has_dms;
    if (has > 0 && Number.isFinite(v) && v !== 0) {
      logSum += v;
      measured++;
    } else {
      unmeasured++;
    }
  }
  // Clamp to a hundredfold change either way. Beyond that the first-order
  // assumption that independent mutations add in log space stops holding,
  // and a single catastrophic substitution would otherwise drive the whole
  // ODE to zero on its own.
  const clamped = Math.max(-2, Math.min(2, logSum));
  return { fold: Math.pow(10, clamped), logSum, measured, unmeasured };
}

/** Per-organ entry rates for a given set of scored mutations. */
export function organEntry(b: Bundle, mutations: Scored[]): OrganEntry[] {
  const { fold } = affinityFoldChange(mutations);
  const expr = b.receptors.expression;
  const proxies = new Set(b.receptors.proxy_compartments ?? []);
  const kAce2 = medianAce2(b);

  const rows = b.receptors.compartments.map((organ) => {
    const e = expr[organ] ?? {};
    const ace2 = e.ACE2 ?? 0;
    const tmprss2 = e.TMPRSS2 ?? 0;
    const ctsl = e.CTSL ?? 0;
    const nrp1 = e.NRP1 ?? 0;

    // Receptor availability saturates, and affinity multiplies the effective
    // receptor concentration rather than being bolted on afterwards.
    const effective = ace2 * fold;
    const receptor = effective / (effective + kAce2);

    const surface = tmprss2 / (tmprss2 + K_PROTEASE);
    const endosomal = ctsl / (ctsl + K_PROTEASE);
    // Either route suffices, so combine as a probability of at least one.
    const route = 1 - (1 - surface) * (1 - endosomal);
    const nrp1Boost = 1 + 0.5 * (nrp1 / (nrp1 + K_NRP1));

    const entry = receptor * route * nrp1Boost;
    return {
      organ,
      receptor,
      surfaceRoute: surface,
      endosomalRoute: endosomal,
      nrp1Boost,
      affinityFold: fold,
      entry,
      share: 0,
      proxy: proxies.has(organ),
      tissues: b.receptors.tissue_mapping?.[organ] ?? [],
      expression: e,
    };
  });

  const total = rows.reduce((s, r) => s + r.entry, 0);
  for (const r of rows) r.share = total > 0 ? r.entry / total : 0;
  return rows;
}

/** The compartments a virion can move between, and how fast. */
export const TRANSPORT: { from: string; to: string; rate: number }[] = [
  // Inhaled virus seeds the upper airway, then descends.
  { from: "nasal", to: "lung", rate: 0.22 },
  // Swallowed secretions reach the gut; the reverse is negligible.
  { from: "nasal", to: "gut", rate: 0.06 },
  // Viraemia from the lung distributes systemically.
  { from: "lung", to: "liver", rate: 0.05 },
  { from: "lung", to: "gut", rate: 0.03 },
  // The blood-brain and blood-CSF barriers make CNS seeding rare and slow.
  { from: "lung", to: "cns", rate: 0.004 },
  { from: "liver", to: "cns", rate: 0.002 },
];
