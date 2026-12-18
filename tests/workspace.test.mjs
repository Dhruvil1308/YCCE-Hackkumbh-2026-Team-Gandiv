import test from "node:test";
import assert from "node:assert/strict";
import { curves, days, defaults } from "../lib/workspace.ts";
import { organs, organKeys } from "../lib/evidence.ts";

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
  for (const k of organKeys)
    assert.ok(
      organs[k].sources.some((s) => new URL(s.url).protocol === "https:"),
    );
});
