"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CloudUpload,
  Crosshair,
  Dna,
  Loader2,
  ShieldCheck,
  Target,
} from "lucide-react";

type Mutation = {
  label: string;
  site: number;
  from: string;
  to: string;
  score: number;
  percentile: number;
  threat: boolean;
  viability: number;
  why: string[];
  region: string | null;
  features: Record<string, number>;
};

type Organ = {
  organ: string;
  receptor: number;
  entry: number;
  share: number;
  proxy: boolean;
  affinityFold: number;
  expression: Record<string, number>;
};

type Result = {
  meta: {
    reference: string;
    esmMode: string;
    cutoff: string;
    threshold: number;
    elapsedMs: number;
    headline: { auroc: number; random_auroc: number; site_recall_at_50: number };
  };
  records: {
    id: string;
    kind: string;
    length: number;
    identity: number;
    threats: number;
    decoys: number;
    mutations: Mutation[];
    indels: { site: number; kind: string; from: string; to: string }[];
  }[];
  affinity: { fold: number; logSum: number; measured: number; unmeasured: number };
  organs: Organ[];
  trajectory: {
    time: number[];
    load: Record<string, number[]>;
    antibody: number[];
    peak: Record<string, { day: number; value: number }>;
    r0: Record<string, number>;
  };
  sensitivity: {
    parameter: string;
    from: number;
    to: number;
    totalPercentChange: number;
    meanPeakDayShift: number;
    perOrgan: { organ: string; percentChange: number; peakChange: number }[];
  }[];
  conserved: {
    top: {
      site: number;
      residue: string;
      score: number;
      region: string;
      accessibility: number;
      bestEscape: string;
    }[];
    patches: { from: number; to: number; region: string; mean: number }[];
    ranked: number;
  };
};

const ORGAN_COLOURS: Record<string, string> = {
  nasal: "#7549ee",
  lung: "#0caa97",
  gut: "#e0912f",
  cns: "#d04545",
  liver: "#2f7ad0",
};

const SAMPLE = `>decoy_only_neutral_changes
# paste a real spike FASTA, or press "Load a worked example"`;

function pct(x: number): string {
  return (x * 100).toFixed(1) + "%";
}

