import { useEffect, useState } from "react";
import {
  Box,
  CheckCircle2,
  CircleAlert,
  Dna,
  Database,
  FileText,
  FileJson,
  Download,
  Images,
  LoaderCircle,
  RefreshCw,
  GitCommitHorizontal,
  ShieldCheck,
  LockKeyhole,
  Cpu,
  Copy,
  TerminalSquare,
  WifiOff,
} from "lucide-react";
import { reportingYears, type WeeklyData } from "../lib/weekly";
import {
  verifyWeeks,
  type BuildInfo,
  type VerificationRun,
  type VerifiedDataset,
} from "../lib/reproducibility";
import {
  collectRuntime,
  offlineSummary,
  runtimeSummary,
  type RuntimeFacts,
} from "../lib/runtime";
import { createPdf, downloadJson } from "../lib/report";
import {
  verificationPdf,
  verificationReport,
} from "../lib/verification-report";
import { sample, inspectFasta, defaults } from "../lib/workspace";

const build: BuildInfo = JSON.parse(process.env.PATHOSHIELD_BUILD!);

async function verifyDatabase(year: string) {
  const options = {
    cache: "no-store" as const,
    signal: AbortSignal.timeout(11000),
  };
  async function read(url: string) {
    const response = await fetch(url, options);
    if (!response.ok) throw Error("Could not load public data");
    return response;
  }
  async function query(path: string): Promise<WeeklyData> {
    return (await read(path)).json();
  }
  const [all, filtered, bytes] = await Promise.all([
    query("/api/weekly"),
    year ? query("/api/weekly?year=" + year) : undefined,
    read("/india-weekly.csv").then((file) => file.arrayBuffer()),
  ]);
  return verifyWeeks(build, year, bytes, all, filtered);
}

