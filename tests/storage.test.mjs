import { test } from "node:test";
import assert from "node:assert/strict";
import { readReport } from "../lib/storage.ts";
import { days, limits } from "../lib/workspace.ts";

const good = {
  format: "PDF",
  data: {
    organ: "liver",
    topic: "flu",
    three: false,
    concept: null,
    created: "2026-12-18T10:20:30.000Z",
    day: 7,
    settings: { peak: 7, delay: 4 },
    check: {
      records: 2,
      total: 28,
      shortest: 12,
      longest: 16,
      example: true,
    },
  },
};
const clone = () => structuredClone(good);

test("a stored report is accepted only when every field is in range", () => {
  assert.deepEqual(readReport(good), good);

  const noFile = clone();
  noFile.data.check = null;
  assert.deepEqual(readReport(noFile), noFile);

  const json = clone();
  json.format = "JSON";
  assert.equal(readReport(json)?.format, "JSON");

  // The parser keeps only the fields the app wrote, so nothing smuggled into
  // local storage can reach the UI or an export.
  const extra = clone();
  extra.data.note = "<img onerror=alert(1)>";
  extra.data.check.name = "patient-sample.fasta";
  extra.spare = 1;
  const parsed = readReport(extra);
  assert.deepEqual(parsed, good);
  assert.deepEqual(Object.keys(parsed.data).sort(), [
    "check",
    "concept",
    "created",
    "day",
    "organ",
    "settings",
    "three",
    "topic",
  ]);
  assert.deepEqual(Object.keys(parsed.data.check).sort(), [
    "example",
    "longest",
    "records",
    "shortest",
    "total",
  ]);
});

test("a report saved before the topic selector still loads", () => {
  // Older builds wrote no topic, three or concept. Those reports are still
  // the user's, so they fall back to defaults rather than being discarded.
  const legacy = clone();
  delete legacy.data.topic;
  delete legacy.data.three;
  delete legacy.data.concept;
  const parsed = readReport(legacy);
  assert.equal(parsed?.data.topic, "flu");
  assert.equal(parsed?.data.three, false);
  assert.equal(parsed?.data.concept, null);

  // An unknown topic is replaced, not trusted through to the UI.
  const bogus = clone();
  bogus.data.topic = "__proto__";
  assert.equal(readReport(bogus)?.data.topic, "flu");
  const outOfRange = clone();
  outOfRange.data.concept = 999;
  assert.equal(readReport(outOfRange)?.data.concept, null);
});

test("a damaged or out-of-range report is dropped instead of shown", () => {
  const broken = (change) => {
    const entry = clone();
    change(entry);
    return readReport(entry);
  };
  for (const value of [null, undefined, 7, "x", [], {}])
    assert.equal(readReport(value), null, String(value));

  assert.equal(
    broken((e) => (e.format = "CSV")),
    null,
  );
  assert.equal(
    broken((e) => (e.data.organ = "spleen")),
    null,
  );
  assert.equal(
    broken((e) => (e.data.organ = "__proto__")),
    null,
  );
  assert.equal(
    broken((e) => (e.data.created = "not a date")),
    null,
  );
  assert.equal(
    broken((e) => (e.data.day = days + 1)),
    null,
  );
  assert.equal(
    broken((e) => (e.data.day = 3.5)),
    null,
  );
  assert.equal(
    broken((e) => (e.data.settings.peak = limits.peak[1] + 1)),
    null,
  );
  assert.equal(
    broken((e) => (e.data.settings.delay = limits.delay[0] - 1)),
    null,
  );
  assert.equal(
    broken((e) => delete e.data.settings),
    null,
  );
  // A check that contradicts itself cannot have come from the format checker.
  assert.equal(
    broken((e) => (e.data.check.shortest = 99)),
    null,
  );
  assert.equal(
    broken((e) => (e.data.check.longest = 1e13)),
    null,
  );
  assert.equal(
    broken((e) => (e.data.check.records = 0)),
    null,
  );
  assert.equal(
    broken((e) => (e.data.check.example = "yes")),
    null,
  );
  assert.equal(
    broken((e) => (e.data.check = "none")),
    null,
  );
  // Both ends of each allowed range stay valid.
  for (const [key, [low, high]] of Object.entries(limits))
    for (const value of [low, high])
      assert.ok(
        broken((e) => (e.data.settings[key] = value)),
        key + " " + value,
      );
  assert.ok(broken((e) => (e.data.day = 0)));
  assert.ok(broken((e) => (e.data.day = days)));
});
