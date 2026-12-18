import { useEffect, useState } from "react";
import { Database, Download } from "lucide-react";

import { Dialog } from "./common";
import { reportingYears, type WeeklyData as Snapshot } from "../lib/weekly";

const format = (value: number) => value.toLocaleString("en-US");

function DatabaseDetails({
  data,
  close,
}: {
  data: Snapshot;
  close: () => void;
}) {
  return (
    <Dialog title="Database details" close={close}>
      <div className="notice">
        <Database />
        The local SQLite database contains public WHO reports. Your uploads and
        workspace reports stay in the browser.
      </div>
      <dl className="db-info">
        <dt>Database</dt>
        <dd>SQLite · read-only access</dd>
        <dt>Query driver</dt>
        <dd>
          {data.driver === "Prisma"
            ? "Prisma ORM"
            : "Node.js SQLite (portable)"}
        </dd>
        <dt>Imported with</dt>
        <dd>Prisma ORM</dd>
        <dt>Location</dt>
        <dd>
          {data.country} ({data.countryCode}) · {data.region}
        </dd>
        <dt>Reporting dates</dt>
        <dd>
          {data.firstDate} to {data.lastDate}
        </dd>
        <dt>Weekly rows</dt>
        <dd>
          {data.weekCount} total · {data.weeks.length} shown
        </dd>
      </dl>
      <div className="db-digest">
        Source CSV · SHA-256<code>{data.sha256}</code>
      </div>
    </Dialog>
  );
}

export default function WeeklyData({
  year,
  choose,
}: {
  year: string;
  choose: (year: string) => void;
}) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [metric, setMetric] = useState<"cases" | "deaths">("cases");
  const [details, showDetails] = useState(false);
  const [error, fail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, reload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fail(false);
    setLoading(true);
    fetch(year ? "/api/weekly?year=" + year : "/api/weekly", {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error("Query failed");
        const result: Snapshot = await response.json();
        if (!result.weeks?.length) throw Error("No data");
        if (!controller.signal.aborted) {
          setData(result);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [year, retry]);
  if (error)
    return (
      <div className="card row" role="alert">
        Could not read the local database. Check your setup or re-extract the
        complete demo.
        <button className="btn" onClick={() => reload((n) => n + 1)}>
          Retry
        </button>
      </div>
    );
  if (!data) return <p role="status">Reading local SQLite data…</p>;
  const rows = data.weeks;
  const max = Math.max(...rows.map((w) => w[metric]));
  const points = rows
    .map((w, i) =>
      [
        (i * 1000) / Math.max(1, rows.length - 1),
        180 - (175 * w[metric]) / (max || 1),
      ].join(","),
    )
    .join(" ");
  const total = (key: "cases" | "deaths") =>
    format(rows.reduce((n, row) => n + row[key], 0));
  return (
    <article className="card weekly" aria-busy={loading}>
      <div className="row">
        <div className="db-heading">
          <h2>
            <Database />
            {data.country} · Weekly COVID-19 reports
          </h2>
          <button
            className="db-label"
            onClick={() => showDetails(true)}
            aria-label="Database details"
          >
            <i /> SQLite <span>·</span>{" "}
            {loading ? "Loading records…" : "Database details"}
          </button>
        </div>
        {details && (
          <DatabaseDetails data={data} close={() => showDetails(false)} />
        )}
        <a
          className="btn primary"
          href="/india-weekly.csv"
          download="india-weekly.csv"
        >
          <Download />
          Download full CSV
        </a>
      </div>
      <div className="row">
        <div className="seg">
          {(["cases", "deaths"] as const).map((key) => (
            <button
              key={key}
              aria-pressed={metric === key}
              onClick={() => setMetric(key)}
            >
              {key === "cases" ? "Cases" : "Deaths"}
            </button>
          ))}
        </div>
        <select
          aria-label="Reporting year"
          value={year}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All years</option>
          {reportingYears.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </div>
      <div className="weekly-stats" aria-live="polite">
        <div>
          Weeks<strong>{rows.length}</strong>
        </div>
        <div>
          Reported cases<strong>{total("cases")}</strong>
        </div>
        <div>
          Reported deaths<strong>{total("deaths")}</strong>
        </div>
      </div>
      <figure>
        <figcaption>
          Weekly reported {metric} · Maximum {format(max)}
        </figcaption>
        <svg
          viewBox="0 0 1000 180"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="weekly-fill" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".36" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".04" />
            </linearGradient>
          </defs>
          <polygon
            points={"0,180 " + points + " 1000,180"}
            fill="url(#weekly-fill)"
          />
          <polyline
            points={points}
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            fill="none"
          />
        </svg>
        <div className="row">
          <small>{rows[0].date}</small>
          <small>{rows[rows.length - 1].date}</small>
        </div>
      </figure>
      <p>
        Source ·{" "}
        <a
          href="https://data.who.int/dashboards/covid19/data"
          target="_blank"
          rel="noreferrer"
        >
          World Health Organization
        </a>{" "}
        · India extract, 2020–2023 ·{" "}
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY 4.0
        </a>
        . Reporting practices changed over time. These historical counts are
        independent of uploads and simulations.
      </p>
      <details>
        <summary>View {rows.length} weekly records</summary>
        <div className="week-table">
          <table>
            <thead>
              <tr>
                <th>Date reported</th>
                <th>Cases</th>
                <th>Deaths</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => (
                <tr key={w.date}>
                  <td>{w.date}</td>
                  <td>{format(w.cases)}</td>
                  <td>{format(w.deaths)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </article>
  );
}
