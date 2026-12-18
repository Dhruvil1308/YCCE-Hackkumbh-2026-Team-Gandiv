import { organs, topics, concepts, topicKeys } from "./evidence.ts";
import { days, limits, type Check, type Snapshot } from "./workspace.ts";

export type Report = { data: Snapshot; format: "PDF" | "JSON" };

export const consentKey = "pathoshield.reports.consent";
export const storeKey = "pathoshield.reports";
// Enough for a demo session, small enough to stay well inside the quota.
export const keepLimit = 24;

// A private window, a blocked origin or a full disk must never break the app.
function shelf() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const whole = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max;

// undefined means the stored value was not a format check at all.
function readCheck(value: unknown): Check | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return undefined;
  const c = value as Record<string, unknown>;
  if (
    !whole(c.records, 1, 1e9) ||
    !whole(c.total, 1, 1e12) ||
    !whole(c.shortest, 1, 1e12) ||
    !whole(c.longest, 1, 1e12) ||
    typeof c.example !== "boolean" ||
    (c.shortest as number) > (c.longest as number) ||
    (c.longest as number) > (c.total as number)
  )
    return undefined;
  return {
    records: c.records as number,
    total: c.total as number,
    shortest: c.shortest as number,
    longest: c.longest as number,
    example: c.example,
  };
}

// Anything can end up in local storage, so a stored report is re-checked
// against the same ranges the controls allow before it reaches the UI.
export function readReport(value: unknown): Report | null {
  if (!value || typeof value !== "object") return null;
  const { data, format } = value as { data?: unknown; format?: unknown };
  if (format !== "PDF" && format !== "JSON") return null;
  if (!data || typeof data !== "object") return null;
  const s = data as Record<string, unknown>;
  const settings = s.settings as Record<string, unknown> | undefined;
  if (
    typeof s.organ !== "string" ||
    !Object.hasOwn(organs, s.organ) ||
    typeof s.created !== "string" ||
    Number.isNaN(Date.parse(s.created)) ||
    !whole(s.day, 0, days) ||
    !settings ||
    !whole(settings.peak, ...limits.peak) ||
    !whole(settings.delay, ...limits.delay)
  )
    return null;
  const check = readCheck(s.check);
  if (check === undefined) return null;
  // Reports saved before the topic selector shipped carry neither a topic nor
  // a concept. Those are still readable, so fall back rather than discard a
  // user's stored report.
  const topic = (
    typeof s.topic === "string" && Object.hasOwn(topics, s.topic)
      ? s.topic
      : topicKeys[0]
  ) as Snapshot["topic"];
  const concept =
    whole(s.concept, 0, concepts.length - 1) ? (s.concept as number) : null;
  return {
    format,
    data: {
      organ: s.organ as Snapshot["organ"],
      topic,
      three: s.three === true,
      concept,
      created: s.created,
      day: s.day as number,
      settings: {
        peak: settings.peak as number,
        delay: settings.delay as number,
      },
      check,
    },
  };
}

export function loadReports(): Report[] {
  const raw = shelf()?.getItem(storeKey);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(readReport)
      .filter((report): report is Report => report !== null)
      .slice(0, keepLimit);
  } catch {
    return [];
  }
}

export function saveReports(reports: Report[]) {
  try {
    shelf()?.setItem(storeKey, JSON.stringify(reports.slice(0, keepLimit)));
    return true;
  } catch {
    // Quota exceeded or storage blocked: the session list still works.
    return false;
  }
}

export function keepsReports() {
  try {
    return shelf()?.getItem(consentKey) === "granted";
  } catch {
    return false;
  }
}

// Withdrawing consent erases the stored copy in the same step.
export function allowReports(on: boolean) {
  try {
    const box = shelf();
    if (!box) return false;
    if (on) box.setItem(consentKey, "granted");
    else {
      box.removeItem(storeKey);
      box.removeItem(consentKey);
    }
    return true;
  } catch {
    return false;
  }
}
