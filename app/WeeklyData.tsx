import { useEffect, useState } from "react";
import { Database, Download } from "lucide-react";

type Week = { date: string; cases: number; deaths: number };
const format = (value: number) => value.toLocaleString("en-US");

// This fixed WHO extract has eight simple fields, without quoted commas.
function parse(text: string): Week[] {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (
    header !==
      "Date_reported,Country_code,Country,WHO_region,New_cases,Cumulative_cases,New_deaths,Cumulative_deaths" ||
    !lines.length
  )
    throw Error("Unexpected data");
  return lines.map((line) => {
    const [date, code, , , cases, , deaths] = line.split(",");
    if (
      code !== "IN" ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !/^\d+$/.test(cases) ||
      !/^\d+$/.test(deaths)
    )
      throw Error("Invalid week");
    return { date, cases: Number(cases), deaths: Number(deaths) };
  });
}
export default function WeeklyData() {
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [year, choose] = useState("");
  const [metric, setMetric] = useState<"cases" | "deaths">("cases");
  const [error, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/india-weekly.csv", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error("Missing file");
        setWeeks(parse(await response.text()));
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, []);
  if (error)
    return (
      <p role="alert">
        Could not read the local WHO dataset. Check the demo files and reload.
      </p>
    );
  if (!weeks.length) return <p role="status">Loading local data…</p>;
  const rows = weeks.filter((w) => w.date.startsWith(year));
  const max = Math.max(...rows.map((w) => w[metric]));
  const points = rows
    .map((w, i) =>
      [(i * 1000) / (rows.length - 1), 180 - (175 * w[metric]) / max].join(","),
    )
    .join(" ");
  const total = (key: "cases" | "deaths") =>
    format(rows.reduce((n, row) => n + row[key], 0));
  return (
    <article className="card weekly">
      <div className="row">
        <h2>
          <Database />
          India · Weekly COVID-19 reports
        </h2>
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
          {[...new Set(weeks.map((w) => w.date.slice(0, 4)))].map((y) => (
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
