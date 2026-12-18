import { organEvidence, topics, type Topic, type Organ } from "./evidence.ts";

export function compareEvidence(left: Organ, right: Organ, topic: Topic) {
  if (left === right) throw new Error("Select two different organs.");
  const refs = new Map<string, (typeof topics)[Topic]["sources"][number]>();
  for (const key of [left, right]) {
    for (const source of organEvidence(topic, key).sources)
      refs.set(source.url, source);
  }
  const sources = [...refs.values()];
  const columns = [left, right].map((key) => {
    const {
      name,
      system,
      summary,
      detail,
      sources: citations,
    } = organEvidence(topic, key);
    return {
      key,
      name,
      system,
      summary,
      detail,
      refs: citations.map((c) => sources.findIndex((s) => s.url === c.url) + 1),
    };
  });
  return { topic: topics[topic].name, columns, sources };
}

export async function downloadBrief(brief: ReturnType<typeof compareEvidence>) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const ink = "#191c31",
    purple = "#6942ed",
    gray = "#586077";
  function line(
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    bold = false,
    width = 510,
  ) {
    doc
      .setFont("helvetica", bold ? "bold" : "normal")
      .setFontSize(size)
      .setTextColor(color);
    const lines = doc.splitTextToSize(text, width);
    doc.text(lines, x, y, { lineHeightFactor: 1.4 });
    return y + size * 1.4 * lines.length;
  }
  line("PathoShield AI", 40, 50, 17, purple, true);
  line("Team Gandiv   /   MED-02", 428, 49, 10, gray);
  line("Historical evidence comparison", 40, 94, 23, ink, true);
  line(
    brief.topic +
      "   /   Published observations only. No uploaded file or simulation is used.",
    40,
    119,
    11,
    gray,
  );
  const { columns, sources } = brief;
  const xs = [40, 309];
  const headings = columns.map((col, i) => {
    const x = xs[i];
    doc.setFillColor("#f2efff").roundedRect(x, 145, 245, 60, 8, 8, "F");
    line(col.name, x + 12, 170, 15, purple, true);
    line(col.system, x + 12, 188, 10, gray);
    line("Observation", x, 234, 11, ink, true);
    return line(col.summary, x, 253, 11, gray, false, 239);
  });
  const limitsY = Math.max(...headings) + 18;
  const bottoms = columns.map((col, i) => {
    line("Public health history", xs[i], limitsY, 11, ink, true);
    const y = line(col.detail, xs[i], limitsY + 19, 11, gray, false, 239);
    return line(
      "Sources   " + col.refs.map((n) => "[" + n + "]").join("  "),
      xs[i],
      y + 6,
      10,
      purple,
      true,
    );
  });
  let y = Math.max(...bottoms) + 35;
  line("References", 40, y, 14, ink, true);
  y += 25;
  sources.forEach((source, i) => {
    const end = line(
      "[" +
        (i + 1) +
        "]  " +
        source.publisher +
        " (" +
        source.year +
        ")   " +
        source.title,
      40,
      y,
      10,
      purple,
    );
    doc.link(40, y - 10, 510, end - y, { url: source.url });
    y = end + 11;
  });
  doc.setDrawColor("#dedfea").line(40, 760, 555, 760);
  line(
    "These observations cannot establish comparative organ risk or predict tissue targeting.",
    40,
    781,
    10,
    gray,
  );
  await doc.save(
    "PathoShield-evidence-" + columns.map((c) => c.key).join("-") + ".pdf",
    { returnPromise: true },
  );
}
