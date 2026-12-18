import { useEffect, useState } from "react";
import {
  CircleAlert,
  Download,
  FileJson,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { Dialog } from "./common";
import { readableDate } from "../lib/evidence";
import {
  historyReport,
  historyPdf,
  type HistoryView,
  type HistoryReport,
} from "../lib/history-report";
import { downloadJson } from "../lib/report";
import { fraction } from "../lib/weekly";
import type { BuildInfo } from "../lib/reproducibility";

const build: BuildInfo = JSON.parse(process.env.PATHOSHIELD_BUILD!);
const fmt = (n: number) => n.toLocaleString("en-US");

function Preview({ report }: { report: HistoryReport }) {
  const { rows, metric, period, scale, summary } = report;
  const log = scale === "Log scale";
  const points = rows
    .map((w, i) =>
      [
        (i * 420) / (rows.length - 1),
        90 - 86 * fraction(w[metric], summary.peak.count, log),
      ].join(","),
    )
    .join(" ");
  return (
    <>
      <div className="history-preview">
        <div className="row">
          <strong>India · {period}</strong>
          <span>{summary.weeks} weeks</span>
        </div>
        <small>
          Weekly reported {metric} · {scale}
        </small>
        <svg viewBox="0 0 420 94" preserveAspectRatio="none" aria-hidden>
          <polygon
            points={"0,90 " + points + " 420,90"}
            fill="currentColor"
            opacity=".1"
          />
          <polyline
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="row">
          <small>{readableDate(summary.firstDate)}</small>
          <small>{readableDate(summary.lastDate)}</small>
        </div>
        <dl className="db-info">
          <dt>Reported cases</dt>
          <dd>{fmt(summary.cases)}</dd>
          <dt>Reported deaths</dt>
          <dd>{fmt(summary.deaths)}</dd>
          <dt>Peak week · {metric}</dt>
          <dd>
            {fmt(summary.peak.count)} · {readableDate(summary.peak.date)}
          </dd>
        </dl>
      </div>
      <div className="history-check" role="status">
        <ShieldCheck />
        {summary.totalWeeks} weeks verified against the WHO extract
      </div>
      <p>
        The one-page PDF compares all four years. JSON also includes your
        selected weekly records.
      </p>
    </>
  );
}

export default function HistoryExport({
  view,
  close,
  refresh,
}: {
  view: HistoryView;
  close: () => void;
  refresh: () => void;
}) {
  const [report, setReport] = useState<HistoryReport | null>(null);
  const [failed, fail] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function verify() {
      const response = await fetch("/india-weekly.csv", {
        cache: "no-store",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(11000),
        ]),
      });
      if (!response.ok) throw Error("Source unavailable");
      return historyReport(view, await response.arrayBuffer(), build);
    }
    verify()
      .then((result) => {
        if (!controller.signal.aborted) setReport(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [view]);

  async function save(format: "pdf" | "json") {
    if (!report || busy) return;
    setBusy(true);
    setError(false);
    const name =
      "PathoShield-India-" +
      (view.year || "all") +
      "-" +
      report.metric +
      "-" +
      (view.log ? "log" : "linear");
    try {
      if (format === "json") downloadJson(report, name + ".json");
      else {
        const doc = await historyPdf(report);
        await doc.save(name + ".pdf", { returnPromise: true });
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Historical summary" close={close}>
      {failed ? (
        <>
          <div className="notice" role="alert">
            <CircleAlert />
            {crypto.subtle
              ? "Could not verify the displayed records against the source CSV. Refresh the data and try again."
              : "Open this app on localhost or HTTPS to verify the source before exporting."}
          </div>
          <button className="btn" onClick={refresh}>
            Refresh data
          </button>
        </>
      ) : !report ? (
        <div className="notice" role="status">
          <LoaderCircle className="spin" />
          Checking dates, counts and source checksum…
        </div>
      ) : (
        <>
          <Preview report={report} />
          {error && (
            <p role="alert">
              Download failed. Try again or choose a different format.
            </p>
          )}
          <div className="history-actions">
            <button
              className="btn"
              disabled={busy}
              onClick={() => save("json")}
            >
              <FileJson />
              Download JSON
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => save("pdf")}
            >
              <Download />
              {busy ? "Preparing…" : "Download PDF"}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
