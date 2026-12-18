import test from "node:test";
import assert from "node:assert/strict";
import { unitCount, browserCount, summary } from "../scripts/verification.mjs";
test("verification rejects skipped, empty and partial unit runs", () => {
  assert.equal(unitCount("# tests 7\n# pass 7\n"), 7);
  for (const tap of [
    "",
    "# tests 0\n# pass 0",
    "# tests 7\n# pass 6\n# skipped 1",
  ])
    assert.throws(() => unitCount(tap));
});
test("verification rejects skipped, retried and failing browser runs", () => {
  const stats = { expected: 2, flaky: 0, unexpected: 0, skipped: 0 };
  assert.equal(browserCount({ stats }), 2);
  for (const key of ["skipped", "flaky", "unexpected"])
    assert.throws(() => browserCount({ stats: { ...stats, [key]: 1 } }));
  assert.throws(() => browserCount({ stats: { ...stats, expected: 0 } }));
});
test("latencies use nearest rank and reject invalid measurements", () => {
  assert.deepEqual(summary([2, 1, 3, 1, 4]), {
    runs: 5,
    medianMs: 2,
    p95Ms: 4,
  });
  for (const samples of [[], [-1], [NaN]])
    assert.throws(() => summary(samples));
});