const checks = [
  {
    name: "SQLite database",
    icon: Database,
    pass: "All weekly dates and counts match the WHO CSV.",
    fail: "Database check failed. Try npm run db:setup or re-extract the ZIP.",
    run: verifyDatabase,
  },
  {
    name: "Atlas and thumbnails",
    icon: Images,
    pass: "All three illustrations loaded.",
    fail: "Re-extract the ZIP and check the site folder.",
    run: async () => {
      await Promise.all(
        ["/atlas.png", "/atlas-dark.png", "/organ-icons.png"].map(
          async (src) => {
            const image = new Image();
            image.src = src;
            await image.decode();
          },
        ),
      );
      return true;
    },
  },
  {
    name: "3D graphics",
    icon: Box,
    pass: "WebGL 2 and the model viewer loaded.",
    fail: "Use the illustrated Atlas or try a WebGL 2 browser.",
    run: async () => {
      await import("./Model");
      const gl = document.createElement("canvas").getContext("webgl2");
      if (!gl) return false;
      try {
        gl.clearColor(1, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const bytes = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        return (
          !gl.isContextLost() &&
          bytes[0] === 255 &&
          bytes[1] === 0 &&
          bytes[2] === 0
        );
      } finally {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    },
  },
  {
    name: "FASTA file check",
    icon: Dna,
    pass: "A synthetic file passed the format check.",
    fail: "Check local file support or use the command-line check.",
    run: async () => {
      const file = new File([sample], "example.fa");
      const result = inspectFasta(await file.text());
      return result.records === 2 && result.total === 28;
    },
  },
  {
    name: "PDF generation",
    icon: FileText,
    pass: "A one-page test report was created in memory.",
    fail: "Try exporting JSON instead.",
    run: async () => {
      const doc = await createPdf({
        topic: "flu",
        three: false,
        concept: null,
        day: 7,
        settings: defaults,
        organ: "lungs",
        created: new Date().toISOString(),
        check: null,
      });
      const bytes = doc.output("arraybuffer");
      return (
        doc.getNumberOfPages() === 1 &&
        new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-"
      );
    },
  },
];

type Outcome = boolean | VerifiedDataset;

async function runCheck(check: (typeof checks)[number], year: string) {
  let timer: number | undefined;
  const start = performance.now();
  let value: Outcome = false;
  let failure = check.fail;
  try {
    value = await Promise.race([
      check.run(year),
      new Promise<boolean>((resolve) => {
        timer = window.setTimeout(() => {
          failure = "Timed out after 12 seconds. Run again.";
          resolve(false);
        }, 12000);
      }),
    ]);
  } catch {
    if (check.run === verifyDatabase && !crypto.subtle)
      failure = "Open the app on localhost or HTTPS to verify SHA-256.";
  } finally {
    window.clearTimeout(timer);
  }
  return {
    result: {
      name: check.name,
      passed: Boolean(value),
      detail: value ? check.pass : failure,
      elapsedMs: Math.round(performance.now() - start),
    },
    dataset: typeof value === "object" ? value : null,
  };
}

function SourcePanel({
  data,
  year,
  choose,
  done,
  busy,
}: {
  data: VerifiedDataset | null;
  year: string;
  choose: (year: string) => void;
  done: boolean;
  busy: boolean;
}) {
  return (
    <aside className="run-source" aria-label="Reproducibility">
      <h3>
        <ShieldCheck />
        Reproducibility
      </h3>
      <label className="row">
        Report period
        <select
          disabled={busy}
          value={year}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All years</option>
          {reportingYears.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </label>
      <div className="run-summary">
        <strong>WHO · COVID-19 · India</strong>
        {data ? (
          <>
            <small>
              {data.firstDate} to {data.lastDate}
            </small>
            <dl>
              <dt>Weeks</dt>
              <dd>
                {data.weeks} of {data.totalWeeks}
              </dd>
              <dt>Reported cases</dt>
              <dd>{data.cases.toLocaleString("en-US")}</dd>
              <dt>Reported deaths</dt>
              <dd>{data.deaths.toLocaleString("en-US")}</dd>
            </dl>
          </>
        ) : (
          <small>
            {done
              ? "Totals withheld. Check the source and database."
              : "Verifying the weekly records…"}
          </small>
        )}
      </div>
      <div className="run-version">
        <span>App v{build.version}</span>
        {data && <span>{data.driver}</span>}
      </div>
      <details>
        <summary>
          <GitCommitHorizontal />
          {build.commit
            ? build.commit.slice(0, 9) + " · " + build.tree
            : "Revision unavailable"}
        </summary>
        <small>Build commit</small>
        <code>{build.commit ?? "Unavailable"}</code>
        <small>
          Build CSV · {build.csvBytes.toLocaleString("en-US")} bytes · SHA-256
        </small>
        <code>{build.csvSha256}</code>
        <small>Built with Node.js {build.buildNode}</small>
      </details>
    </aside>
  );
}

const command =
  build.target === "portable"
    ? "node start.mjs --open"
    : "npm ci && npm run demo";

function Environment({
  facts,
  build: info,
}: {
  facts: RuntimeFacts;
  build: BuildInfo;
}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  const local = facts.requests.otherOrigins === 0;
  return (
    <section className="environment" aria-label="Runtime">
      <h3>
        <Cpu />
        Runtime
        <span>{runtimeSummary(facts)}</span>
      </h3>
      <dl>
        <div>
          <dt>Graphics</dt>
          <dd>{facts.graphics ?? "Not reported"}</dd>
        </div>
        <div>
          <dt>Viewport</dt>
          <dd>
            {facts.viewport} at {facts.pixelRatio}x
          </dd>
        </div>
        <div>
          <dt>Page weight</dt>
          <dd>
            {facts.transferredBytes
              ? Math.round(facts.transferredBytes / 1024) + " KiB transferred"
              : "Served from cache"}
            {facts.heapMb !== null && " · " + facts.heapMb + " MiB heap"}
          </dd>
        </div>
        <div>
          <dt>Dataset</dt>
          <dd>
            {info.csvBytes.toLocaleString("en-US")} bytes · SHA-256{" "}
            {info.csvSha256.slice(0, 12)}…
          </dd>
        </div>
      </dl>
      <p className={local ? "locality local" : "locality"}>
        <WifiOff />
        {offlineSummary(facts)}
      </p>
      <div className="repeat">
        <TerminalSquare />
        <code>{command}</code>
        <button className="btn" onClick={copy}>
          <Copy />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </section>
  );
}

export default function DemoCheck({ initialYear }: { initialYear: string }) {
  const [year, setYear] = useState(initialYear);
  const [run, setRun] = useState<VerificationRun | null>(null);
  const [iteration, recheck] = useState(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function download(format: "pdf" | "json") {
    if (!run || busy) return;
    setBusy(true);
    setError(false);
    try {
      const report = verificationReport(run);
      const timestamp = run.completedAt.replace(/[:.]/g, "-");
      const name =
        "PathoShield-verification-" + (run.year || "all") + "-" + timestamp;
      if (format === "json") downloadJson(report, name + ".json");
      else {
        const pdf = await verificationPdf(report);
        await pdf.save(name + ".pdf", { returnPromise: true });
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const start = performance.now();
    Promise.all(checks.map((check) => runCheck(check, year))).then(
      (outcomes) => {
        if (cancelled) return;
        setRun({
          year,
          build,
          runtime: collectRuntime(),
          completedAt: new Date().toISOString(),
          elapsedMs: Math.round(performance.now() - start),
          checks: outcomes.map((o) => o.result),
          dataset: outcomes.find((o) => o.dataset)?.dataset ?? null,
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [iteration, year]);

  function restart(next: string) {
    setError(false);
    setRun(null);
    setYear(next);
    recheck((v) => v + 1);
  }

  const count = run?.checks.filter((c) => c.passed).length ?? 0;
  return (
    <div className="verification">
      <div
        role="status"
        className={
          "readiness " +
          (run ? (count === checks.length ? "ready" : "attention") : "")
        }
      >
        <b>
          {count} / {checks.length}
        </b>
        <div>
          <strong>
            {!run
              ? "Checking this browser…"
              : count === checks.length
                ? "All local checks passed"
                : "Review the items below"}
          </strong>
          <small>
            {run ? (
              <>
                <time dateTime={run.completedAt}>
                  {run.completedAt.slice(0, 19).replace("T", " ")} UTC
                </time>{" "}
                · {run.elapsedMs} ms elapsed
              </>
            ) : (
              "Running five checks in parallel"
            )}
          </small>
        </div>
      </div>
      <div className="run-grid">
        <div className="diagnostics">
          {checks.map(({ icon: Glyph, name }, i) => {
            const result = run?.checks[i];
            return (
              <div key={name}>
                <Glyph />
                <div>
                  <strong>{name}</strong>
                  {result && (
                    <span className="run-time">{result.elapsedMs} ms</span>
                  )}
                  <small>{result?.detail ?? "Checking…"}</small>
                </div>
                {!result ? (
                  <LoaderCircle className="spin" />
                ) : result.passed ? (
                  <CheckCircle2 aria-label="Passed" className="passed" />
                ) : (
                  <CircleAlert aria-label="Needs review" className="failed" />
                )}
              </div>
            );
          })}
        </div>
        <SourcePanel
          year={year}
          choose={restart}
          data={run?.dataset ?? null}
          done={!!run}
          busy={busy}
        />
      </div>
      {run && <Environment facts={run.runtime} build={build} />}
      <div className="notice">
        <LockKeyhole />
        Only public records and a synthetic sample are checked. Your uploads
        stay private. These results measure software readiness only.
      </div>
      {error && (
        <p role="alert">
          Could not save the report. Retry or choose the other format.
        </p>
      )}
      <div
        className="run-actions"
        role="group"
        aria-label="Verification report"
      >
        <button
          disabled={!run || busy}
          className="btn"
          onClick={() => restart(year)}
        >
          <RefreshCw />
          Run again
        </button>
        <button
          className="btn"
          disabled={!run || busy}
          onClick={() => download("json")}
        >
          <FileJson /> Download JSON
        </button>
        <button
          className="btn primary"
          disabled={!run || busy}
          onClick={() => download("pdf")}
        >
          <Download /> {busy ? "Preparing…" : "Download PDF"}
        </button>
      </div>
    </div>
  );
}
