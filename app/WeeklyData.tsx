import { useEffect, useId, useMemo, useState } from "react";
import {
  Database,
  Download,
  Flag,
  ChartSpline,
  Rows3,
  FileDown,
  ArrowUpRight,
  GitCommitHorizontal,
} from "lucide-react";

import { Dialog } from "./common";
import { csvLink, csvRevision, type BuildInfo } from "../lib/reproducibility";
import HistoryExport from "./HistoryExport";
import type { HistoryView } from "../lib/history-report";
import {
  byYear,
  fraction,
  peakWeek,
  position,
  reportingYears,
  tickValues,
  totals,
  type Metric,
  type Week,
  type WeeklyData as Snapshot,
  type YearSummary,
} from "../lib/weekly";
import { classifications, readableDate } from "../lib/evidence";

const format = (value: number) => value.toLocaleString("en-US");
const compact = (value: number) =>
  value >= 1_000_000
    ? (value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1) + "M"
    : value >= 1000
      ? Math.round(value / 1000) + "k"
      : String(value);
const metricName = (metric: Metric) =>
  metric === "cases" ? "cases" : "deaths";

const build: BuildInfo = JSON.parse(process.env.PATHOSHIELD_BUILD!);

function DatasetRevisions({ digest }: { digest: string }) {
  const history = build.csvHistory;
  const current = csvRevision(build, digest);
  return (
    <section className="csv-revisions" aria-label="Dataset history">
      <h3>
        <GitCommitHorizontal />
        Dataset history
      </h3>
      {build.csvSha256 !== digest ? (
        <small role="alert">
          The database checksum differs from the build. Run Demo check to verify
          the records.
        </small>
      ) : !history?.revisions.length ? (
        <small>
          This build has no CSV history. Use the checksum above to identify the
          extract.
        </small>
      ) : (
        <>
          {!current && (
            <small>The local CSV differs from every included revision.</small>
          )}
          <ol>
            {history.revisions.map((entry) => (
              <li key={entry.commit}>
                <div>
                  <strong>{readableDate(entry.date)}</strong>
                  {entry === current && <span>Current CSV</span>}
                  <small>{format(entry.bytes)} bytes</small>
                </div>
                <a
                  href={csvLink(entry.commit)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={
                    "View CSV at revision " +
                    entry.commit.slice(0, 9) +
                    " on GitHub"
                  }
                >
                  {entry.commit.slice(0, 9)}
                  <ArrowUpRight />
                </a>
              </li>
            ))}
          </ol>
          <small>
            {history.limited
              ? "Only recent or locally available revisions are shown. "
              : ""}
            Dates show when the CSV was committed. GitHub links require
            internet.
          </small>
        </>
      )}
    </section>
  );
}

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
          <time dateTime={data.firstDate}>{readableDate(data.firstDate)}</time>{" "}
          to <time dateTime={data.lastDate}>{readableDate(data.lastDate)}</time>
        </dd>
        <dt>Weekly rows</dt>
        <dd>
          {data.weekCount} total · {data.weeks.length} shown
        </dd>
      </dl>
      <div className="db-digest">
        Source CSV · SHA-256<code>{data.sha256}</code>
      </div>
      <DatasetRevisions digest={data.sha256} />
    </Dialog>
  );
}

// WHO classification dates that fall inside the period on screen. Dates shared
// by more than one variant collapse into a single marker.
function markersFor(rows: Week[]) {
  const first = rows[0].date,
    last = rows[rows.length - 1].date;
  const found = new Map<string, { at: number; names: string[] }>();
  for (const variant of classifications) {
    const at = position(variant.date, first, last);
    if (at === null) continue;
    const entry = found.get(variant.date);
    if (entry) entry.names.push(variant.name);
    else found.set(variant.date, { at, names: [variant.name] });
  }
  return [...found].map(([date, entry], index) => ({
    date,
    label: entry.names.join(" · "),
    at: entry.at,
    lane: index % 2,
  }));
}

