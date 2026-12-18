import type { VerificationRun } from "./reproducibility.ts";
import { offlineSummary, runtimeSummary } from "./runtime.ts";

const repository =
  "https://github.com/Dhruvil1308/YCCE-Hackkumbh-2026-Team-Gandiv";
const scope =
  "Software checks only. No predictive benchmark, blind evaluation or clinical assessment was performed.";

export function verificationReport(run: VerificationRun) {
  const { build, year, dataset, checks, elapsedMs, completedAt, runtime } = run;
  const passed = checks.filter((check) => check.passed).length;
  const period = year || "All years";
  const portable = build.target === "portable";
  return {
    schemaVersion: 1,
    title: "Demo verification",
    project: "PathoShield AI",
    team: "Team Gandiv",
    track: "MED-02",
    repository,
    scope,
    completedAt,
    elapsedMs,
    timing:
      "Checks run in parallel in the browser. Times are rounded to milliseconds.",
    inputs: {
      period,
      source:
        "World Health Organization, weekly COVID-19 reports, India, 2020-2023",
      sourceUrl: "https://data.who.int/dashboards/covid19/data",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      file: "dataset/india-weekly.csv",
      aggregation: "Totals use weekly cases and deaths by reporting date.",
      sample:
        "Built-in synthetic FASTA example only. No user uploads are used.",
    },
    build,
    runtime: {
      ...runtime,
      summary: runtimeSummary(runtime),
      locality: offlineSummary(runtime),
      measured:
        "Read from this browser when the checks finished. Load time is this page's own navigation timing.",
    },
    results: {
      status:
        dataset && checks.length > 0 && passed === checks.length
          ? "passed"
          : "review",
      passed,
      total: checks.length,
      checks,
      verifiedDataset: dataset,
    },
    reproduce: {
      source:
        build.tree === "clean"
          ? "Use the recorded commit or its matching ZIP."
          : "Keep this build. The commit alone cannot reproduce it.",
      command: portable ? "node start.mjs --open" : "npm ci && npm run demo",
      location: portable ? "Extracted ZIP" : "Source checkout",
      action: "Open Demo check and set Report period to " + period + ".",
    },
  };
}

type Report = ReturnType<typeof verificationReport>;

