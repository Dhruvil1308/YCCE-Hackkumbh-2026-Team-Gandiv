import { useEffect, useState } from "react";
import {
  Box,
  CheckCircle2,
  CircleAlert,
  Dna,
  Database,
  FileText,
  Images,
  LoaderCircle,
  RefreshCw,
  LockKeyhole,
} from "lucide-react";
import { snapshotId, type WeeklyData } from "../lib/weekly";
import { createPdf } from "../lib/report";
import { sample, inspectFasta, defaults } from "../lib/workspace";

async function verifyDatabase() {
  const options = {
    cache: "no-store" as const,
    signal: AbortSignal.timeout(11000),
  };
  const [api, file] = await Promise.all([
    fetch("/api/weekly", options),
    fetch("/india-weekly.csv", options),
  ]);
  if (!api.ok || !file.ok) return false;
  const snapshot: WeeklyData = await api.json();
  const bytes = await file.arrayBuffer();
  // Web Crypto is available on localhost. For plain HTTP on a LAN, still
  // compare the displayed values row by row.
  if (crypto.subtle) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    const hex = Array.from(new Uint8Array(hash), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    if (hex !== snapshot.sha256) return false;
  }
  const rows = new TextDecoder()
    .decode(bytes)
    .trimEnd()
    .split(/\r?\n/)
    .slice(1);
  if (
    !rows.length ||
    snapshot.id !== snapshotId ||
    snapshot.weekCount !== rows.length ||
    snapshot.weeks.length !== rows.length
  )
    return false;
  return rows.every((row, i) => {
    const [date, code, country, region, cases, , deaths] = row.split(",");
    const week = snapshot.weeks[i];
    return (
      code === snapshot.countryCode &&
      country === snapshot.country &&
      region === snapshot.region &&
      date === week.date &&
      cases === String(week.cases) &&
      deaths === String(week.deaths)
    );
  });
}

const checks = [
  {
    name: "SQLite database",
    icon: Database,
    pass: "All weekly dates and counts match the WHO CSV.",
    fail: "Database check failed. Run npm run db:setup or re-extract the ZIP.",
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
async function verify(run: () => Promise<boolean>) {
  let timer: number | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<boolean>((resolve) => {
        timer = window.setTimeout(() => resolve(false), 12000);
      }),
    ]);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}
export default function DemoCheck() {
  const [results, setResults] = useState<(boolean | undefined)[]>([]);
  const [iteration, recheck] = useState(0);
  useEffect(() => {
    let cancelled = false;
    checks.forEach(async ({ run }, i) => {
      const passed = await verify(run);
      if (!cancelled)
        setResults((old) => {
          const next = old.slice();
          next[i] = passed;
          return next;
        });
    });
    return () => {
      cancelled = true;
    };
  }, [iteration]);
  const done = checks.every((_, i) => results[i] !== undefined);
  const count = results.filter(Boolean).length;
  return (
    <>
      <div
        role="status"
        className={
          "readiness " +
          (done ? (count === checks.length ? "ready" : "attention") : "")
        }
      >
        <b>
          {count} / {checks.length}
        </b>
        <div>
          <strong>
            {!done
              ? "Checking this browser…"
              : count === checks.length
                ? "All local checks passed"
                : "Review the items below"}
          </strong>
          <small>These checks cover the demo on this device.</small>
        </div>
      </div>
      <div className="diagnostics">
        {checks.map(({ icon: Glyph, name, pass, fail }, i) => (
          <div key={name}>
            <Glyph />
            <div>
              <strong>{name}</strong>
              <small>
                {results[i] === undefined
                  ? "Checking…"
                  : results[i]
                    ? pass
                    : fail}
              </small>
            </div>
            {results[i] === undefined ? (
              <LoaderCircle className="spin" />
            ) : results[i] ? (
              <CheckCircle2 aria-label="Passed" className="passed" />
            ) : (
              <CircleAlert aria-label="Needs review" className="failed" />
            )}
          </div>
        ))}
      </div>
      <div className="notice">
        <LockKeyhole />
        Checks use the public dataset and sample data. Your file, timeline and
        reports stay unchanged. External citations need internet access.
      </div>
      <button
        disabled={!done}
        className="btn primary"
        onClick={() => {
          setResults([]);
          recheck((v) => v + 1);
        }}
      >
        <RefreshCw />
        Run again
      </button>
    </>
  );
}
