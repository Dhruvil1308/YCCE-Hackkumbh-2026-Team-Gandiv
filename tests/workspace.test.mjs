import test from "node:test";
import assert from "node:assert/strict";
import {
  inspectFasta,
  sample,
  curves,
  days,
  LIMIT,
  defaults,
} from "../lib/workspace.ts";
import { organEvidence, topicKeys, organKeys } from "../lib/evidence.ts";

test("counts wrapped multi-record text, without retaining contents", () => {
  const check = inspectFasta(
    "\ufeff>one description\r\nAa-.\r\nB*\r\n\r\n>two\r\n Abc\r\n",
  );
  assert.deepEqual(check, { records: 2, shortest: 3, longest: 6, total: 9 });
  assert.equal(inspectFasta(sample).total, 28);
});
test("rejects empty, malformed and oversize input", () => {
  for (const text of [
    "",
    "plain",
    ">",
    ">a\n>b\na",
    ">a\n123",
    ">a\na\n>b",
    ">a\na$",
    "x".repeat(LIMIT + 1),
  ])
    assert.throws(() => inspectFasta(text));
});
test("checks arbitrary input at runtime", () => {
  for (let length = 1; length <= 20; length++)
    assert.equal(inspectFasta(">row\n" + "Z".repeat(length)).total, length);
});
test("graphic signals stay bounded across the UI range and respond to settings", () => {
  for (let peak = 3; peak <= 12; peak++)
    for (let delay = 0; delay <= 9; delay++) {
      const settings = { peak, delay };
      for (let i = 0; i <= days; i++)
        assert.ok(curves(i, settings).every((x) => x >= 0 && x <= 1));
      assert.equal(curves(peak, settings)[0], 0.93);
      assert.equal(curves(peak + 3 + delay, settings)[1], 0.78);
    }
  assert.notDeepEqual(curves(6, defaults), curves(6, { peak: 9, delay: 6 }));
});
test("every region includes an external citation", () => {
  assert.equal(organKeys.length, 5);
  for (const topic of topicKeys)
    for (const k of organKeys)
      assert.ok(
        organEvidence(topic, k).sources.some(
          (s) => new URL(s.url).protocol === "https:",
        ),
      );
});
test("comparison includes two independently calculated timelines and exact settings", async () => {
  const { comparisonCsv } = await import("../lib/workspace.ts");
  const rows = comparisonCsv(defaults, { peak: 10, delay: 2 }).split("\r\n");
  assert.equal(rows.length, 30);
  const day7 = rows[8].split(",").map(Number);
  assert.deepEqual(day7.slice(0, 4), [7, 7, 4, 93]);
  assert.deepEqual(day7.slice(5, 7), [10, 2]);
  assert.notEqual(day7[3], day7[7]);
});
