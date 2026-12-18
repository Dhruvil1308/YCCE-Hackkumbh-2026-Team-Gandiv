// Within-host, multi-compartment viral kinetics under immune pressure.
//
// A target-cell-limited model per organ, coupled by virion transport, with one
// shared systemic antibody pool:
//
//   dT_i/dt = -beta_i * T_i * V_i
//   dI_i/dt =  beta_i * T_i * V_i - delta * I_i
//   dV_i/dt =  p * I_i - c * V_i - kNeut * A * V_i
//              + sum_j ( rate_ji * V_j )  -  sum_j ( rate_ij * V_i )
//   dA/dt   =  growth * (I_total / (I_total + h)) * (1 - A) - decayA * A
//
// beta_i is the per-organ entry rate from tropism.ts, so it carries both the
// organ's measured receptor abundance and the mutation-driven affinity change.
// kNeut is the neutralisation parameter. Moving either moves every curve, and
// by different amounts per organ, which is the behaviour the track requires.
//
// Integrated with classical RK4 at a fixed step. The system is smooth and
// non-stiff over the timescale we plot, and a fixed step keeps a run on the
// stage bit-for-bit reproducible.

import type { OrganEntry } from "./tropism.ts";
import { TRANSPORT } from "./tropism.ts";

export type Parameters = {
  /** Multiplier on every entry rate. The receptor-affinity knob. */
  affinityScale: number;
  /** Antibody neutralisation rate constant. The immune-pressure knob. */
  kNeut: number;
  /** Virion production per infected cell per day. */
  production: number;
  /** Infected-cell death rate per day. */
  clearInfected: number;
  /** Free-virion clearance per day. */
  clearVirus: number;
  /** Antibody response growth rate per day. */
  immuneGrowth: number;
  /** Antibody decay per day. */
  immuneDecay: number;
  /** Days simulated. */
  days: number;
  /** Integration step in days. */
  step: number;
  /** Compartment seeded at t=0, and how much. */
  seedOrgan: string;
  seedLoad: number;
};

export const DEFAULTS: Parameters = {
  affinityScale: 1,
  kNeut: 1.0,
  production: 24,
  clearInfected: 0.8,
  clearVirus: 6,
  immuneGrowth: 1.1,
  immuneDecay: 0.06,
  days: 28,
  step: 0.01,
  seedOrgan: "nasal",
  seedLoad: 1e-4,
};

export type Trajectory = {
  time: number[];
  /** organ -> viral load per day, log10 of (load + 1). */
  load: { [organ: string]: number[] };
  /** organ -> fraction of target cells still uninfected. */
  target: { [organ: string]: number[] };
  antibody: number[];
  peak: { [organ: string]: { day: number; value: number } };
  /** Basic reproduction number per compartment at t=0, before antibody. */
  r0: { [organ: string]: number };
  /** Area under the load curve per organ: cumulative burden. */
  burden: { [organ: string]: number };
  totalBurden: number;
};

// Chosen so R0 spans roughly 2 to 8 across the five compartments. Near
// threshold the model stays responsive to entry rate; far above it every
// compartment exhausts its target cells regardless and the curves stop
// carrying information about the mutation.
const BETA_SCALE = 1.35;

type State = { T: Float64Array; I: Float64Array; V: Float64Array; A: number };

function derivative(
  s: State,
  beta: Float64Array,
  inflow: { i: number; j: number; rate: number }[],
  outflow: Float64Array,
  p: Parameters,
): State {
  const n = beta.length;
  const dT = new Float64Array(n);
  const dI = new Float64Array(n);
  const dV = new Float64Array(n);

  let infectedTotal = 0;
  for (let i = 0; i < n; i++) {
    const infection = beta[i] * s.T[i] * s.V[i];
    dT[i] = -infection;
    dI[i] = infection - p.clearInfected * s.I[i];
    dV[i] =
      p.production * s.I[i] -
      p.clearVirus * s.V[i] -
      p.kNeut * s.A * s.V[i] -
      outflow[i] * s.V[i];
    infectedTotal += s.I[i];
  }
  for (const t of inflow) dV[t.i] += t.rate * s.V[t.j];

  const drive = infectedTotal / (infectedTotal + 0.02);
  const dA = p.immuneGrowth * drive * (1 - s.A) - p.immuneDecay * s.A;

  return { T: dT, I: dI, V: dV, A: dA };
}

function step(s: State, d: State, h: number): State {
  const n = s.T.length;
  const T = new Float64Array(n);
  const I = new Float64Array(n);
  const V = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    T[i] = s.T[i] + h * d.T[i];
    I[i] = s.I[i] + h * d.I[i];
    V[i] = s.V[i] + h * d.V[i];
  }
  return { T, I, V, A: s.A + h * d.A };
}