export async function verificationPdf(report: Report) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const { build, inputs, results, reproduce } = report;
  const data = results.verifiedDataset;
  const ink = "#191F38",
    violet = "#6743DC",
    gray = "#515E77",
    teal = "#06725B",
    amber = "#9C4D0A",
    line = "#DFE3F0";
  const right = 555;
  const format = (n: number) => n.toLocaleString("en-US");

  function text(
    label: string,
    x: number,
    y: number,
    size = 10,
    color = ink,
    style: "normal" | "bold" | "mono" = "normal",
    align: "left" | "right" = "left",
  ) {
    doc
      .setFont(
        style === "mono" ? "courier" : "helvetica",
        style === "bold" ? "bold" : "normal",
      )
      .setTextColor(color)
      .setFontSize(size)
      .text(label, x, y, { align });
  }
  function rule(y: number) {
    doc.setLineWidth(0.65).setDrawColor(line).line(40, y, right, y);
  }
  function link(label: string, url: string, x: number, y: number) {
    text(label, x, y, 9.5, violet, "bold");
    doc.link(x, y - 10, doc.getTextWidth(label), 14, { url });
  }

  doc.setProperties({
    title: report.project + " / " + report.title,
    author: report.team,
    subject: report.scope,
  });
  doc.setFillColor(violet).rect(0, 0, 596, 5, "F");
  text(report.project, 40, 44, 17, violet, "bold");
  text(
    report.team + "    /    " + report.track,
    right,
    43,
    10,
    gray,
    "bold",
    "right",
  );
  rule(61);
  text(report.title, 40, 100, 26, ink, "bold");
  text(
    report.completedAt.replace("T", " ").replace("Z", " UTC") +
      "    /    " +
      report.elapsedMs +
      " ms elapsed",
    40,
    121,
    10,
    gray,
  );
  const ok = results.status === "passed";
  doc
    .setFillColor(ok ? "#E3F8F2" : "#FFF1DF")
    .roundedRect(398, 79, 157, 40, 8, 8, "F");
  text(
    results.passed +
      " / " +
      results.total +
      (ok ? "   All passed" : "   Review needed"),
    412,
    104,
    12.5,
    ok ? teal : amber,
    "bold",
  );

  text(
    "WHO COVID-19 reports    /    India    /    " + inputs.period,
    40,
    159,
    13,
    ink,
    "bold",
  );
  text(
    data ? data.firstDate + " to " + data.lastDate : "Unverified",
    right,
    159,
    10,
    gray,
    "normal",
    "right",
  );
  doc.setFillColor("#F3F1FD").roundedRect(40, 173, 515, 68, 8, 8, "F");
  if (data) {
    const stats = [
      ["Reporting weeks", data.weeks + " of " + data.totalWeeks],
      ["Reported cases", format(data.cases)],
      ["Reported deaths", format(data.deaths)],
    ];
    stats.forEach(([name, value], i) => {
      const x = 56 + 171 * i;
      text(name, x, 196, 10, gray);
      text(value, x, 224, 18, ink, "bold");
    });
  } else {
    text("Totals withheld", 56, 201, 14, amber, "bold");
    text(
      "The data check did not pass. Review the database result below and run the checks again.",
      56,
      221,
      10,
      gray,
    );
  }
  text(inputs.aggregation, 40, 260, 9.5, gray);
  link("WHO source", inputs.sourceUrl, 428, 260);
  link(inputs.license, inputs.licenseUrl, 503, 260);

  text("Local software checks", 40, 297, 14, ink, "bold");
  text("Browser timings overlap", right, 297, 9.5, gray, "normal", "right");
  ["CHECK", "OBSERVATION", "TIME", "STATUS"].forEach((s, i) =>
    text(
      s,
      [40, 171, 473, 555][i],
      320,
      8.5,
      gray,
      "bold",
      i >= 2 ? "right" : "left",
    ),
  );
  rule(329);
  results.checks.forEach((check, index) => {
    const y = 351 + index * 34;
    text(check.name, 40, y, 10, ink, "bold");
    doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(gray);
    const lines = doc.splitTextToSize(check.detail, 242);
    doc.text(lines, 171, y - (lines.length - 1) * 5.5, {
      lineHeightFactor: 1.2,
    });
    text(check.elapsedMs + " ms", 473, y, 9.5, gray, "normal", "right");
    text(
      check.passed ? "Passed" : "Review",
      right,
      y,
      10,
      check.passed ? teal : amber,
      "bold",
      "right",
    );
    rule(y + 13);
  });

  text("Build, source and runtime", 40, 530, 14, ink, "bold");
  link(
    "View repository",
    repository + (build.commit ? "/commit/" + build.commit : ""),
    483,
    530,
  );
  text(
    "App v" +
      build.version +
      "    /    Built with Node.js " +
      build.buildNode +
      "    /    SQLite driver   " +
      (data?.driver ?? "unverified") +
      "    /    Tree   " +
      build.tree,
    40,
    550,
    10,
    gray,
  );
  const rows: [string, string, "normal" | "mono"][] = [
    ["Commit", build.commit ?? "Unavailable", "mono"],
    [
      "Build CSV",
      inputs.file + "    /    " + format(build.csvBytes) + " bytes",
      "normal",
    ],
    ["CSV SHA-256", build.csvSha256, "mono"],
    ["Ran on", report.runtime.summary, "normal"],
    ["Graphics", report.runtime.graphics ?? "Not reported", "normal"],
    ["Other origins", report.runtime.locality, "normal"],
  ];
  rows.forEach(([name, value, style], index) => {
    const y = 572 + index * 18;
    text(name, 40, y, 10, ink, "bold");
    const size = style === "mono" ? 10 : 9.5;
    // A long renderer name must not run past the margin; the JSON keeps it whole.
    doc.setFont(style === "mono" ? "courier" : "helvetica", "normal");
    doc.setFontSize(size);
    let shown = value;
    while (shown.length > 12 && doc.getTextWidth(shown) > right - 134)
      shown = shown.slice(0, -4).trimEnd() + "…";
    text(shown, 134, y, size, gray, style);
  });
  rule(694);
  text("Repeat the check", 40, 717, 14, ink, "bold");
  text(reproduce.source + " " + reproduce.action, 40, 736, 10, gray);
  doc.setFillColor("#F3F5FA").roundedRect(40, 748, 515, 30, 5, 5, "F");
  text(reproduce.location, 52, 767, 10, gray, "bold");
  text(reproduce.command, 170, 767, 11, violet, "mono");
  rule(792);
  text(inputs.sample, 40, 809, 9.5, gray);
  text(report.scope, 40, 824, 9.5, gray);
  return doc;
}
