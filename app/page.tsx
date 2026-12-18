"use client";
import { useState, useRef, useEffect } from "react";
import {
  BookOpen,
  LayoutGrid,
  FileText,
  CircleHelp,
  ChevronDown,
  Upload as UploadIcon,
  Download,
  Database,
  Virus,
  ArrowRight,
  ArrowLeft,
  Info,
  Check,
  Dna,
  ShieldCheck,
  GitCompareArrows,
  FileJson,
  FileDown,
  Trash2,
  Activity,
  Layers,
  LockKeyhole,
  MonitorCheck,
  Sun,
  Moon,
} from "lucide-react";
import { organs, type Organ } from "../lib/evidence";
import {
  defaults,
  type Check as FileCheck,
  type Snapshot,
} from "../lib/workspace";
import { pdfReport, jsonReport } from "../lib/report";
import { Icon, Dialog, enter, Evidence } from "./common";
import Atlas from "./Atlas";
import Simulation from "./Simulation";
import Upload from "./Upload";
import Library, { isPanel, pairFor, type Pair, type Panel } from "./Library";
import DemoCheck from "./DemoCheck";

const tabs = [
  { text: "Workspace", icon: LayoutGrid },
  { text: "Evidence library", icon: BookOpen },
  { text: "Reports", icon: FileText },
];
const titles = {
  demo: "Demo check",
  upload: "Upload FASTA",
  help: "Workspace guide",
  team: "Team Gandiv",
  export: "Export report",
  evidence: "Historical evidence",
};
type Modal = keyof typeof titles;