function Trend({
  rows,
  metric,
  log,
  cursor,
  inspect,
}: {
  rows: Week[];
  metric: Metric;
  log: boolean;
  cursor: number;
  inspect: (index: number) => void;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const index = Math.min(rows.length - 1, hover ?? cursor);
  const week = rows[index];
  const max = Math.max(...rows.map((row) => row[metric]));
  const markers = markersFor(rows);
  const x = (i: number) => (i / Math.max(1, rows.length - 1)) * 100;
  const points = rows
    .map((row, i) => x(i) + "," + (100 - fraction(row[metric], max, log) * 100))
    .join(" ");
  return (
    <div className="trend">
      {tickValues(max, log).map((tick) => (
        <div
          className="gridline"
          key={tick.at}
          style={{ bottom: tick.at * 100 + "%" }}
        >
          <span>{compact(tick.value)}</span>
        </div>
      ))}
      {markers.map((marker) => (
        <div
          className={"event lane-" + marker.lane}
          key={marker.date}
          style={{ left: marker.at * 100 + "%" }}
        >
          <i />
          <span
            style={{
              transform:
                marker.at > 0.75
                  ? "translateX(-100%)"
                  : marker.at < 0.08
                    ? "none"
                    : "translateX(-50%)",
            }}
          >
            {marker.label}
          </span>
        </div>
      ))}
      <div className="crosshair" style={{ left: x(index) + "%" }} />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".28" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
          </linearGradient>
        </defs>
        <polygon
          points={"0,100 " + points + " 100,100"}
          fill={"url(#" + id + ")"}
        />
        <polyline
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        className="reading"
        style={{
          left: x(index) + "%",
          bottom: fraction(week[metric], max, log) * 100 + "%",
        }}
      />
      <input
        className="scrubber"
        type="range"
        min={0}
        max={rows.length - 1}
        value={index}
        aria-label={"Inspect a reporting week of " + metricName(metric)}
        aria-valuetext={`${readableDate(week.date)}: ${format(week.cases)} reported cases, ${format(week.deaths)} reported deaths`}
        onFocus={() => setHover(index)}
        onBlur={() => setHover(null)}
        onChange={(e) => {
          setHover(+e.target.value);
          inspect(+e.target.value);
        }}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const ratio = (e.clientX - box.left) / box.width;
          setHover(
            Math.round(Math.min(1, Math.max(0, ratio)) * (rows.length - 1)),
          );
        }}
        onPointerLeave={() => setHover(null)}
      />
      <div
        className="trend-tip"
        hidden={hover === null}
        style={{
          left: x(index) + "%",
          transform:
            index > rows.length / 2
              ? "translateX(calc(-100% - 14px))"
              : "translateX(14px)",
        }}
      >
        <b>{readableDate(week.date)}</b>
        <div>
          <i className="stroke" />
          <strong>{format(week[metric])}</strong> reported {metricName(metric)}
        </div>
        <div className="other">
          <strong>
            {format(week[metric === "cases" ? "deaths" : "cases"])}
          </strong>{" "}
          reported {metric === "cases" ? "deaths" : "cases"}
        </div>
      </div>
      <div className="trend-axis">
        <small>{readableDate(rows[0].date)}</small>
        <small>{readableDate(rows[rows.length - 1].date)}</small>
      </div>
    </div>
  );
}

