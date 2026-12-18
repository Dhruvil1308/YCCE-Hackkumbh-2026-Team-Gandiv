import { useState } from "react";
import {
  Check,
  Download,
  Dna,
  FileDown,
  FileJson,
  FileText,
  FolderOpen,
  Trash2,
  SlidersHorizontal,
  HardDrive,
  ShieldCheck,
  Eraser,
} from "lucide-react";
import { organs, topics, concepts } from "../lib/evidence";
import {
  curves,
  days,
  fileSummary,
  signalPercent,
  timingSummary,
  type Snapshot,
} from "../lib/workspace";
import { pdfReport, jsonReport } from "../lib/report";
import { keepLimit, type Report } from "../lib/storage";
import { Icon } from "./common";

export type { Report };

function Preview({
  data,
  expanded = false,
}: {
  data: Snapshot;
  expanded?: boolean;
}) {
  const { day, settings, check } = data;
  const selected = curves(day, settings);
  const values = Array.from({ length: days * 3 + 1 }, (_, index) =>
    curves(index / 3, settings),
  );
  const x = (d: number) => (d / days) * 168;
  const y = (v: number) => 54 - v * 52;
  return (
    <div className="report-preview">
      <svg aria-hidden viewBox="-4 -2 176 62">
        <path
          d={`M${x(day)} 0 V55`}
          stroke="var(--muted)"
          strokeDasharray="3 3"
        />
        {["var(--signal)", "var(--response)"].map((color, k) => (
          <g key={color}>
            <polyline
              fill="none"
              stroke={color}
              strokeWidth="2.3"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={values
                .map((v, index) => x(index / 3) + "," + y(v[k]))
                .join(" ")}
            />
            <circle
              cx={x(day)}
              cy={y(selected[k])}
              r="3.5"
              fill={color}
              stroke="var(--surface)"
              strokeWidth="1.5"
            />
          </g>
        ))}
      </svg>
      <div>
        <strong>
          Day {day} <span>· Illustrative</span>
        </strong>
        <div className="readings">
          <span>
            Infection <b>{signalPercent(selected[0])}</b>
          </span>
          <span>
            Response <b>{signalPercent(selected[1])}</b>
          </span>
        </div>
      </div>
      {expanded && (
        <small className="report-check">
          <SlidersHorizontal />
          {timingSummary(settings)}
        </small>
      )}
      <small className="report-check">
        <Dna />
        {!check
          ? "No FASTA check attached"
          : expanded
            ? fileSummary(check)
            : (check.example ? "Sample" : "FASTA") +
              " · " +
              check.records +
              (check.records === 1 ? " record checked" : " records checked")}
      </small>
    </div>
  );
}

export function Export({
  report,
  kept,
  onSave,
}: {
  report: Report;
  kept: boolean;
  onSave: (entry: Report) => void;
}) {
  const { data } = report;
  const [format, choose] = useState(report.format);
  const [busy, loading] = useState(false);
  const [error, fail] = useState(false);
  async function download() {
    loading(true);
    fail(false);
    try {
      if (format === "PDF") await pdfReport(data);
      else jsonReport(data);
      onSave({ data, format });
    } catch {
      loading(false);
      fail(true);
    }
  }
  return (
    <>
      <div className="organ-intro">
        <Icon organ={data.organ} />
        <div>
          <h3>
            {organs[data.organ].name} · {topics[data.topic].name}
          </h3>
          <p>
            {data.three ? "3D anatomy" : "Atlas"} · Public history
            {data.concept !== null ? " · " + concepts[data.concept].name : ""}
          </p>
        </div>
      </div>
      <Preview data={data} expanded />
      <div className="formats" role="group" aria-label="File format">
        {(["PDF", "JSON"] as const).map((type) => (
          <button
            key={type}
            aria-pressed={format === type}
            disabled={busy}
            onClick={() => choose(type)}
          >
            {type === "PDF" ? <FileDown /> : <FileJson />}
            <span>
              {type === "PDF" ? "PDF document" : "JSON data"}
              <small>
                {type === "PDF" ? "One-page summary" : "All chart values"}
              </small>
            </span>
            {format === type && <Check />}
          </button>
        ))}
      </div>
      <p>
        Downloads omit file names, headers and sequences.{" "}
        {kept
          ? "A copy stays in the Reports tab of this browser until you erase it."
          : "You can reopen reports in the Reports tab until you reload the page."}
      </p>
      {error && (
        <p role="alert">Download failed. Retry or choose another format.</p>
      )}
      <button className="btn primary wide" disabled={busy} onClick={download}>
        <Download />
        {busy ? "Preparing…" : "Download " + format}
      </button>
    </>
  );
}

