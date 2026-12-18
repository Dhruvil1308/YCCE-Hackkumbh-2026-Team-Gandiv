// Facts about the machine and browser the demo actually ran on, read from
// standard web APIs at the moment the checks finish. Everything is optional:
// a browser that withholds a value reports null rather than a guess.
export type RuntimeFacts = {
  browser: string;
  platform: string;
  cores: number | null;
  memoryGb: number | null;
  graphics: string | null;
  viewport: string;
  pixelRatio: number;
  coldStartMs: number | null;
  transferredBytes: number | null;
  requests: { total: number; otherOrigins: number };
  online: boolean;
  heapMb: number | null;
};

type Brand = { brand: string; version: string };
type Hints = { brands?: Brand[]; platform?: string };
type Extras = {
  userAgentData?: Hints;
  deviceMemory?: number;
  hardwareConcurrency?: number;
};

function browser(agent: Navigator & Extras) {
  const brands = agent.userAgentData?.brands?.filter(
    (b) => !/not.*a.*brand/i.test(b.brand),
  );
  // Chromium lists Chrome after its engine entry, so prefer the last brand.
  const named = brands?.at(-1);
  if (named) return named.brand + " " + named.version;
  const match = /(Firefox|Edg|Chrome|Safari)\/(\d+)/.exec(agent.userAgent);
  if (!match) return "Unknown browser";
  return (match[1] === "Edg" ? "Edge" : match[1]) + " " + match[2];
}

// The renderer string names the GPU the 3D view would use.
function graphics(): string | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return null;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info
      ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    return typeof name === "string" && name ? name : null;
  } catch {
    return null;
  } finally {
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

const round = (value: number, places = 0) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

export function collectRuntime(): RuntimeFacts {
  const agent = navigator as Navigator & Extras;
  const [entry] = performance.getEntriesByType(
    "navigation",
  ) as PerformanceNavigationTiming[];
  const resources = performance.getEntriesByType(
    "resource",
  ) as PerformanceResourceTiming[];
  let otherOrigins = 0,
    transferred = entry?.transferSize ?? 0;
  for (const resource of resources) {
    transferred += resource.transferSize ?? 0;
    try {
      if (new URL(resource.name).origin !== location.origin) otherOrigins++;
    } catch {
      // A blob: or data: entry has no origin to compare and is never external.
    }
  }
  const finished = entry?.loadEventEnd || entry?.domContentLoadedEventEnd || 0;
  const heap = (
    performance as Performance & { memory?: { usedJSHeapSize: number } }
  ).memory?.usedJSHeapSize;
  return {
    browser: browser(agent),
    platform: agent.userAgentData?.platform || agent.platform || "Unknown",
    cores: agent.hardwareConcurrency ?? null,
    memoryGb: agent.deviceMemory ?? null,
    graphics: graphics(),
    viewport: innerWidth + " x " + innerHeight,
    pixelRatio: round(devicePixelRatio, 2),
    coldStartMs: finished > 0 ? Math.round(finished) : null,
    transferredBytes: transferred > 0 ? transferred : null,
    requests: { total: resources.length, otherOrigins },
    online: navigator.onLine,
    heapMb: heap ? round(heap / 1048576, 1) : null,
  };
}

// One sentence a judge can read without expanding anything.
export function runtimeSummary(facts: RuntimeFacts) {
  const parts = [facts.browser + " on " + facts.platform];
  if (facts.cores) parts.push(facts.cores + " logical cores");
  if (facts.memoryGb) parts.push(facts.memoryGb + " GB memory reported");
  if (facts.coldStartMs !== null) parts.push(facts.coldStartMs + " ms to load");
  return parts.join("   /   ");
}

export function offlineSummary(facts: RuntimeFacts) {
  const { total, otherOrigins } = facts.requests;
  return otherOrigins === 0
    ? "All " +
        total +
        " resources came from this origin. No other origin was contacted."
    : otherOrigins +
        " of " +
        total +
        " resources came from another origin. The demo is not fully local.";
}
