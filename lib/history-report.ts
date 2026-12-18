import { readableDate } from "./evidence.ts";
import {
  verifyWeeks,
  csvRevision,
  csvLink,
  type BuildInfo,
} from "./reproducibility.ts";
import {
  byYear,
  fraction,
  peakWeek,
  tickValues,
  type Metric,
  type WeeklyData,
} from "./weekly.ts";

export type HistoryView = {
  year: string;
  metric: Metric;
  log: boolean;
  data: WeeklyData;
  all: WeeklyData;
};

// Verify the actual rows used by the chart, including the full-year comparison.
// Only copy the three public columns, even if the API gains additional fields.
export async function historyReport(
  view: HistoryView,
  bytes: ArrayBuffer,
  build: BuildInfo,
) {
  const { year, metric, log, data, all } = view;
  const summary = await verifyWeeks(
    build,
    year,
    bytes,
    year ? all : data,
    data,
  );
  const rows = data.weeks.map(({ date, cases, deaths }) => ({
    date,
    cases,
    deaths,
  }));
  const peak = (week: (typeof rows)[number]) => ({
    date: week.date,
    count: week[metric],
  });
  const comparison = byYear(year ? all.weeks : rows, metric).map((entry) => ({
    year: entry.year,
    weeks: entry.weeks,
    cases: entry.cases,
    deaths: entry.deaths,
    peak: peak(entry.peak),
  }));
  return {
    schemaVersion: 1,
    title: "India COVID-19 reporting summary",
    created: new Date().toISOString(),
    period: year || "All years",
    metric,
    scale: log ? "Log scale" : "Linear scale",
    summary: { ...summary, peak: peak(peakWeek(rows, metric)) },
    comparison,
    rows,
    source: {
      publisher: "World Health Organization",
      url: "https://data.who.int/dashboards/covid19/data",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      file: "dataset/india-weekly.csv",
      revision: csvRevision(build, data.sha256),
      sha256: build.csvSha256,
      bytes: build.csvBytes,
    },
    build: { commit: build.commit, tree: build.tree },
    method:
      "Totals use reporting dates. Peak is the earliest week with the highest reported count.",
    limitation:
      "Reporting practices changed over time. Counts describe reports and cannot establish individual risk.",
  };
}

export type HistoryReport = Awaited<ReturnType<typeof historyReport>>;
const fmt = (n: number) => n.toLocaleString("en-US");

