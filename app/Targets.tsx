"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Crosshair, Dna, Loader2, ShieldCheck, Sparkles, Target } from "lucide-react";

type Site = {
  rank: number;
  site: number;
  residue: string;
  region: string;
  score: number;
  constraint: number;
  escapability: number;
  bestEscape: string;
  accessibility: number;
  drift: number;
};
type Patch = { from: number; to: number; length: number; region: string; mean: number; sites: number[] };
type Report = {
  label: string;
  cutoff: string;
  length: number;
  ranked: number;
  topTenth: number;
  sites: Site[];
  patches: Patch[];
  regions: { name: string; from: number; to: number }[];
  regionCounts: { name: string; inTopTenth: number; sites: number }[];
  topTenthSites: number[];
  ranges: Record<"constraint" | "escapability" | "accessibility" | "drift", [number, number]>;
  method: { term: string; direction: string; meaning: string }[];
  validation: {
    note: string;
    chanceMedianRank: number;
    regions: { name: string; from: number; to: number; sitesRanked: number; medianRank: number; inTopTenPercent: number; pValueTopTenth: number }[];
  };
  elapsedMs: number;
};
type Overlap = {
  identity: number | null;
  substitutions: number;
  onTopTenth: { site: number; label: string; rank: number }[];
  onTopSites: number;
  note: string;
};
type Brief = { source: "openai" | "local"; model?: string; summary: string };

const BAND = ["#3b3f66", "#4a3f88", "#5a3fb0", "#7c3aed", "#6d4af0", "#4f6df0", "#3b82f6", "#22d3ee", "#2dd4bf", "#34d399", "#64748b"];
const pct = (v: number, d = 0) => (v * 100).toFixed(d) + "%";
const pText = (p: number) => (p < 0.001 ? "<0.001" : p.toFixed(3));