function ThemeSwitch() {
  const [dark, setDark] = useState(true);
  useEffect(() => {
    setDark(document.documentElement.dataset.theme === "dark");
  }, []);
  const name = dark ? "Switch to light theme" : "Switch to dark theme";
  function toggle() {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setDark(!dark);
    try {
      localStorage.setItem("pathoshield.appearance", next);
    } catch {
      /* A private window may disable storage. */
    }
  }
  return (
    <button
      onClick={toggle}
      title={name}
      aria-label={name}
      className="square theme-switch"
    >
      <Sun />
      <Moon />
    </button>
  );
}
function Export({ data, onSave }: { data: Snapshot; onSave: () => void }) {
  const [pdf, choose] = useState(true);
  const [busy, loading] = useState(false);
  const [error, fail] = useState(false);
  async function download() {
    loading(true);
    fail(false);
    try {
      if (pdf) await pdfReport(data);
      else jsonReport(data);
      onSave();
    } catch {
      loading(false);
      fail(true);
    }
  }
  return (
    <>
      <div className="organ-intro">
        <Icon organ={data.organ} />
        <div>
          <h3>{organs[data.organ].name} · SARS-CoV-2</h3>
          <p>Historical evidence with linked sources</p>
        </div>
      </div>
      <div className="report-summary">
        <span>
          <Activity />
          Illustrative response · Day {data.day}
        </span>
        <span>
          <Dna />
          {data.check
            ? (data.check.example ? "Sample" : "FASTA") +
              " · " +
              data.check.records +
              " records checked"
            : "No FASTA check attached"}
        </span>
      </div>
      <div className="formats">
        {[true, false].map((v) => (
          <button
            key={String(v)}
            aria-pressed={pdf === v}
            onClick={() => choose(v)}
          >
            {v ? <FileDown /> : <FileJson />}
            <span>
              {v ? "PDF document" : "JSON data"}
              <small>{v ? "One-page summary" : "All chart values"}</small>
            </span>
            {pdf === v && <Check />}
          </button>
        ))}
      </div>
      <p>
        Report summaries stay in this tab until you reload it. Downloads omit
        file names, headers and sequences.
      </p>
      {error && (
        <p role="alert">Download failed. Retry or choose another format.</p>
      )}
      <button className="btn primary wide" disabled={busy} onClick={download}>
        <Download />
        {busy ? "Preparing…" : pdf ? "Download PDF" : "Download JSON"}
      </button>
    </>
  );
}
export default function Home() {
  const [route, setRoute] = useState<Panel | "workspace" | "reports">(
    "workspace",
  );
  const tab = route === "workspace" ? 0 : route === "reports" ? 2 : 1;
  const [lastPanel, rememberPanel] = useState<Panel>("evidence");
  const [queries, setQueries] = useState({ evidence: "", timeline: "" });
  const [pair, setPair] = useState<Pair | null>(null);
  const [preview, setPreview] = useState<Organ>("lungs");
  const [organ, setOrgan] = useState<Organ>("lungs");
  const [modal, setModal] = useState<Modal | null>(null);
  const [day, change] = useState(7);
  const [settings, update] = useState(defaults);
  const [check, save] = useState<FileCheck | null>(null);
  const [reports, store] = useState<Snapshot[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [toast, notify] = useState("");
  const details = useRef<HTMLDivElement>(null);
  const data = organs[organ];
  useEffect(() => {
    enter(details.current);
  }, [organ, tab]);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => notify(""), 3300);
      return () => clearTimeout(t);
    }
  }, [toast]);
  const close = () => setModal(null);
  function showExport(item?: Snapshot) {
    setSnapshot(
      item ?? {
        day,
        settings,
        organ,
        check,
        created: new Date().toISOString(),
      },
    );
    setModal("export");
  }
  useEffect(() => {
    // Keep only public section names in the URL. Search and file details stay in memory.
    function syncRoute() {
      const hash = window.location.hash.slice(1);
      if (isPanel(hash)) rememberPanel(hash);
      setRoute(isPanel(hash) || hash === "reports" ? hash : "workspace");
    }
    syncRoute();
    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, []);
  useEffect(() => {
    document.title =
      (tab === 0 ? "Research workspace" : tabs[tab].text) + " · PathoShield AI";
  }, [tab]);
  useEffect(() => {
    setModal(null);
    notify("");
  }, [route]);
  function navigate(next: number | Panel) {
    const target =
      typeof next === "number"
        ? (["workspace", lastPanel, "reports"] as const)[next]
        : next;
    // Render the new search field before the asynchronous hashchange event.
    if (isPanel(target)) rememberPanel(target);
    setRoute(target);
    window.location.hash = target;
    window.scrollTo(0, 0);
  }
  function viewSources(key: Organ) {
    setPreview(key);
    setModal("evidence");
  }
  return (
    <>
      <header>
        <div className="wrap bar">
          <button
            className="brand"
            onClick={() => navigate(0)}
            aria-label="PathoShield AI workspace"
          >
            <img width="35" height="39" src="/icon.svg" alt="" />
            PathoShield<span>AI</span>
          </button>
          <nav>
            {tabs.map(({ text, icon: Glyph }, i) => (
              <button
                key={text}
                aria-current={tab === i ? "page" : undefined}
                onClick={() => navigate(i)}
              >
                <Glyph />
                {text}
                {i === 2 && reports.length > 0 && (
                  <small>{reports.length}</small>
                )}
              </button>
            ))}
          </nav>
          <div className="right">
            <button
              className="demo-check"
              title="Demo check"
              aria-label="Demo check"
              onClick={() => setModal("demo")}
            >
              <MonitorCheck />
              <span>Demo check</span>
            </button>
            <ThemeSwitch />
            <button
              className="square"
              title="Workspace guide"
              aria-label="Workspace guide"
              onClick={() => setModal("help")}
            >
              <CircleHelp />
            </button>
            <button
              className="profile"
              aria-label="About Team Gandiv"
              onClick={() => setModal("team")}
            >
              <span>DP</span>
              <ChevronDown />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="top row">
          <div>
            <h1>
              {["Research workspace", "Evidence library", "Reports"][tab]}
            </h1>
            {tab !== 2 ? (
              <div className="metadata">
                <span>
                  <Virus />
                  SARS-CoV-2
                </span>
                <i />
                <span>
                  <Database />
                  Historical evidence
                </span>
              </div>
            ) : (
              <p>Downloads from this session. Reloading clears the list.</p>
            )}
          </div>
          <div
            className={
              tab === 1 ? "group actions return-link" : "group actions"
            }
          >
            {tab === 0 ? (
              <button className="btn" onClick={() => setModal("upload")}>
                {check ? (
                  <>
                    <Check />
                    {check.example ? "Sample" : "FASTA"} checked
                  </>
                ) : (
                  <>
                    <UploadIcon />
                    Upload FASTA
                  </>
                )}
              </button>
            ) : (
              <button className="btn" onClick={() => navigate(0)}>
                <ArrowLeft />
                Workspace
              </button>
            )}
            {tab !== 1 && (
              <button className="btn primary" onClick={() => showExport()}>
                <Download />
                Export report
              </button>
            )}
          </div>
        </div>
        {tab === 0 ? (
          <div className="dashboard">
            <Atlas organ={organ} select={setOrgan} />
            <section className="card insights">
              <div className="row">
                <h2>
                  <Layers />
                  Organ insights
                </h2>
                <button className="link" onClick={() => viewSources(organ)}>
                  View evidence
                  <ArrowRight />
                </button>
              </div>
              <div ref={details} aria-live="polite">
                <div className="organ-intro">
                  <Icon organ={organ} />
                  <div>
                    <h3>{data.name}</h3>
                    <p>{data.system}</p>
                  </div>
                  <span className="badge">
                    <i />
                    Documented
                  </span>
                </div>
                <p>{data.summary}</p>
              </div>
            </section>
            <Simulation
              settings={settings}
              update={update}
              day={day}
              change={change}
            />
          </div>
        ) : isPanel(route) ? (
          <Library
            panel={route}
            show={navigate}
            term={route === "compare" ? "" : queries[route]}
            search={(term) =>
              setQueries((previous) => ({ ...previous, [route]: term }))
            }
            pair={pair ?? pairFor(organ)}
            setPair={setPair}
            open={viewSources}
            explore={(key) => {
              setOrgan(key);
              navigate(0);
            }}
          />
        ) : (
          <section className="card library">
            {reports.length === 0 ? (
              <div className="empty">
                <FileText />
                <h2>No reports yet</h2>
                <p>
                  Export the current workspace to save a PDF or JSON report.
                </p>
                <button className="btn primary" onClick={() => showExport()}>
                  Create report
                </button>
              </div>
            ) : (
              reports.map((s) => (
                <article key={s.created} className="library-row">
                  <Icon organ={s.organ} />
                  <div>
                    <h3>
                      {organs[s.organ].name} · Day {s.day}
                    </h3>
                    <p>
                      {new Date(s.created).toLocaleString()} ·{" "}
                      {s.check ? s.check.records + " records" : "No file"}
                    </p>
                  </div>
                  <div className="group">
                    <button className="btn" onClick={() => showExport(s)}>
                      <Download />
                      Download
                    </button>
                    <button
                      className="square"
                      title="Remove from list"
                      aria-label="Remove from list"
                      onClick={() =>
                        store((prev) =>
                          prev.filter((r) => r.created !== s.created),
                        )
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>
        )}
        <footer className="row">
          <span>
            <Info />
            Research prototype · For educational use only
          </span>
          <button onClick={() => setModal("team")}>
            Team Gandiv <i /> MED-02
          </button>
        </footer>
      </main>
      {modal && (
        <Dialog title={titles[modal]} close={close}>
          {modal === "upload" && (
            <Upload check={check} save={save} close={close} />
          )}
          {modal === "demo" && <DemoCheck />}
          {modal === "team" && (
            <>
              <p>HackKumbh 2026 · MED-02</p>
              <h3>
                Predictive pathogen escape, host-entry and in-body tropism
                simulator
              </h3>
              <p>Dhruvil Prajapati (team lead), Ansh Oza and Mihir Bhavsar</p>
              <div className="notice">
                <Info />
                PathoShield AI is an educational prototype. It displays
                historical observations and illustrative curves without
                predictive scoring or clinical advice.
              </div>
            </>
          )}
          {modal === "help" && (
            <>
              <h3>
                <Layers />
                Explore the atlas
              </h3>
              <p>
                Select a label to view historical COVID-19 observations. In 3D,
                drag to rotate, pinch to zoom and choose Isolate organ for a
                close-up. Click an organ or use the menu. The artwork is
                illustrative.
              </p>
              <h3>
                <Dna />
                Check a FASTA file
              </h3>
              <p>
                Upload or paste text to check headers and lengths. No sequence
                is sent to a server. A file check cannot determine variant
                identity or organ involvement.
              </p>
              <h3>
                <Activity />
                Explore timing
              </h3>
              <p>
                Press play or scrub the timeline. Use the sliders button to
                adjust the timing of the two fictional signals.
              </p>
              <h3>
                <LockKeyhole />
                Local session
              </h3>
              <p>
                Download a report before reloading. External source links need
                internet access.
              </p>
            </>
          )}
          {modal === "evidence" && (
            <>
              <Evidence organ={preview} />
              <div className="notice">
                <ShieldCheck />
                Historical observations apply to study populations. They cannot
                establish tissue targeting from a file.
              </div>
              <button
                className="btn primary wide"
                onClick={() => {
                  setPair(pairFor(preview));
                  navigate("compare");
                }}
              >
                <GitCompareArrows /> Compare organs
              </button>
            </>
          )}
          {modal === "export" && snapshot && (
            <Export
              data={snapshot}
              onSave={() => {
                if (!reports.includes(snapshot)) store([snapshot, ...reports]);
                close();
                notify("Report downloaded");
              }}
            />
          )}
        </Dialog>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check />
          {toast}
        </div>
      )}
    </>
  );
}
