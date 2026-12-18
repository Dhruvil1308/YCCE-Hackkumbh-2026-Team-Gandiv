import test from "node:test";
import assert from "node:assert/strict";
import { topics } from "../lib/evidence.ts";
import { POST } from "../app/api/history/route.ts";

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

test("history accepts a single public topic and no text", async (t) => {
  const call = t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected request");
  });
  for (const query of [
    "",
    "topic=x",
    // Hepatitis B was removed from the app, so it must be refused rather than
    // silently accepted or served.
    "topic=hbv",
    "topic=flu&topic=flu",
    "topic=flu&name=private",
  ]) {
    assert.equal((await post(query)).status, 400);
  }
  assert.equal(
    (await post("topic=flu", { "content-length": "7" }, "private")).status,
    400,
  );
  assert.equal(
    (await post("topic=flu", { origin: "https://example.org" })).status,
    403,
  );
  assert.equal(
    (await post("topic=flu", { "x-pathoshield-history": "" })).status,
    403,
  );
  assert.equal(call.mock.callCount(), 0);
});

test("no server key keeps the local paragraph", async () => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.api_key;
  const res = await post("topic=flu");
  assert.deepEqual(await res.json(), {
    source: "local",
    summary: topics.flu.historical,
  });
});

function result(text) {
  return Response.json({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
  });
}
test("coalesces clicks and sends only the bundled public paragraph for rewriting", async (t) => {
  delete process.env.OPENAI_API_KEY;
  process.env.api_key = "unit-test";
  const note = "A US milestone in 1945. A second one in 2003.";
  const call = t.mock.method(globalThis, "fetch", async () => result(note));
  const replies = await Promise.all([post("topic=flu"), post("topic=flu")]);
  for (const reply of replies) {
    assert.deepEqual(await reply.json(), { source: "openai", summary: note });
  }
  assert.equal(call.mock.callCount(), 1);
  const [url, init] = call.mock.calls[0].arguments;
  assert.equal(url, "https://api.openai.com/v1/responses");
  assert.equal(init.headers.Authorization, "Bearer unit-test");
  const payload = JSON.parse(init.body);
  assert.equal(payload.input, topics.flu.historical);
  assert.equal(payload.model, "gpt-4o-mini");
  assert.equal(payload.store, false);
});