function Ruler({ r, hits }: { r: Report; hits: number[] }) {
  const W = 1100;
  const H = 150;
  const x = (site: number) => 8 + ((site - 1) / (r.length - 1)) * (W - 16);
  const tenth = new Set(r.topTenthSites);
  return (
    <svg className="tg-ruler" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Spike positions with the best tenth of target sites marked">
      {r.regions.map((g, i) => (
        <g key={g.name}>
          <rect x={x(g.from)} y={78} width={Math.max(2, x(g.to) - x(g.from))} height={18} fill={BAND[i % BAND.length]} opacity={0.85} />
        </g>
      ))}
      {r.topTenthSites.map((s) => (
        <line key={s} x1={x(s)} x2={x(s)} y1={46} y2={74} stroke="#a78bfa" strokeWidth={1.4} opacity={0.75} />
      ))}
      {r.patches.map((p) => (
        <rect key={p.from} x={x(p.from)} y={34} width={Math.max(4, x(p.to) - x(p.from))} height={12} rx={3} fill="#34d399" />
      ))}
      {hits.map((s) => (
        <g key={s}>
          <line x1={x(s)} x2={x(s)} y1={100} y2={124} stroke="#fb7185" strokeWidth={2.2} />
          <circle cx={x(s)} cy={127} r={3.6} fill="#fb7185" />
        </g>
      ))}
      {[1, 250, 500, 750, 1000, 1250].map((t) => (
        <text key={t} x={x(t)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
          {t}
        </text>
      ))}
      <text x={8} y={24} fontSize="11.5" fill="var(--muted)">
        <tspan fill="#a78bfa">▌</tspan> best tenth of sites · <tspan fill="#34d399">▬</tspan> contiguous patches
        {hits.length ? <tspan fill="#fb7185"> · ● mutated in your variant</tspan> : null}
      </text>
    </svg>
  );
}

function Bar({ v, lo, hi, good }: { v: number; lo: number; hi: number; good: "high" | "low" }) {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  const w = good === "high" ? t : 1 - t;
  return (
    <span className="tg-mini" title={v.toFixed(2)}>
      <i style={{ width: `${Math.max(4, w * 100)}%` }} />
    </span>
  );
}

export default function Targets() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [fasta, setFasta] = useState("");
  const [overlap, setOverlap] = useState<Overlap | null>(null);
  const [busy, setBusy] = useState(false);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [briefing, setBriefing] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/targets")
      .then(async (res) => {
        const d = await res.json();
        if (!res.ok) throw new Error(d.error ?? "Could not load the ranking.");
        return d as Report;
      })
      .then((d) => live && setReport(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the ranking."));
    return () => {
      live = false;
    };
  }, []);

  async function check(text: string) {
    setBusy(true);
    setError("");
    setOverlap(null);
    try {
      const res = await fetch("/api/targets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fasta: text }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "Could not check that file.");
      setOverlap(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check that file.");
    } finally {
      setBusy(false);
    }
  }

  async function example() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/analyse/example");
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "Could not build an example.");
      setFasta(d.fasta);
      await check(d.fasta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build an example.");
      setBusy(false);
    }
  }

  function readFile(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    f.text().then((t) => {
      setFasta(t);
      void check(t);
    });
  }

  async function explain() {
    setBriefing(true);
    try {
      const res = await fetch("/api/targets/brief", { method: "POST", headers: { "x-pathoshield-brief": "1" } });
      if (!res.ok) throw new Error();
      setBrief(await res.json());
    } catch {
      setBrief({ source: "local", summary: "The briefing is unavailable right now. The ranking above is unaffected." });
    } finally {
      setBriefing(false);
    }
  }

  if (error && !report)
    return (
      <div className="pr-wrap">
        <div className="pr-error" role="alert">
          <AlertTriangle size={15} /> {error}
        </div>
      </div>
    );
  if (!report)
    return (
      <div className="pr-wrap">
        <p className="pr-why">
          <Loader2 className="spin" size={15} /> Ranking {`1,184`} spike positions…
        </p>
      </div>
    );

  const hits = overlap?.onTopTenth.map((h) => h.site) ?? [];
  const lead = report.sites[0];

  return (
    <div className="pr-wrap">
      <header className="pr-head">
        <div>
          <h1>Conserved vulnerability identification</h1>
          <p>
            Find the spike positions where the virus has no good escape move, so a vaccine or therapy aimed there
            stays useful as variants change. The ranking is computed live from the cached models; no language model
            writes a number.
          </p>
        </div>
        <div className="pr-metrics">
          <div className="pr-metric">
            <small>Sites ranked</small>
            <strong>{report.ranked.toLocaleString()}</strong>
          </div>
          <div className="pr-metric">
            <small>Best tenth</small>
            <strong>{report.topTenth}</strong>
          </div>
          <div className="pr-metric">
            <small>Ranked in</small>
            <strong>{report.elapsedMs} ms</strong>
          </div>
        </div>
      </header>

      <section className="pr-card">
        <h2>
          <Crosshair size={16} /> Where the targets sit on spike
        </h2>
        <p>
          {report.label}, positions 1 to {report.length}. Drift is measured before {report.cutoff} only.
        </p>
        <Ruler r={report} hits={hits} />
        <div className="tg-bands">
          {report.regionCounts
            .filter((g) => g.inTopTenth > 0)
            .sort((a, b) => b.inTopTenth / b.sites - a.inTopTenth / a.sites)
            .slice(0, 5)
            .map((g) => (
              <span key={g.name} className="pr-chip neutral">
                {g.name}: {g.inTopTenth} of {g.sites} sites in the best tenth
              </span>
            ))}
        </div>
      </section>

      <div className="pr-split">
        <section className="pr-card">
          <h2>
            <Target size={16} /> Top target sites
          </h2>
          <p>
            Strongest first. Bars show where each ingredient falls between the worst and best of all {report.ranked.toLocaleString()} sites; longer is better for a durable target. Top site:{" "}
            <b>
              {lead.residue}
              {lead.site}
            </b>{" "}
            in the {lead.region}.
          </p>
          <div className="tg-scroll">
            <table className="pr-table tg-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Site</th>
                  <th>Region</th>
                  <th title="Tighter constraint is better">Constraint</th>
                  <th title="Lower best-escape score is better">Escape</th>
                  <th title="Higher exposure is better">Reach</th>
                  <th title="Lower drift is better">Steady</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>
                {report.sites.map((s) => (
                  <tr key={s.site} className={hits.includes(s.site) ? "tg-hit" : undefined}>
                    <td>{s.rank}</td>
                    <td>
                      <code>
                        {s.residue}
                        {s.site}
                      </code>
                    </td>
                    <td>{s.region}</td>
                    <td>
                      <Bar v={s.constraint} lo={report.ranges.constraint[0]} hi={report.ranges.constraint[1]} good="low" />
                    </td>
                    <td title={`Best escape: ${s.bestEscape}`}>
                      <Bar v={s.escapability} lo={report.ranges.escapability[0]} hi={report.ranges.escapability[1]} good="low" />
                    </td>
                    <td>
                      <Bar v={s.accessibility} lo={report.ranges.accessibility[0]} hi={report.ranges.accessibility[1]} good="high" />
                    </td>
                    <td>
                      <Bar v={s.drift} lo={report.ranges.drift[0]} hi={report.ranges.drift[1]} good="low" />
                    </td>
                    <td>{s.score.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="tg-stack">
          <section className="pr-card">
            <h2>Contiguous patches</h2>
            <p>An immunogen or drug pocket needs a stretch of surface, not one residue.</p>
            <div className="pr-targets">
              {report.patches.map((p) => (
                <div className="pr-target" key={p.from}>
                  <code>
                    {p.from}–{p.to}
                  </code>
                  <span className="pr-region">
                    {p.region} · {p.length} aa
                  </span>
                  <span className="pr-val">{p.mean.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="pr-card">
            <h2>How a site earns its rank</h2>
            <p>Four equal-weight terms, standardised. Nothing is fitted to data after the cutoff.</p>
            <ul className="tg-method">
              {report.method.map((m) => (
                <li key={m.term}>
                  <b>{m.term}</b> <small>{m.direction}</small>
                  <span>{m.meaning}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <section className="pr-card">
        <h2>
          <Dna size={16} /> Check a variant against the targets
        </h2>
        <p>
          Upload a SARS-CoV-2 spike FASTA. A target site the variant has already changed is not conserved in that
          lineage, so anything aimed there needs checking against it first. The check runs on this machine.
        </p>
        <div className="pr-drop">
          <textarea
            value={fasta}
            spellCheck={false}
            placeholder=">variant spike protein or nucleotide"
            onChange={(e) => setFasta(e.target.value)}
            aria-label="FASTA input"
            style={{ minHeight: 110 }}
          />
          <div className="pr-actions">
            <button className="btn primary" disabled={busy || !fasta.trim()} onClick={() => check(fasta)}>
              {busy ? <Loader2 className="spin" /> : <Crosshair />}
              {busy ? "Checking…" : "Check variant"}
            </button>
            <label className="btn pr-file">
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
            <button className="link" disabled={busy} onClick={example}>
              <Dna /> SARS-CoV-2 example
            </button>
          </div>
          {error && (
            <div className="pr-error" role="alert">
              <AlertTriangle size={15} /> {error}
            </div>
          )}
        </div>
        {overlap && (
          <div className="tg-overlap">
            <div className="pr-verdict">
              <span className={"pr-chip " + (overlap.onTopSites ? "threat" : "decoy")}>
                {overlap.onTopSites ? <AlertTriangle size={14} /> : <ShieldCheck size={14} />}
                {overlap.onTopSites} of {overlap.substitutions} substitutions on a best-tenth site
              </span>
              {overlap.identity !== null && <span className="pr-chip neutral">{pct(overlap.identity, 1)} identity</span>}
            </div>
            {overlap.onTopTenth.length > 0 && (
              <div className="pr-targets" style={{ marginTop: 10 }}>
                {overlap.onTopTenth.map((h) => (
                  <div className="pr-target" key={h.label}>
                    <code>{h.label}</code>
                    <span className="pr-region">target rank {h.rank} of {report.ranked}</span>
                    <span className="pr-val">changed</span>
                  </div>
                ))}
              </div>
            )}
            <p className="pr-note">{overlap.note}</p>
          </div>
        )}
      </section>

      <section className="pr-card">
        <h2>
          <ShieldCheck size={16} /> Does the ranking find known epitopes?
        </h2>
        <p>
          The ranking never sees these regions. Five regions were fixed before it was inspected and all are shown,
          including the ones where it does badly. A chance result would put the median rank near {report.validation.chanceMedianRank}.
        </p>
        <table className="pr-table">
          <thead>
            <tr>
              <th>Known region</th>
              <th>Median rank</th>
              <th>In best tenth</th>
              <th>vs chance (p)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {report.validation.regions.map((g) => (
              <tr key={g.name}>
                <td>
                  {g.name} <small style={{ color: "var(--muted)" }}>{g.from}–{g.to}</small>
                </td>
                <td>{g.medianRank}</td>
                <td>
                  {g.inTopTenPercent} / {g.sitesRanked}
                </td>
                <td>{pText(g.pValueTopTenth)}</td>
                <td className={g.pValueTopTenth < 0.05 ? "pos" : "neg"}>{g.pValueTopTenth < 0.05 ? "enriched" : "not enriched"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="pr-note">
          Two of five regions are enriched. The fusion peptide and the HR1 core are; the stem helix, the class 4
          epitope and the S2′ cleavage site are not. Accessibility is measured on the closed prefusion trimer, so
          sites exposed only during fusion read as buried.
        </p>
      </section>

      <section className="pr-card tg-brief">
        <h2>
          <Sparkles size={16} /> Plain-language briefing
        </h2>
        <p>
          An AI summary of the result above. It narrates only; it cannot change a rank, and it never sees an uploaded
          sequence.
        </p>
        <div className="pr-actions">
          <button className="btn primary" onClick={explain} disabled={briefing}>
            {briefing ? <Loader2 className="spin" /> : <Sparkles />}
            {briefing ? "Writing…" : brief ? "Write it again" : "Explain this result"}
          </button>
        </div>
        {brief && (
          <>
            <p className="tg-brief-text">{brief.summary}</p>
            <span className={"pr-chip " + (brief.source === "openai" ? "neutral" : "decoy")}>
              {brief.source === "openai"
                ? `AI narration · ${brief.model} · not part of the ranking`
                : "Local summary · built from the same facts, no AI call"}
            </span>
          </>
        )}
      </section>

      <p className="pr-note" style={{ border: 0, paddingTop: 0 }}>
        Research prototype for education. A high rank marks a candidate to test in the laboratory. It does not show
        that a vaccine or drug aimed there will work.
      </p>
    </div>
  );
}