function combine(
  s: State,
  k1: State,
  k2: State,
  k3: State,
  k4: State,
  h: number,
): State {
  const n = s.T.length;
  const T = new Float64Array(n);
  const I = new Float64Array(n);
  const V = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    T[i] = Math.max(0, s.T[i] + (h / 6) * (k1.T[i] + 2 * k2.T[i] + 2 * k3.T[i] + k4.T[i]));
    I[i] = Math.max(0, s.I[i] + (h / 6) * (k1.I[i] + 2 * k2.I[i] + 2 * k3.I[i] + k4.I[i]));
    V[i] = Math.max(0, s.V[i] + (h / 6) * (k1.V[i] + 2 * k2.V[i] + 2 * k3.V[i] + k4.V[i]));
  }
  const A = Math.min(
    1,
    Math.max(0, s.A + (h / 6) * (k1.A + 2 * k2.A + 2 * k3.A + k4.A)),
  );
  return { T, I, V, A };
}

/** Integrate the coupled system and return per-day curves. */
export function simulate(
  organs: OrganEntry[],
  params: Partial<Parameters> = {},
): Trajectory {
  const p = { ...DEFAULTS, ...params };
  const n = organs.length;
  const index = new Map(organs.map((o, i) => [o.organ, i]));

  // Entry rates scaled into a per-day infection rate constant.
  //
  // BETA_SCALE is set so the basic reproduction number per compartment,
  // R0 = beta * production / (clearInfected * clearVirus), lands in a
  // biological 1 to 25 rather than the hundreds. Above about R0 = 50 every
  // compartment exhausts its target cells at once and the five curves become
  // indistinguishable, which would make the organ panel meaningless. It also
  // keeps beta * step well inside RK4's stability limit.
  const beta = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    beta[i] = BETA_SCALE * organs[i].entry * p.affinityScale;
  }

  const inflow: { i: number; j: number; rate: number }[] = [];
  const outflow = new Float64Array(n);
  for (const t of TRANSPORT) {
    const from = index.get(t.from);
    const to = index.get(t.to);
    if (from === undefined || to === undefined) continue;
    inflow.push({ i: to, j: from, rate: t.rate });
    outflow[from] += t.rate;
  }

  let s: State = {
    T: new Float64Array(n).fill(1),
    I: new Float64Array(n),
    V: new Float64Array(n),
    A: 0,
  };
  const seed = index.get(p.seedOrgan) ?? 0;
  s.V[seed] = p.seedLoad;

  const time: number[] = [];
  const load: { [o: string]: number[] } = {};
  const target: { [o: string]: number[] } = {};
  const antibody: number[] = [];
  const burden: { [o: string]: number } = {};
  for (const o of organs) {
    load[o.organ] = [];
    target[o.organ] = [];
    burden[o.organ] = 0;
  }

  const perDay = Math.max(1, Math.round(1 / p.step));
  const h = 1 / perDay;
  const totalSteps = p.days * perDay;

  const record = (t: number) => {
    time.push(t);
    for (let i = 0; i < n; i++) {
      load[organs[i].organ].push(Math.log10(1 + s.V[i] * 1e6));
      target[organs[i].organ].push(s.T[i]);
    }
    antibody.push(s.A);
  };
  record(0);

  // Peak is tracked at integration resolution, not at the once-a-day sample.
  // A change in receptor affinity can move a peak by a few hours, and reading
  // the peak off daily samples would round that real shift to zero.
  const peakValue = new Float64Array(n);
  const peakDay = new Float64Array(n);

  for (let k = 0; k < totalSteps; k++) {
    const k1 = derivative(s, beta, inflow, outflow, p);
    const k2 = derivative(step(s, k1, h / 2), beta, inflow, outflow, p);
    const k3 = derivative(step(s, k2, h / 2), beta, inflow, outflow, p);
    const k4 = derivative(step(s, k3, h), beta, inflow, outflow, p);
    s = combine(s, k1, k2, k3, k4, h);

    const t = (k + 1) * h;
    for (let i = 0; i < n; i++) {
      burden[organs[i].organ] += s.V[i] * h;
      if (s.V[i] > peakValue[i]) {
        peakValue[i] = s.V[i];
        peakDay[i] = t;
      }
    }
    if ((k + 1) % perDay === 0) record((k + 1) / perDay);
  }

  const r0: { [o: string]: number } = {};
  for (let i = 0; i < n; i++) {
    r0[organs[i].organ] =
      (beta[i] * p.production) /
      (p.clearInfected * (p.clearVirus + outflow[i]));
  }

  const peak: { [o: string]: { day: number; value: number } } = {};
  for (let i = 0; i < n; i++) {
    peak[organs[i].organ] = {
      day: peakDay[i],
      value: Math.log10(1 + peakValue[i] * 1e6),
    };
  }

  return {
    time,
    load,
    target,
    antibody,
    peak,
    r0,
    burden,
    totalBurden: Object.values(burden).reduce((a, b) => a + b, 0),
  };
}

