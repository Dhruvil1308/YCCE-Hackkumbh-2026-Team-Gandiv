import { test } from "node:test";
import assert from "node:assert/strict";
import { organKeys, organs } from "../lib/evidence.ts";
import { compareEvidence } from "../lib/brief.ts";

test("every organ pair keeps the correct references and deduplicates shared sources", () => {
  for (const left of organKeys) {
    assert.throws(() => compareEvidence(left, left));
    for (const right of organKeys.filter((k) => k !== left)) {
      const { columns, sources } = compareEvidence(left, right);
      assert.deepEqual(
        columns.map((c) => c.key),
        [left, right],
      );
      assert.equal(new Set(sources.map((s) => s.url)).size, sources.length);
      for (const col of columns)
        assert.deepEqual(
          col.refs.map((n) => sources[n - 1]),
          organs[col.key].sources,
        );
    }
  }
});