export default function Predict() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [affinityScale, setAffinity] = useState(1);
  const [kNeut, setKNeut] = useState(1);
  const lastText = useRef("");

  const run = useCallback(
    async (fasta: string, params: { affinityScale: number; kNeut: number }) => {
      if (!fasta.trim()) return;
      setBusy(true);
      setError("");
      try {
        const res = await fetch("/api/analyse", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fasta, params }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Analysis failed.");
        setResult(data as Result);
        lastText.current = fasta;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Analysis failed.");
        setResult(null);
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  // Moving a parameter re-integrates the ODE against the same upload, which is
  // what makes the organ curves visibly respond on stage.
  useEffect(() => {
    if (!lastText.current) return;
    const id = setTimeout(
      () => run(lastText.current, { affinityScale, kNeut }),
      160,
    );
    return () => clearTimeout(id);
  }, [affinityScale, kNeut, run]);

  async function readFile(files: FileList | null) {
    if (!files?.length) return;
    const content = await files[0].text();
    setText(content);
    run(content, { affinityScale, kNeut });
  }

  async function loadExample() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/analyse/example");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not build an example.");
      setText(data.fasta);
      await run(data.fasta, { affinityScale, kNeut });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build an example.");
      setBusy(false);
    }
  }

  const record = result?.records[0];
  const allMutations = result?.records.flatMap((r) => r.mutations) ?? [];
  const threats = allMutations.filter((m) => m.threat);
  const decoys = allMutations.filter((m) => !m.threat);

  return (
    <div className="pr-wrap">
      <header className="pr-head">
        <div>
          <h1>Escape, tropism and in-body kinetics</h1>
          <p>
            Upload a mutant spike FASTA. Every number below is computed from
            that sequence when you press the button.
          </p>
        </div>
        {result && (
          <div className="pr-metrics">
            <div className="pr-metric">
              <small>Holdout AUROC</small>
              <strong>{result.meta.headline.auroc.toFixed(3)}</strong>
            </div>
            <div className="pr-metric">
              <small>Random</small>
              <strong>{result.meta.headline.random_auroc.toFixed(3)}</strong>
            </div>
            <div className="pr-metric">
              <small>Analysed in</small>
              <strong>{result.meta.elapsedMs} ms</strong>
            </div>
          </div>
        )}
      </header>

      <section className="pr-card">
        <h2>Blind mutant FASTA</h2>
        <p>
          Protein or nucleotide, one record or many. Nucleotide input is
          translated in the frame that matches the reference.
        </p>
        <div className="pr-drop">
          <textarea
            value={text}
            spellCheck={false}
            placeholder={SAMPLE}
            onChange={(e) => setText(e.target.value)}
            aria-label="FASTA input"
          />
          <div className="pr-actions">
            <button
              className="btn primary"
              disabled={busy || !text.trim()}
              onClick={() => run(text, { affinityScale, kNeut })}
            >
              {busy ? <Loader2 className="spin" /> : <Activity />}
              {busy ? "Analysing…" : "Analyse"}
            </button>
            <label className="btn pr-file">
              <CloudUpload />
              Choose file
              <input
                type="file"
                accept=".fa,.fasta,.fna,.faa,.fas,.txt"
                onChange={(e) => {
                  readFile(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            <button className="link" disabled={busy} onClick={loadExample}>
              <Dna />
              Load a worked example
            </button>
          </div>
          {error && (
            <div className="pr-error" role="alert">
              <AlertTriangle size={15} /> {error}
            </div>
          )}
        </div>
      </section>

      {result && record && (
        <>
          <div className="pr-split">
            <section className="pr-card">
              <h2>Threats separated from decoys</h2>
              <p>
                Threshold {result.meta.threshold.toFixed(2)}, calibrated on
                pre-cutoff data only. {record.kind} input, {" "}
                {pct(record.identity)} identity to reference.
              </p>
              <div className="pr-verdict">
                <span className="pr-chip threat">
                  <AlertTriangle size={14} /> {threats.length} escape
                  {threats.length === 1 ? "" : "s"}
                </span>
                <span className="pr-chip decoy">
                  <ShieldCheck size={14} /> {decoys.length} neutral deco
                  {decoys.length === 1 ? "y" : "ys"}
                </span>
                {record.indels.length > 0 && (
                  <span className="pr-chip neutral">
                    {record.indels.length} indel
                    {record.indels.length === 1 ? "" : "s"}
                  </span>
                )}
              </div>
              <div className="pr-muts">
                {allMutations.length === 0 && (
                  <p className="pr-why">
                    No substitutions against the reference.
                  </p>
                )}
                {allMutations.map((m) => (
                  <div
                    key={m.label}
                    className={"pr-mut" + (m.threat ? " is-threat" : "")}
                  >
                    <div>
                      <code>{m.label}</code>
                      <div className="pr-bar">
                        <i style={{ width: `${Math.max(2, m.percentile)}%` }} />
                      </div>
                    </div>
                    <div className="pr-why">
                      {m.why.length ? m.why.join(" · ") : "no strong signal"}
                      {m.region ? ` · ${m.region}` : ""}
                    </div>
                    <div className="pr-score">
                      <b>{m.score.toFixed(2)}</b>
                      <small>{m.percentile.toFixed(0)}th pct</small>
                    </div>
                  </div>
                ))}
              </div>
              <p className="pr-note">
                Percentile is against all 24,187 possible single substitutions
                in spike. A mutation is called a threat when its score clears a
                cut fitted to mutations that had already spread before{" "}
                {result.meta.cutoff} — never to anything after it.
              </p>
            </section>

            <section className="pr-card">
              <h2>
                <Crosshair size={16} /> Organ tropism
              </h2>
              <p>
                Entry rate per compartment, from measured receptor abundance
                and this variant&rsquo;s ACE2 affinity.
              </p>
              <div className="pr-organs">
                {result.organs.map((o) => (
                  <div className="pr-organ" key={o.organ}>
                    <span className="pr-name">
                      {o.organ}
                      {o.proxy && <span className="pr-proxy">proxy</span>}
                    </span>
                    <span className="pr-track">
                      <i
                        style={{
                          width: `${Math.max(2, o.share * 100)}%`,
                          background: ORGAN_COLOURS[o.organ],
                        }}
                      />
                    </span>
                    <span className="pr-val">{pct(o.share)}</span>
                  </div>
                ))}
              </div>
              <table className="pr-table" style={{ marginTop: 14 }}>
                <thead>
                  <tr>
                    <th>Organ</th>
                    <th>ACE2</th>
                    <th>TMPRSS2</th>
                    <th>R₀</th>
                    <th>Peak day</th>
                  </tr>
                </thead>
                <tbody>
                  {result.organs.map((o) => (
                    <tr key={o.organ}>
                      <td style={{ textTransform: "capitalize" }}>{o.organ}</td>
                      <td>{o.expression.ACE2?.toFixed(1)}</td>
                      <td>{o.expression.TMPRSS2?.toFixed(1)}</td>
                      <td>{result.trajectory.r0[o.organ]?.toFixed(2)}</td>
                      <td>{result.trajectory.peak[o.organ]?.day.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="pr-note">
                ACE2 and TMPRSS2 in nTPM, Human Protein Atlas consensus tissue
                RNA. HPA publishes no nasal, nasopharynx or bronchus tissue, so
                the nasal row is an upper-aerodigestive proxy and is marked as
                one. Bulk tissue also under-represents lung, where ACE2 sits in
                a minority alveolar population.
              </p>
            </section>
          </div>

          <section className="pr-card">
            <h2>
              <Activity size={16} /> Within-host kinetics
            </h2>
            <p>
              Coupled multi-compartment ODE under antibody pressure. Move either
              control and every curve re-integrates.
            </p>
            <div className="pr-split">
              <div>
                <Curves trajectory={result.trajectory} organs={result.organs} />
                <div className="pr-legend">
                  {result.organs.map((o) => (
                    <span key={o.organ}>
                      <i style={{ background: ORGAN_COLOURS[o.organ] }} />
                      {o.organ}
                    </span>
                  ))}
                  <span>
                    <i style={{ background: "var(--muted)" }} />
                    antibody
                  </span>
                </div>
              </div>
              <div>
                <div className="pr-knobs">
                  <div className="pr-knob">
                    <label htmlFor="aff">
                      Receptor affinity <b>×{affinityScale.toFixed(2)}</b>
                    </label>
                    <input
                      id="aff"
                      type="range"
                      min={0.25}
                      max={4}
                      step={0.05}
                      value={affinityScale}
                      onChange={(e) => setAffinity(Number(e.target.value))}
                    />
                    <small>
                      Scales every compartment&rsquo;s entry rate. This
                      variant&rsquo;s measured ACE2 change is ×
                      {result.affinity.fold.toFixed(2)} from{" "}
                      {result.affinity.measured} measured substitution
                      {result.affinity.measured === 1 ? "" : "s"}.
                    </small>
                  </div>
                  <div className="pr-knob">
                    <label htmlFor="neut">
                      Neutralisation <b>×{kNeut.toFixed(2)}</b>
                    </label>
                    <input
                      id="neut"
                      type="range"
                      min={0}
                      max={6}
                      step={0.1}
                      value={kNeut}
                      onChange={(e) => setKNeut(Number(e.target.value))}
                    />
                    <small>
                      Antibody neutralisation rate constant in the virion
                      equation.
                    </small>
                  </div>
                </div>
                <table className="pr-table">
                  <thead>
                    <tr>
                      <th>Doubling</th>
                      <th>Burden</th>
                      <th>Peak shift</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.sensitivity.map((s) => (
                      <tr key={s.parameter}>
                        <td>
                          {s.parameter === "kNeut"
                            ? "Neutralisation"
                            : "Affinity"}
                        </td>
                        <td
                          className={s.totalPercentChange >= 0 ? "pos" : "neg"}
                        >
                          {s.totalPercentChange >= 0 ? "+" : ""}
                          {s.totalPercentChange.toFixed(1)}%
                        </td>
                        <td>
                          {s.meanPeakDayShift >= 0 ? "+" : ""}
                          {s.meanPeakDayShift.toFixed(1)} d
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="pr-note">
                  Measured by re-integrating with the parameter doubled.
                  Compartments near the R₀ threshold respond most, which is why
                  the per-organ numbers differ.
                </p>
              </div>
            </div>
          </section>

          <section className="pr-card">
            <h2>
              <Target size={16} /> Conserved low-escape targets
            </h2>
            <p>
              Positions where the virus has no good move, ranked across{" "}
              {result.conserved.ranked} ectodomain sites.
            </p>
            <div className="pr-split">
              <div className="pr-targets">
                {result.conserved.top.slice(0, 10).map((s) => (
                  <div className="pr-target" key={s.site}>
                    <code>
                      {s.residue}
                      {s.site}
                    </code>
                    <span className="pr-region">{s.region}</span>
                    <span className="pr-val">{s.score.toFixed(2)}</span>
                  </div>
                ))}
              </div>
              <div>
                <h3 style={{ fontSize: "0.9rem", margin: "0 0 9px" }}>
                  Contiguous patches
                </h3>
                <div className="pr-targets">
                  {result.conserved.patches.map((p) => (
                    <div className="pr-target" key={`${p.from}-${p.to}`}>
                      <code>
                        {p.from}–{p.to}
                      </code>
                      <span className="pr-region">{p.region}</span>
                      <span className="pr-val">{p.mean.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
                <p className="pr-note">
                  An independent check: the ranking was never told where known
                  epitopes are, yet the fusion peptide (816–834) and HR1 core
                  (912–988) both land inside the top quarter. Accessibility is
                  measured on the closed prefusion trimer, so sites that are
                  exposed only during fusion read as buried.
                </p>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

/** Per-organ viral load over time, plus the shared antibody curve. */
function Curves({
  trajectory,
  organs,
}: {
  trajectory: Result["trajectory"];
  organs: Organ[];
}) {
  const W = 520;
  const H = 240;
  const padL = 34;
  const padB = 24;
  const days = trajectory.time[trajectory.time.length - 1] || 1;
  let max = 0;
  for (const o of organs) {
    for (const v of trajectory.load[o.organ] ?? []) max = Math.max(max, v);
  }
  max = Math.max(1, max);

  const x = (d: number) => padL + (d / days) * (W - padL - 8);
  const y = (v: number) => H - padB - (v / max) * (H - padB - 10);

  const path = (series: number[]) =>
    series
      .map((v, i) => `${i ? "L" : "M"}${x(trajectory.time[i]).toFixed(1)} ${y(v).toFixed(1)}`)
      .join(" ");

  return (
    <svg
      className="pr-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Viral load by organ over time"
    >
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line
            x1={padL}
            x2={W - 8}
            y1={y(max * f)}
            y2={y(max * f)}
            stroke="var(--line)"
            strokeDasharray="3 4"
          />
          <text
            x={padL - 6}
            y={y(max * f) + 3}
            textAnchor="end"
            fontSize="9"
            fill="var(--muted)"
          >
            {(max * f).toFixed(1)}
          </text>
        </g>
      ))}
      {[0, days / 2, days].map((d) => (
        <text
          key={d}
          x={x(d)}
          y={H - 8}
          textAnchor="middle"
          fontSize="9"
          fill="var(--muted)"
        >
          {d.toFixed(0)}d
        </text>
      ))}
      <text
        x={6}
        y={12}
        fontSize="9"
        fill="var(--muted)"
      >
        log₁₀ load
      </text>
      <path
        d={path(trajectory.antibody.map((a) => a * max))}
        fill="none"
        stroke="var(--muted)"
        strokeWidth="1.4"
        strokeDasharray="4 3"
      />
      {organs.map((o) => (
        <path
          key={o.organ}
          d={path(trajectory.load[o.organ] ?? [])}
          fill="none"
          stroke={ORGAN_COLOURS[o.organ]}
          strokeWidth="2.1"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