// Saving to the browser is opt-in, and the panel says exactly what a stored
// copy holds. Withdrawing consent erases that copy in the same click.
function Storage({
  kept,
  count,
  allow,
  stop,
}: {
  kept: boolean;
  count: number;
  allow: () => void;
  stop: () => void;
}) {
  return (
    <section className={kept ? "storage kept" : "storage"}>
      <div className="row">
        <span className="storage-mark" aria-hidden>
          {kept ? <HardDrive /> : <ShieldCheck />}
        </span>
        <div>
          <strong>{kept ? "Kept on this device" : "This session only"}</strong>
          <small>
            {kept
              ? count +
                " of " +
                keepLimit +
                " reports saved in this browser. Nothing is uploaded."
              : "Reports disappear when you reload the page. Nothing is saved yet."}
          </small>
        </div>
        {kept ? (
          <button className="btn" onClick={stop}>
            <Eraser />
            Stop and erase
          </button>
        ) : (
          <button className="btn primary" onClick={allow}>
            <HardDrive />
            Keep on this device
          </button>
        )}
      </div>
      <details>
        <summary>What a saved report holds</summary>
        <dl>
          <dt>Saved</dt>
          <dd>
            The organ, the selected day, the two timing settings and the counts
            from your format check.
          </dd>
          <dt>Never saved</dt>
          <dd>
            File names, FASTA headers and sequence text. These never leave the
            upload dialog.
          </dd>
          <dt>Where</dt>
          <dd>
            This browser on this device only, under one key you can erase at any
            time.
          </dd>
        </dl>
      </details>
    </section>
  );
}

export function Reports({
  reports,
  kept,
  create,
  download,
  remove,
  clear,
  reopen,
  allow,
  stop,
}: {
  reports: Report[];
  kept: boolean;
  create: () => void;
  download: (entry: Report) => void;
  remove: (entry: Report) => void;
  clear: () => void;
  reopen: (data: Snapshot) => void;
  allow: () => void;
  stop: () => void;
}) {
  const storage = (
    <Storage kept={kept} count={reports.length} allow={allow} stop={stop} />
  );
  if (!reports.length)
    return (
      <>
        {storage}
        <section className="card empty reports-empty">
          <FileText />
          <h2>No reports yet</h2>
          <p>
            Save your workspace as a one-page PDF or download all chart values
            as JSON.
          </p>
          <button className="btn primary" onClick={create}>
            Create report
          </button>
        </section>
      </>
    );
  return (
    <>
      {storage}
      <div className="row report-head">
        <h2>
          {reports.length} {reports.length === 1 ? "report" : "reports"}
        </h2>
        <button className="link" onClick={clear}>
          <Trash2 />
          Remove all
        </button>
      </div>
      <section className="report-list" aria-label="Session reports">
        {reports.map((entry) => {
          const { data, format } = entry;
          return (
            <article className="card" key={data.created}>
              <div className="report-title group">
                <Icon organ={data.organ} />
                <div>
                  <h2>
                    {organs[data.organ].name} · {topics[data.topic].short}
                    <span>{format}</span>
                  </h2>
                  <time dateTime={data.created}>
                    {new Date(data.created).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </time>
                </div>
              </div>
              <Preview data={data} />
              <div className="row report-actions">
                <button className="link" onClick={() => reopen(data)}>
                  <FolderOpen />
                  Reopen
                </button>
                <button className="btn" onClick={() => download(entry)}>
                  <Download />
                  Download
                </button>
                <button
                  className="square"
                  title="Remove from list"
                  aria-label="Remove from list"
                  onClick={() => remove(entry)}
                >
                  <Trash2 />
                </button>
              </div>
            </article>
          );
        })}
      </section>
    </>
  );
}
