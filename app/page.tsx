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
  ArrowRight,
  ArrowLeft,
  Info,
  Check,
  Dna,
  ShieldCheck,
  GitCompareArrows,
  Undo2,
  X,
  Activity,
  Layers,
  LockKeyhole,
  MonitorCheck,
  Sun,
  Moon,
} from "lucide-react";
import { organEvidence, topics, type Topic, type Organ } from "../lib/evidence";
import { Concepts, ConceptTabs, TopicHistory, TopicSelector } from "./Study";
import {
  defaults,
  type Check as FileCheck,
  type Snapshot,
} from "../lib/workspace";
import { Export, Reports, type Report } from "./Reports";
import {
  allowReports,
  keepsReports,
  loadReports,
  saveReports,
} from "../lib/storage";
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
  topics: "Choose historical evidence",
  concepts: "Explore three concepts",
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
type Feedback = { message: string; undo?: () => void; route: string };

export default function Home() {
  const [route, setRoute] = useState<Panel | "workspace" | "reports">(
    "workspace",
  );
  const tab = route === "workspace" ? 0 : route === "reports" ? 2 : 1;
  const [lastPanel, rememberPanel] = useState<Panel>("evidence");
  const [queries, setQueries] = useState({ evidence: "", timeline: "" });
  const [datasetYear, setDatasetYear] = useState("");
  const [pair, setPair] = useState<Pair | null>(null);
  const [preview, setPreview] = useState<Organ>("lungs");
  const [organ, setOrgan] = useState<Organ>("lungs");
  const [topic, setTopic] = useState<Topic>("flu");
  const [concept, setConcept] = useState<number | null>(null);
  const [three, setThree] = useState(false);
  const [modal, setModal] = useState<Modal | null>(null);
  const [day, change] = useState(7);
  const [settings, update] = useState(defaults);
  const [check, save] = useState<FileCheck | null>(null);
  const [reports, store] = useState<Report[]>([]);
  const [kept, setKept] = useState(false);
  const [snapshot, setSnapshot] = useState<Report | null>(null);
  const [toast, notify] = useState<Feedback | null>(null);
  const details = useRef<HTMLDivElement>(null);
  const data = organEvidence(topic, organ);
  const archive = route === "dataset" || route === "timeline";
  function chooseTopic(next: Topic) {
    setTopic(next);
    setOrgan(topics[next].focus);
    setPair(null);
    setQueries((previous) => ({ ...previous, evidence: "" }));
  }
  function explore3d() {
    close();
    if (tab !== 0) navigate(0);
    setThree(true);
    requestAnimationFrame(() =>
      document
        .querySelector(".card.atlas")
        ?.scrollIntoView({ block: "nearest" }),
    );
  }
  useEffect(() => {
    enter(details.current);
  }, [organ, tab, topic]);
  useEffect(() => {
    if (toast && toast.route !== route) {
      notify(null);
    } else if (toast && !toast.undo) {
      const t = setTimeout(() => notify(null), 3000);
      return () => clearTimeout(t);
    }
  }, [toast, route]);
  const close = () => setModal(null);
  function showExport(item?: Report) {
    notify(null);
    setSnapshot(
      item ?? {
        data: {
          topic,
          concept,
          three,
          day,
          settings,
          organ,
          check,
          created: new Date().toISOString(),
        },
        format: "PDF",
      },
    );
    setModal("export");
  }
  function restore(s: Omit<Snapshot, "created">) {
    setTopic(s.topic);
    setConcept(s.concept);
    setThree(s.three);
    setOrgan(s.organ);
    change(s.day);
    update(s.settings);
    save(s.check);
  }
  function reopen(s: Snapshot) {
    const previous = { day, settings, organ, check, topic, concept, three };
    restore(s);
    navigate(0);
    notify({
      message: "Workspace reopened",
      route: "workspace",
      undo: () => restore(previous),
    });
  }
  function remove(entry: Report) {
    store(reports.filter((item) => item !== entry));
    notify({
      message: "Report removed",
      route: "reports",
      undo: () => store(reports),
    });
  }
  function clearReports() {
    const previous = reports;
    store([]);
    notify({
      message: previous.length + " reports removed",
      route: "reports",
      undo: () => store(previous),
    });
  }
  // Reports reach this browser's storage only after an explicit opt-in, and
  // withdrawing it erases the stored copy without touching the open session.
  useEffect(() => {
    if (keepsReports()) {
      setKept(true);
      const saved = loadReports();
      if (saved.length) store(saved);
    }
  }, []);
  useEffect(() => {
    if (kept) saveReports(reports);
  }, [kept, reports]);
  function keepOnDevice() {
    if (!allowReports(true)) {
      notify({
        message: "This browser blocks local storage",
        route: "reports",
      });
      return;
    }
    setKept(true);
    notify({
      message: "Reports will be kept on this device",
      route: "reports",
    });
  }
  function stopKeeping() {
    allowReports(false);
    setKept(false);
    notify({ message: "Saved reports erased", route: "reports" });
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
              archive ? (
                <div className="metadata">
                  <span>
                    <Database />
                    COVID-19 archive · Separate historical dataset
                  </span>
                </div>
              ) : (
                <div className="topic-row">
                  <TopicSelector topic={topic} choose={chooseTopic} />
                  <button
                    className="link history-link"
                    onClick={() => setModal("topics")}
                  >
                    <BookOpen />
                    Public health history
                  </button>
                </div>
              )
            ) : (
              <p>
                {kept
                  ? "Reports are kept in this browser until you erase them."
                  : "Reopen workspace reports in this tab until you reload it."}
              </p>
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
            <Atlas
              key={topic}
              topic={topic}
              organ={organ}
              select={setOrgan}
              sources={viewSources}
              three={three}
              setThree={setThree}
            />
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
                  <span
                    className={data.documented ? "badge" : "badge orientation"}
                  >
                    <i />
                    {data.documented ? "Documented" : "Anatomy only"}
                  </span>
                </div>
                <p>{data.summary}</p>
              </div>
              <ConceptTabs
                index={concept ?? -1}
                read={(i) => {
                  setConcept(i);
                  setModal("concepts");
                }}
              />
            </section>
            <Simulation
              paused={modal !== null}
              settings={settings}
              update={update}
              day={day}
              change={change}
            />
          </div>
        ) : isPanel(route) ? (
          <Library
            topic={topic}
            panel={route}
            datasetYear={datasetYear}
            setDatasetYear={setDatasetYear}
            show={navigate}
            term={
              route === "compare" || route === "dataset" ? "" : queries[route]
            }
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
          <Reports
            reports={reports}
            kept={kept}
            create={() => showExport()}
            download={showExport}
            remove={remove}
            clear={clearReports}
            reopen={reopen}
            allow={keepOnDevice}
            stop={stopKeeping}
          />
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
        <Dialog title={titles[modal]} close={close} large={modal === "demo"}>
          {modal === "upload" && (
            <Upload
              check={check}
              save={save}
              close={close}
              next={() => setModal("topics")}
            />
          )}
          {modal === "topics" && (
            <TopicHistory
              topic={topic}
              choose={chooseTopic}
              next={() => {
                setConcept(0);
                setModal("concepts");
              }}
            />
          )}
          {modal === "concepts" && (
            <Concepts
              index={concept ?? 0}
              read={setConcept}
              explore={explore3d}
            />
          )}
          {modal === "demo" && <DemoCheck initialYear={datasetYear} />}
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
                predictive scoring or clinical advice. It does not meet the
                MED-02 scoring requirements.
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
                Choose influenza or hepatitis B to read the linked CDC overview.
                The variant timeline and weekly dataset are a separate COVID-19
                archive. In 3D, drag to rotate, pinch to zoom and choose Isolate
                organ for a close-up. Click an organ or use the menu. The
                artwork is illustrative.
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
              <Evidence topic={topic} organ={preview} />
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
              report={snapshot}
              kept={kept}
              onSave={(entry) => {
                store((previous) => [
                  entry,
                  ...previous.filter((item) => item.data !== entry.data),
                ]);
                close();
                notify({ message: entry.format + " download started", route });
              }}
            />
          )}
        </Dialog>
      )}
      {toast && toast.route === route && (
        <div className="toast" role="status">
          <Check />
          {toast.message}
          {toast.undo && (
            <>
              <button
                className="undo"
                onClick={() => {
                  toast.undo?.();
                  notify(null);
                }}
              >
                <Undo2 />
                Undo
              </button>
              <button aria-label="Dismiss" onClick={() => notify(null)}>
                <X />
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