/**
 * Sensitivity of the model to the two parameters the track names.
 *
 * Cumulative burden alone is the wrong thing to report. In a target-cell
 * limited model with R0 comfortably above 1, every compartment ends up
 * infecting nearly all of its target cells whatever the entry rate, so the
 * area under the curve barely moves while the curve itself changes shape
 * completely. Reporting only burden would understate a real response as
 * badly as a fake model would overstate one.
 *
 * So each probe reports three outcomes: peak height, the day the peak falls
 * on, and burden. Receptor affinity acts mainly on how fast and how high the
 * peak is; neutralisation acts on height and on total burden.
 */
export type Sensitivity = {
  parameter: string;
  from: number;
  to: number;
  perOrgan: {
    organ: string;
    percentChange: number;
    /** False when this organ has no genuine peak in both runs; see sensitivity(). */
    comparable: boolean;
    peakChange: number | null;
    peakDayShift: number | null;
  }[];
  totalPercentChange: number;
  /** Means over comparable organs only. Null when no organ is comparable. */
  meanPeakChange: number | null;
  meanPeakDayShift: number | null;
  peakComparableOrgans: number;
  /** Organs that sit below threshold (R0 <= 1) before the change and above it after. */
  newlySupercritical: string[];
};

export function sensitivity(
  organs: OrganEntry[],
  base: Partial<Parameters> = {},
): Sensitivity[] {
  const baseline = simulate(organs, base);
  const probes: { parameter: string; from: number; to: number; patch: Partial<Parameters> }[] = [
    {
      parameter: "affinityScale",
      from: base.affinityScale ?? DEFAULTS.affinityScale,
      to: (base.affinityScale ?? DEFAULTS.affinityScale) * 2,
      patch: { affinityScale: (base.affinityScale ?? DEFAULTS.affinityScale) * 2 },
    },
    {
      parameter: "kNeut",
      from: base.kNeut ?? DEFAULTS.kNeut,
      to: (base.kNeut ?? DEFAULTS.kNeut) * 2,
      patch: { kNeut: (base.kNeut ?? DEFAULTS.kNeut) * 2 },
    },
  ];

  return probes.map((probe) => {
    const moved = simulate(organs, { ...base, ...probe.patch });
    // A peak only means something where the infection really takes off and
    // really ends inside the window. Two cases are not peaks at all, and
    // averaging them in once produced a mean that moved the WRONG way:
    //
    //   R0 <= 1   the infection never grows, so the "peak" is the seed decaying
    //             at day 0, and doubling a rate that keeps it below 1 changes
    //             nothing about it.
    //   censored  the curve is still rising when the window closes, so the
    //             "peak" is the last day simulated, not a property of the virus.
    //
    // Doubling affinity on a variant with a subcritical liver (R0 0.98 to 1.95)
    // read as a peak 10 days LATER, because a day-0 "peak" was averaged with a
    // day-28 one. The change that matters there is that the liver went from no
    // outbreak to an outbreak, and that is reported separately below.
    const horizon = baseline.time[baseline.time.length - 1];
    const edge = horizon - 0.5;
    const perOrgan = organs.map((o) => {
      const b = baseline.burden[o.organ];
      const m = moved.burden[o.organ];
      const pb = baseline.peak[o.organ];
      const pm = moved.peak[o.organ];
      const comparable =
        baseline.r0[o.organ] > 1 &&
        moved.r0[o.organ] > 1 &&
        pb.day < edge &&
        pm.day < edge;
      return {
        organ: o.organ,
        percentChange: b > 0 ? ((m - b) / b) * 100 : 0,
        comparable,
        peakChange: comparable && pb.value > 0 ? ((pm.value - pb.value) / pb.value) * 100 : null,
        peakDayShift: comparable ? pm.day - pb.day : null,
      };
    });
    const usable = perOrgan.filter((x) => x.comparable);
    const mean = (f: (x: (typeof perOrgan)[number]) => number | null) =>
      usable.length ? usable.reduce((s, x) => s + (f(x) as number), 0) / usable.length : null;
    return {
      parameter: probe.parameter,
      from: probe.from,
      to: probe.to,
      perOrgan,
      meanPeakChange: mean((x) => x.peakChange),
      meanPeakDayShift: mean((x) => x.peakDayShift),
      peakComparableOrgans: usable.length,
      newlySupercritical: organs
        .filter((o) => baseline.r0[o.organ] <= 1 && moved.r0[o.organ] > 1)
        .map((o) => o.organ),
      totalPercentChange:
        baseline.totalBurden > 0
          ? ((moved.totalBurden - baseline.totalBurden) / baseline.totalBurden) * 100
          : 0,
    };
  });
}