export async function historyPdf(report: HistoryReport) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const { source, rows, metric, summary, scale, comparison, build } = report;
  const { peak } = summary;
  const log = scale === "Log scale";
  const ink = "#1B233D",
    violet = "#623BDD",
    gray = "#52617A",
    border = "#DDE3EF";
  const right = 555;
  function label(
    value: string,
    x: number,
    y: number,
    size = 10,
    color = ink,
    bold = false,
    align: "left" | "right" | "center" = "left",
  ) {
    doc
      .setFont("helvetica", bold ? "bold" : "normal")
      .setFontSize(size)
      .setTextColor(color)
      .text(value, x, y, { align });
  }
  function rule(y: number) {
    doc.setLineWidth(0.6).setDrawColor(border).line(40, y, right, y);
  }
  doc.setProperties({ title: report.title, author: "Team Gandiv" });
  doc.setFillColor(violet).rect(0, 0, 596, 5, "F");
  label("PathoShield AI", 40, 42, 17, violet, true);
  label("Team Gandiv    /    MED-02", right, 42, 10, gray, true, "right");
  rule(57);
  label(report.title, 40, 92, 22, ink, true);
  label(
    report.period +
      "     /     " +
      readableDate(summary.firstDate) +
      " to " +
      readableDate(summary.lastDate) +
      "     /     " +
      summary.weeks +
      " reporting weeks",
    40,
    114,
    11,
    gray,
  );

  doc.setFillColor("#F3F1FE").roundedRect(40, 132, 515, 66, 9, 9, "F");
  [
    ["Reported cases", summary.cases],
    ["Reported deaths", summary.deaths],
    ["Peak weekly " + metric, peak.count],
  ].forEach(([title, value], i) => {
    const x = 56 + 171 * i;
    label(String(title), x, 154, 10, gray);
    label(fmt(Number(value)), x, 181, 17, i === 2 ? violet : ink, true);
  });

  label("Weekly reported " + metric, 40, 231, 14, ink, true);
  label(
    scale + "    /    Peak on " + readableDate(peak.date),
    right,
    230,
    10,
    gray,
    false,
    "right",
  );
  const x = (i: number) => 102 + (i * 453) / Math.max(rows.length - 1, 1);
  const y = (v: number) => 394 - 139 * v;
  const at = (i: number) => y(fraction(rows[i][metric], peak.count, log));
  for (const tick of tickValues(peak.count, log)) {
    doc
      .setDrawColor(border)
      .setLineWidth(0.55)
      .line(102, y(tick.at), right, y(tick.at));
    label(fmt(tick.value), 94, y(tick.at) + 3, 9, gray, false, "right");
  }
  doc.setDrawColor(violet).setLineWidth(1.65).setLineJoin("round");
  for (let i = 1; i < rows.length; i++)
    doc.line(x(i - 1), at(i - 1), x(i), at(i));
  const peakIndex = rows.findIndex((row) => row.date === peak.date);
  doc.setFillColor(violet).circle(x(peakIndex), at(peakIndex), 3.5, "F");
  for (let i = 0; i < 5; i++) {
    const index = Math.round((i * (rows.length - 1)) / 4);
    label(
      readableDate(rows[index].date),
      x(index),
      412,
      9,
      gray,
      false,
      i === 0 ? "left" : i === 4 ? "right" : "center",
    );
  }

  label("Comparison by reporting year", 40, 451, 14, ink, true);
  label("Peaks show weekly " + metric, right, 451, 10, gray, false, "right");
  const columns = [51, 150, 254, 352, 443, 544];
  function line(
    values: string[],
    y: number,
    header: boolean,
    selected = false,
  ) {
    values.forEach((v, i) =>
      label(
        v,
        columns[i],
        y,
        header ? 9 : 10,
        header ? gray : selected ? violet : ink,
        header || selected || !i,
        i ? "right" : "left",
      ),
    );
  }
  line(
    ["Year", "Weeks", "Cases", "Deaths", "Peak count", "Peak date"],
    478,
    true,
  );
  rule(487);
  comparison.forEach((entry, i) => {
    const top = 487 + i * 30,
      current = entry.year === report.period;
    if (current) doc.setFillColor("#F3F1FE").rect(40, top, 515, 30, "F");
    line(
      [
        entry.year,
        String(entry.weeks),
        fmt(entry.cases),
        fmt(entry.deaths),
        fmt(entry.peak.count),
        readableDate(entry.peak.date),
      ],
      top + 19,
      false,
      current,
    );
    rule(top + 30);
  });
  label(report.method, 40, 630, 10, gray);
  label(report.limitation, 40, 648, 10, gray);

  label("Source and verification", 40, 676, 13, ink, true);
  label(source.publisher, 40, 705, 10, violet, true);
  doc.link(40, 694, doc.getTextWidth(source.publisher), 15, {
    url: source.url,
  });
  label(source.license, 189, 705, 10, violet, true);
  doc.link(189, 694, doc.getTextWidth(source.license), 15, {
    url: source.licenseUrl,
  });
  label(
    source.file + "   /   " + fmt(source.bytes) + " bytes",
    right,
    705,
    10,
    gray,
    false,
    "right",
  );
  label("CSV SHA-256", 40, 723, 9, gray, true);
  label("CSV revision", 40, 740, 9, gray, true);
  label("App commit", 40, 757, 9, gray, true);
  doc.setFont("courier", "normal").setFontSize(9.5).setTextColor(ink);
  doc.text(source.sha256, 123, 723);
  if (source.revision) {
    const { commit, date } = source.revision;
    doc.setTextColor(violet).text(commit + " (" + date + ")", 123, 740);
    doc.link(123, 730, doc.getTextWidth(commit), 13, { url: csvLink(commit) });
    doc.setTextColor(ink);
  } else {
    doc.text("No matching revision available", 123, 740);
  }
  doc.text((build.commit ?? "Unknown") + " (" + build.tree + ")", 123, 757);
  rule(769);
  label(
    summary.totalWeeks +
      " weeks checked against the source CSV   /   " +
      summary.driver,
    40,
    786,
    9,
    gray,
  );
  label(
    report.created.slice(0, 19).replace("T", " ") + " UTC",
    right,
    786,
    9,
    gray,
    false,
    "right",
  );
  label(
    "Historical public reporting data only. No uploaded sequences or workspace simulations were used.",
    40,
    803,
    9,
    gray,
  );
  return doc;
}