// One small multiple per reporting year on a shared scale, so the years can be
// compared directly instead of through four differently scaled charts.
function YearFacets({
  years,
  metric,
  log,
}: {
  years: YearSummary[];
  metric: Metric;
  log: boolean;
}) {
  const max = Math.max(
    ...years.flatMap((year) => year.rows.map((row) => row[metric])),
  );
  return (
    <div className="facets">
      {years.map((year) => {
        const points = year.rows
          .map(
            (row, i) =>
              (i / Math.max(1, year.rows.length - 1)) * 100 +
              "," +
              (100 - fraction(row[metric], max, log) * 100),
          )
          .join(" ");
        const peakAt =
          year.rows.indexOf(year.peak) / Math.max(1, year.rows.length - 1);
        return (
          <figure key={year.year}>
            <figcaption>
              <strong>{year.year}</strong>
              <span>
                {compact(year[metric])} {metricName(metric)}
              </span>
            </figcaption>
            <div className="facet-plot">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                <polygon points={"0,100 " + points + " 100,100"} />
                <polyline
                  points={points}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <span
                className="facet-peak"
                style={{
                  left: peakAt * 100 + "%",
                  bottom: fraction(year.peak[metric], max, log) * 100 + "%",
                }}
              />
            </div>
            <small>
              Peak {readableDate(year.peak.date)} · {format(year.peak[metric])}
            </small>
          </figure>
        );
      })}
    </div>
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
  const [everything, setEverything] = useState<Snapshot | null>(null);
  const [snapshot, setSnapshot] = useState<HistoryView | null>(null);
  const [metric, setMetric] = useState<Metric>("cases");
  const [log, setLog] = useState(false);
  const [cursor, inspect] = useState(0);
  const [details, showDetails] = useState(false);
  const [error, fail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, reload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fail(false);
    setLoading(true);
    async function query(search: string) {
      const response = await fetch("/api/weekly" + search, {
        signal: controller.signal,
      });
      if (!response.ok) throw Error("Query failed");
      const result: Snapshot = await response.json();
      if (!result.weeks?.length) throw Error("No data");
      return result;
    }
    // The period comes from its own database query; the full set backs the
    // year-by-year comparison below it.
    Promise.all([
      query(year ? "?year=" + year : ""),
      year ? query("") : undefined,
    ])
      .then(([period, all]) => {
        if (controller.signal.aborted) return;
        setData(period);
        setEverything(all ?? period);
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [year, retry]);

  const rows = data?.weeks;
  const summary = useMemo(
    () => (rows ? { ...totals(rows), peak: peakWeek(rows, metric) } : null),
    [rows, metric],
  );
  useEffect(() => {
    if (rows && summary) inspect(rows.indexOf(summary.peak));
  }, [rows, summary]);
  const years = useMemo(
    () => (everything ? byYear(everything.weeks, metric) : null),
    [everything, metric],
  );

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
  if (!data || !everything || !rows || !summary || !years)
    return <p role="status">Reading local SQLite data…</p>;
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
        <div className="history-actions">
          <a
            className="btn"
            href="/india-weekly.csv"
            download="india-weekly.csv"
          >
            <Download />
            Download full CSV
          </a>
          <button
            className="btn primary"
            disabled={loading}
            onClick={() =>
              setSnapshot({ year, metric, log, data, all: everything })
            }
          >
            <FileDown />
            Export summary
          </button>
        </div>
        {snapshot && (
          <HistoryExport
            view={snapshot}
            close={() => setSnapshot(null)}
            refresh={() => {
              setSnapshot(null);
              reload((n) => n + 1);
            }}
          />
        )}
      </div>
      <div className="row filters">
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
        <div className="seg">
          {[false, true].map((on) => (
            <button
              key={String(on)}
              aria-pressed={log === on}
              onClick={() => setLog(on)}
            >
              {on ? "Log scale" : "Linear"}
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
          Reported cases<strong>{format(summary.cases)}</strong>
        </div>
        <div>
          Reported deaths<strong>{format(summary.deaths)}</strong>
        </div>
        <div>
          Peak week · {metricName(metric)}
          <strong>{format(summary.peak[metric])}</strong>
          <small>{readableDate(summary.peak.date)}</small>
        </div>
      </div>
      <figure className="weekly-chart">
        <figcaption>
          <ChartSpline />
          Weekly reported {metricName(metric)} ·{" "}
          {log ? "Log scale" : "Linear scale"} · Maximum{" "}
          {format(summary.peak[metric])}
        </figcaption>
        <Trend
          rows={rows}
          metric={metric}
          log={log}
          cursor={cursor}
          inspect={inspect}
        />
      </figure>
      <p className="event-key">
        <Flag />
        WHO variant classifications marked above:{" "}
        {markersFor(rows).length
          ? markersFor(rows)
              .map((m) => m.label + " " + readableDate(m.date))
              .join(" · ")
          : "none inside this period"}
        .
      </p>
      <section className="compare-years">
        <h3>
          <Rows3 />
          Compare reporting years
        </h3>
        <p>
          Each year is drawn on one shared scale so the waves can be compared
          directly. Reporting practices changed over time, so a taller year
          means more reports, not necessarily more illness.
        </p>
        <YearFacets years={years} metric={metric} log={log} />
        <div className="year-table">
          <table>
            <caption className="visually-hidden">
              Reported {metricName(metric)} by year
            </caption>
            <thead>
              <tr>
                <th>Year</th>
                <th>Weeks</th>
                <th>Reported cases</th>
                <th>Reported deaths</th>
                <th>Peak week</th>
              </tr>
            </thead>
            <tbody>
              {years.map((entry) => (
                <tr
                  key={entry.year}
                  aria-current={entry.year === year ? "true" : undefined}
                >
                  <th>
                    <button className="link" onClick={() => choose(entry.year)}>
                      {entry.year}
                    </button>
                  </th>
                  <td>{entry.weeks}</td>
                  <td>{format(entry.cases)}</td>
                  <td>{format(entry.deaths)}</td>
                  <td>
                    {format(entry.peak[metric])}
                    <small>{readableDate(entry.peak.date)}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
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
