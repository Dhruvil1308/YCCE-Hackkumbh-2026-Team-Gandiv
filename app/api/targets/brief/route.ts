// Plain-language briefing on the conserved-target ranking, written by GPT-4o mini.
//
// NARRATION ONLY. The server recomputes the facts itself from the cached models
// and sends those to the model, so a client cannot steer the text. The model
// never sees an uploaded sequence, never returns a number the page uses, and
// cannot change a rank. If there is no key, the call fails, or the answer
// breaks the checks below, the page gets a local summary built from the same
// facts. Escape ranking and kinetics stay real computation, as the track needs.

import { loadBundle } from "../../../../lib/engine/bundle.ts";
import { targetReport, type TargetReport } from "../../../../lib/engine/targets.ts";
import check from "../../../../docs/conserved-check.json";

export const runtime = "nodejs";

type Message = { type: string; content?: { type: string; text?: string }[] };

function facts(r: TargetReport) {
  const enriched = check.regions.filter((x) => x.pValueTopTenth < 0.05).map((x) => x.name);
  const notEnriched = check.regions.filter((x) => x.pValueTopTenth >= 0.05).map((x) => x.name);
  return {
    protein: r.label,
    definition:
      "A conserved low-escape site is a position the virus cannot easily change: every substitution there is poorly tolerated, even its best escape option is weak, an antibody can physically reach it, and it was not already drifting. Aiming a vaccine or drug at such a site should stay useful as variants appear.",
    sitesRanked: r.ranked,
    topSites: r.sites.slice(0, 8).map((s) => `${s.residue}${s.site} (${s.region}, rank ${s.rank})`),
    topPatches: r.patches.slice(0, 4).map((p) => `${p.from}-${p.to} (${p.region})`),
    knownEpitopeRegionsEnriched: enriched,
    knownEpitopeRegionsNotEnriched: notEnriched,
  };
}

function localSummary(r: TargetReport): string {
  const f = facts(r);
  return (
    `The model scored ${f.sitesRanked.toLocaleString()} positions in the ${f.protein} ectodomain and ranked the ones where the virus has the fewest good escape moves. ` +
    `The strongest are ${f.topSites.slice(0, 4).join(", ")}, and the best contiguous stretches are ${f.topPatches.slice(0, 2).join(" and ")}. ` +
    `A site ranks high only if it is hard to change, hard to escape from, reachable by an antibody and steady over time. ` +
    `On a check against five known epitope regions, ${f.knownEpitopeRegionsEnriched.join(" and ")} came out enriched while ${f.knownEpitopeRegionsNotEnriched.length} did not. ` +
    `These are candidates for laboratory testing, not proven vaccine or drug targets.`
  );
}

async function narrate(r: TargetReport, key: string): Promise<string | null> {
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
      body: JSON.stringify({
        model: "gpt-4o-mini",
        store: false,
        max_output_tokens: 260,
        instructions:
          "You explain a bioinformatics result to a curious non-specialist. Write 4 to 5 short plain-English sentences. " +
          "Use only the facts supplied. Explain what a conserved low-escape site is using the supplied definition (these are " +
          "sites the virus CANNOT easily change, which is why they make durable targets; never suggest they help the virus " +
          "evade immunity). Name the top three sites exactly as written, say why reachability matters, and say that the " +
          "known-epitope check was only partly successful. End by saying these are candidates for laboratory testing and that " +
          "nothing here shows a vaccine or drug will work. Do not add numbers, studies, names, links, advice or other claims.",
        input: JSON.stringify(facts(r)),
      }),
    });
    if (!response.ok) {
      console.warn("targets brief: OpenAI returned HTTP", response.status);
      return null;
    }
    const data: { status: string; output: Message[] } = await response.json();
    if (data.status !== "completed") {
      console.warn("targets brief: response status", data.status);
      return null;
    }
    const text = data.output
      .find((i) => i.type === "message")
      ?.content?.find((p) => p.type === "output_text")
      ?.text?.trim();
    const reject = (why: string) => {
      console.warn("targets brief: output rejected,", why);
      return null;
    };
    if (!text || text.length > 1100) return reject("empty or too long");
    if (/https?:|www\.|[<>]|\b(cure|guarantee[sd]?|proven|clinically)\b/i.test(text)) return reject("banned wording");
    // The briefing must name the leading site, or it is not describing this result.
    const lead = `${r.sites[0].residue}${r.sites[0].site}`;
    if (!text.includes(lead)) return reject(`does not name ${lead}`);
    // Every figure the model writes must already be in the facts it was given.
    const flat = (t: string) => t.replace(/(\d),(\d)/g, "$1$2");
    const allowed: string[] = flat(JSON.stringify(facts(r))).match(/\d+/g) ?? [];
    if ((flat(text).match(/\d+/g) ?? []).some((n) => !allowed.includes(n))) return reject("figure not in the facts");
    return text;
  } catch (e) {
    console.warn("targets brief: request failed,", e instanceof Error ? e.name : "error");
    return null;
  }
}

let memo: { text: Promise<string | null>; expires: number } | null = null;

export async function POST(request: Request) {
  const h = request.headers;
  const host = h.get("host");
  if (
    !host ||
    !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
    h.get("origin") !== "http://" + host ||
    h.get("x-pathoshield-brief") !== "1" ||
    (h.get("content-length") ?? "0") !== "0"
  ) {
    return new Response(null, { status: 403 });
  }
  let report: TargetReport;
  try {
    report = targetReport(loadBundle(), { top: 30 });
  } catch {
    return Response.json({ error: "Model bundle unavailable." }, { status: 503 });
  }
  const key = process.env.OPENAI_API_KEY?.trim() || process.env.api_key?.trim();
  let text: string | null = null;
  if (key) {
    if (!memo || memo.expires < Date.now()) {
      const entry = { text: narrate(report, key), expires: Infinity };
      memo = entry;
      void entry.text.then((t) => {
        if (!t) entry.expires = Date.now() + 60_000;
      });
    }
    text = await memo.text;
  }
  return Response.json(
    text
      ? { source: "openai", model: "gpt-4o-mini", summary: text }
      : { source: "local", summary: localSummary(report) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
