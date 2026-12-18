import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The split guarantee, checked from the files on disk rather than trusted from
// the script that wrote them. If anyone regenerates the split by hand or edits
// a file, these fail.

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

function csvRows(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = !quoted;
      } else if (ch === "," && !quoted) {
        cells.push(cur);
        cur = "";
      } else cur += ch;
    }
    cells.push(cur);
    rows.push(cells);
  }
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

const fastaIds = (text) =>
  text.split(/\r?\n/).filter((l) => l.startsWith(">")).map((l) => l.slice(1).split(/\s+/)[0]);

function toDate(raw) {
  const p = raw.trim().replace(/\//g, "-").split("-").filter(Boolean);
  return { precision: p.length === 1 ? "year" : p.length === 2 ? "month" : "day",
    iso: [p[0], (p[1] ?? "01").padStart(2, "0"), (p[2] ?? "01").padStart(2, "0")].join("-") };
}

const split = JSON.parse(read("dataset/SPLIT.json"));
const train = csvRows(read("dataset/train/train.csv"));
const test_ = csvRows(read("dataset/test/test.csv"));
const boundary = split.split.boundary_date;

test("no strain appears in both splits", () => {
  const a = new Set(train.map((r) => r.accession));
  const overlap = test_.filter((r) => a.has(r.accession));
  assert.equal(overlap.length, 0, `${overlap.length} accessions in both`);
  assert.equal(split.split.accession_overlap, 0);
});

test("every training strain predates the boundary and every test strain does not", () => {
  for (const r of train) {
    assert.ok(toDate(r.date).iso < boundary, `train ${r.accession} dated ${r.date}`);
  }
  for (const r of test_) {
    assert.ok(toDate(r.date).iso >= boundary, `test ${r.accession} dated ${r.date}`);
  }
});

test("no strain with an ambiguous year-only date is used in either split", () => {
  // A year-only date sorts as 1 January and could hide a late-2017 strain
  // inside training.
  for (const r of [...train, ...test_]) {
    assert.notEqual(toDate(r.date).precision, "year", `${r.accession} has date ${r.date}`);
  }
  assert.ok(split.split.excluded_year_only_dates > 0);
});

test("the split is about 70 / 30 and the manifest matches the files", () => {
  const n = train.length + test_.length;
  const share = train.length / n;
  assert.ok(share > 0.68 && share < 0.72, `train share ${share}`);
  assert.equal(train.length, split.train.rows);
  assert.equal(test_.length, split.test.rows);
});

test("each metadata row has exactly one sequence, in the right split", () => {
  const trainIds = fastaIds(read("dataset/train/train.fa"));
  const testIds = fastaIds(read("dataset/test/test.fa"));
  assert.deepEqual(trainIds.slice().sort(), train.map((r) => r.accession).sort());
  assert.deepEqual(testIds.slice().sort(), test_.map((r) => r.accession).sort());
  assert.equal(new Set(trainIds).size, trainIds.length, "duplicate training sequence");
});

test("the training data are all one protein and host, so no other virus leaks in", () => {
  for (const r of [...train, ...test_]) {
    assert.equal(r.protein, "HA");
    assert.equal(r.host, "Human");
    assert.match(r.serotype, /^H3N2/);
  }
});
