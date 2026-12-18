import test from "node:test";
import assert from "node:assert/strict";
import { organs, organKeys } from "../lib/evidence.ts";

test("every region includes an external citation", () => {
  assert.equal(organKeys.length, 5);
  for (const k of organKeys)
    assert.ok(
      organs[k].sources.some((s) => new URL(s.url).protocol === "https:"),
    );
});
