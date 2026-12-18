import { organEvidence, topics, concepts } from "./evidence";
import {
  curves,
  days,
  fileSummary,
  signalPercent,
  timingSummary,
  type Snapshot,
} from "./workspace";
const scope =
  "Educational overview. The topic is chosen manually. No diagnosis, virus identification or risk prediction.";
function observations(s: Snapshot) {
  return Array.from({ length: days + 1 }, (_, day) => {
    const [infection, response] = curves(day, s.settings);
    return { day, infection, response };
  });
}
export function jsonReport(s: Snapshot) {
  const { name, system, summary, detail, sources, documented, parts } =
    organEvidence(s.topic, s.organ);
  const [infection, response] = curves(s.day, s.settings);
  const data = {
    scope,
    created: s.created,
    context: topics[s.topic].name,
    historicalEvidence: { name, system, summary, detail, sources, documented },
    anatomy: {
      view: s.three ? "3D" : "Atlas",
      region: name,
      structures: parts,
    },
    concept: s.concept === null ? null : concepts[s.concept],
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
  const org = organEvidence(s.topic, s.organ);
  text("PathoShield AI", 46, 49, 18, violet, true);
  text("Team Gandiv   /   MED-02", 418, 48, 10, soft);
  rule(68);
  text("Research report", 46, 105, 24, ink, true);
  text(
    topics[s.topic].name +
      "    /    " +
      s.created.replace("T", " ").slice(0, 19) +
      " UTC",
    46,
    129,
    10,
    soft,
  );
  text(org.name + "   /   " + org.system, 46, 160, 14, ink, true);
  text(
    (s.three ? "3D anatomy" : "Atlas") +
      "   /   " +
      org.parts +
      (org.documented ? "" : "   /   Orientation only"),
    46,
    178,
    10,
    soft,
  );
  text(org.summary, 46, 201, 10.5);
  text("US public health history", 46, 240, 11, ink, true);
  text(org.detail, 46, 257, 10, soft);
  text("Sources", 46, 298, 11, ink, true);
  org.sources.forEach((source, i) => {
    const label =
      source.publisher + " (" + source.year + ")    " + source.title;
    text(label, 46, 316 + i * 18, 9, violet);
    doc.link(46, 305 + i * 18, 502, 15, { url: source.url });
  });
  rule(350);
  text("Illustrative timeline", 46, 383, 14, ink, true);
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
    "Fictional signals are independent of the virus, the selected organ and any uploaded file.",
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
  if (s.concept !== null) {
    const entry = concepts[s.concept];
    text(entry.name + "   /   " + entry.text, 46, 738, 9, soft);
  }
  rule(775);
  text(scope, 46, 797, 9, soft);
  return doc;
}
export async function pdfReport(s: Snapshot) {
  const doc = await createPdf(s);
  await doc.save("PathoShield-" + s.organ + ".pdf", { returnPromise: true });
}
