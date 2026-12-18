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
import { Icon } from "./common";

export type Report = { data: Snapshot; format: "PDF" | "JSON" };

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
  onSave,
}: {
  report: Report;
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
        Downloads omit file names, headers and sequences. You can reopen reports
        in this tab until you reload it.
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

export function Reports({
  reports,
  create,
  download,
  remove,
  reopen,
}: {
  reports: Report[];
  create: () => void;
  download: (entry: Report) => void;
  remove: (entry: Report) => void;
  reopen: (data: Snapshot) => void;
}) {
  if (!reports.length)
    return (
      <section className="card empty reports-empty">
        <FileText />
        <h2>No reports yet</h2>
        <p>
          Save your workspace as a one-page PDF or download all chart values as
          JSON.
        </p>
        <button className="btn primary" onClick={create}>
          Create report
        </button>
      </section>
    );
  return (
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
  );
}
