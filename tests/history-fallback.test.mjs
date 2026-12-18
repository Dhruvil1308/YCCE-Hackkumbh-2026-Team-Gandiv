import test from "node:test";
import assert from "node:assert/strict";
import { topics } from "../lib/evidence.ts";
import { POST } from "../app/api/history/route.ts";

// This lives in its own file on purpose. The route keeps a per-topic cache for
// the life of the process, and there is now one topic. The test that caches a
// successful rewrite and this one that caches a rejected rewrite would
// otherwise poison each other. node --test runs every file in its own process,
// so each starts with an empty cache.

const origin = "http://127.0.0.1:3001";
function post(query, headers, body) {
  return POST(
    new Request(origin + "/api/history?" + query, {
      method: "POST",
      headers: {
        host: "127.0.0.1:3001",
        origin,
        "x-pathoshield-history": "1",
        ...headers,
      },
      body,
    }),
  );
}
function result(text) {
  return Response.json({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
  });
}

test("rewrites with changed dates fall back to the reviewed history", async (t) => {
  process.env.OPENAI_API_KEY = "unit-test";
  const call = t.mock.method(globalThis, "fetch", async () =>
    result("Years 1945 and 2000."),
  );
  for (let i = 0; i < 2; i++) {
    const res = await post("topic=flu");
    assert.deepEqual(await res.json(), {
      source: "local",
      summary: topics.flu.historical,
    });
  }
  assert.equal(call.mock.callCount(), 1);
});
