import { topics, type Topic } from "../../../lib/evidence.ts";

export const runtime = "nodejs";

type Message = {
  type: string;
  content?: { type: string; text?: string }[];
};

// This endpoint can only rewrite two bundled public history paragraphs.
async function rewrite(topic: Topic, key: string) {
  const { historical, years } = topics[topic];
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(9000),
      cache: "no-store",
      body: JSON.stringify({
        model: "gpt-4o-mini",
        store: false,
        max_output_tokens: 130,
        instructions:
          "Rewrite this US public health history note in two short, plain English sentences. Keep both years, the country, and the meaning. Use past tense. Add no facts, advice, medical explanations or links. Return just the two sentences.",
        input: historical,
      }),
    });
    if (!response.ok) return null;
    const data: { status: string; output: Message[] } = await response.json();
    if (data.status !== "completed") return null;
    const note = data.output
      .find((item) => item.type === "message")
      ?.content?.find((part) => part.type === "output_text")
      ?.text?.trim();
    if (!note || note.length > 350 || /https?:|www\.|[<>]/i.test(note))
      return null;
    if (note.match(/\d+/g)?.join() !== years.join()) return null;
    return note;
  } catch {
    return null;
  }
}

// Coalesce simultaneous requests. Keep successes in memory and back off on failures.
const cache = new Map<
  Topic,
  { note: Promise<string | null>; expires: number }
>();
function historyNote(topic: Topic, key: string) {
  const existing = cache.get(topic);
  if (existing && existing.expires > Date.now()) return existing.note;
  const entry = { note: rewrite(topic, key), expires: Infinity };
  cache.set(topic, entry);
  void entry.note.then((note) => {
    if (!note) entry.expires = Date.now() + 60_000;
  });
  return entry.note;
}

export async function POST(request: Request) {
  const headers = request.headers;
  const host = headers.get("host");
  if (
    !host ||
    !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
    headers.get("origin") !== "http://" + host ||
    headers.get("x-pathoshield-history") !== "1"
  ) {
    return new Response(null, { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  const topic = params.get("topic");
  if (
    (topic !== "flu" && topic !== "hbv") ||
    params.size !== 1 ||
    (headers.get("content-length") ?? "0") !== "0" ||
    headers.has("transfer-encoding")
  ) {
    return new Response(null, { status: 400 });
  }
  const key = process.env.OPENAI_API_KEY?.trim() || process.env.api_key?.trim();
  const note = key ? await historyNote(topic, key) : null;
  return Response.json(
    note
      ? { source: "openai", summary: note }
      : { source: "local", summary: topics[topic].historical },
    { headers: { "Cache-Control": "no-store" } },
  );
}
