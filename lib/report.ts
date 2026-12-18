import { organs } from "./evidence";
import {
  curves,
  days,
  fileSummary,
  signalPercent,
  timingSummary,
  type Snapshot,
} from "./workspace";
const scope =
  "Historical COVID-19 observations and illustrative signals only. No diagnosis, variant identification or risk prediction.";
function observations(s: Snapshot) {
  return Array.from({ length: days + 1 }, (_, day) => {
    const [infection, response] = curves(day, s.settings);
    return { day, infection, response };
  });
}
export function jsonReport(s: Snapshot) {
  const { name, system, summary, detail, sources } = organs[s.organ];
  const [infection, response] = curves(s.day, s.settings);
  const data = {
    scope,
    created: s.created,
    context: "SARS-CoV-2",
    historicalEvidence: { name, system, summary, detail, sources },
    fastaFormatCheck: s.check,
    illustration: {
      settings: s.settings,
      selectedDay: s.day,
      selectedPercentages: {
        infection: signalPercent(infection),
        response: signalPercent(response),
      },
      units: {
        settings: "days",
        relativeSignals: "0 to 1, illustrative",
      },
      relativeSignals: observations(s),
    },
  };
  downloadJson(data, "PathoShield-" + s.organ + ".json");
}
export function downloadJson(data: unknown, filename: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function createPdf(s: Snapshot) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const ink = "#1e2037",
    violet = "#6741e9",
    soft = "#59617a",
    teal = "#099e8c";
  function text(
    str: string,
    x: number,
    y: number,
    size = 11,
    color = ink,
    bold = false,
    width = 501,
  ) {
    doc
      .setFont("helvetica", bold ? "bold" : "normal")
      .setFontSize(size)
      .setTextColor(color);
    doc.text(doc.splitTextToSize(str, width), x, y, { lineHeightFactor: 1.45 });
  }
  function rule(y: number) {
    doc.setDrawColor("#dee1ec").setLineWidth(0.7).line(46, y, 549, y);
  }
  const org = organs[s.organ];
  text("PathoShield AI", 46, 49, 18, violet, true);
  text("Team Gandiv   /   MED-02", 418, 48, 10, soft);
  rule(68);
  text("Research report", 46, 105, 24, ink, true);
  text(
    "SARS-CoV-2    /    " + s.created.replace("T", " ").slice(0, 19) + " UTC",
    46,
    129,
    10,
    soft,
  );
  text(org.name + "   /   " + org.system, 46, 168, 14, ink, true);
  text(org.summary + " " + org.detail, 46, 192);
  text("Sources", 46, 287, 11, ink, true);
  org.sources.forEach((source, i) => {
    const label =
      source.publisher + " (" + source.year + ")    " + source.title;
    text(label, 46, 306 + i * 32, 9, violet);
    doc.link(46, 295 + i * 32, 502, 28, { url: source.url });
  });
  rule(366);
  text("Illustrative response", 46, 394, 14, ink, true);
  text(
    timingSummary(s.settings) + "   /   Relative scale from 0 to 100%",
    46,
    416,
    10,
    soft,
  );
  const obs = observations(s);
  const x = (day: number) => 46 + (day * 503) / days;
  rule(562);
  for (let day = 0; day <= days; day += 7) {
    doc.setFont("helvetica", "normal").setTextColor(soft).setFontSize(9);
    doc.text("Day " + day, x(day), 576, {
      align: day === 0 ? "left" : day === days ? "right" : "center",
    });
  }
  doc.setDrawColor("#aaa9c3").line(x(s.day), 439, x(s.day), 562);
  (["infection", "response"] as const).forEach((k, i) => {
    const color = i ? teal : violet;
    doc.setDrawColor(color).setLineWidth(2);
    for (let j = 1; j < obs.length; j++)
      doc.line(
        x(j - 1),
        562 - obs[j - 1][k] * 120,
        x(j),
        562 - obs[j][k] * 120,
      );
    text(
      (i ? "Immune response" : "Infection signal") +
        "   " +
        signalPercent(obs[s.day][k]),
      146 + 179 * i,
      600,
      11,
      color,
      true,
    );
  });
  text("Day " + s.day, 46, 600, 11, ink, true);
  text(
    "Illustrative curves are independent of the selected organ and any uploaded file.",
    46,
    619,
    10,
    soft,
  );
  rule(634);
  text("FASTA format check", 46, 662, 14, ink, true);
  text(s.check ? fileSummary(s.check) : "No file checked.", 46, 688, 10);
  text(
    "The check covers file structure only. No identifiers or sequence text are included.",
    46,
    710,
    10,
    soft,
  );
  rule(751);
  text(scope, 46, 776, 10, soft);
  return doc;
}
export async function pdfReport(s: Snapshot) {
  const doc = await createPdf(s);
  await doc.save("PathoShield-" + s.organ + ".pdf", { returnPromise: true });
}
