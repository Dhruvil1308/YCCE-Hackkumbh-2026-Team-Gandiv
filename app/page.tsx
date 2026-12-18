"use client";
import { useState, useRef, useEffect } from "react";
import {
  BookOpen,
  LayoutGrid,
  CircleHelp,
  ChevronDown,
  Database,
  Virus,
  ArrowRight,
  ArrowLeft,
  Info,
  ShieldCheck,
  Search,
  ArrowUpRight,
  Layers,
  LockKeyhole,
} from "lucide-react";
import { organs, organKeys, type Organ, timeline } from "../lib/evidence";
import { Icon, Dialog, enter, Evidence } from "./common";
import Atlas from "./Atlas";

const tabs = [
  { text: "Workspace", icon: LayoutGrid },
  { text: "Evidence library", icon: BookOpen },
];
const titles = {
  help: "Workspace guide",
  team: "Team Gandiv",
  evidence: "Historical evidence",
};
type Modal = keyof typeof titles;

function Library({
  open,
  explore,
}: {
  open: (key: Organ) => void;
  explore: (key: Organ) => void;
}) {
  const [term, search] = useState("");
  const [history, toggle] = useState(false);
  const match = (v: string) =>
    v.toLowerCase().includes(term.trim().toLowerCase());
  const list = organKeys.filter((k) =>
    match(
      [
        organs[k].name,
        organs[k].system,
        organs[k].summary,
        ...organs[k].sources.map((v) => v.title + " " + v.publisher),
      ].join(" "),
    ),
  );
  const events = timeline.filter((t) => match(t.slice(0, 3).join(" ")));
  return (
    <section className="card library">
      <div className="row tools">
        <div className="seg">
          <button
            aria-pressed={!history}
            onClick={() => {
              toggle(false);
              search("");
            }}
          >
            Organ evidence
          </button>
          <button
            aria-pressed={history}
            onClick={() => {
              toggle(true);
              search("");
            }}
          >
            Variant timeline
          </button>
        </div>
        <label className="finder">
          <Search />
          <input
            placeholder={
              history ? "Find a variant" : "Search organs or sources"
            }
            type="search"
            aria-label="Search library"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      {history ? (
        <>
          <p>
            Historical WHO designations of selected SARS-CoV-2 variants of
            concern. Dates refer to classification, not first detection.
          </p>
          {events.map(([name, code, date, url]) => (
            <a
              className="source"
              target="_blank"
              rel="noreferrer"
              href={url}
              key={name}
            >
              <Virus />
              <div>
                <small>{date}</small>
                <strong>{name}</strong> · {code}
              </div>
              <span>WHO</span>
              <ArrowUpRight />
            </a>
          ))}
        </>
      ) : (
        list.map((k) => (
          <article className="library-row" key={k}>
            <Icon organ={k} />
            <div>
              <h3>{organs[k].name}</h3>
              <p>{organs[k].summary}</p>
            </div>
            <div className="group">
              <button className="btn" onClick={() => open(k)}>
                Evidence
              </button>
              <button className="link" onClick={() => explore(k)}>
                Explore <ArrowRight />
              </button>
            </div>
          </article>
        ))
      )}
      {!(history ? events : list).length && (
        <div className="empty">
          No matches.{" "}
          <button className="link" onClick={() => search("")}>
            Clear search
          </button>
        </div>
      )}
    </section>
  );
}
export default function Home() {
  const [tab, go] = useState(0);
  const [organ, setOrgan] = useState<Organ>("lungs");
  const [modal, setModal] = useState<Modal | null>(null);
  const details = useRef<HTMLDivElement>(null);
  const data = organs[organ];
  useEffect(() => {
    enter(details.current);
  }, [organ, tab]);
  const close = () => setModal(null);
  function navigate(n: number) {
    go(n);
    window.scrollTo(0, 0);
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
              </button>
            ))}
          </nav>
          <div className="right">
            <span className="local">
              <i />
              Local mode
            </span>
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
            <h1>{["Research workspace", "Evidence library"][tab]}</h1>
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
          </div>
          <div className="group actions">
            {tab === 1 && (
              <button className="btn" onClick={() => navigate(0)}>
                <ArrowLeft />
                Workspace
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
                <button className="link" onClick={() => setModal("evidence")}>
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
            <section className="card">
              <h2>
                <BookOpen /> Research context
              </h2>
              <p style={{ marginBlock: 20 }}>{data.detail}</p>
              {data.sources.map((s) => (
                <a
                  className="source"
                  key={s.url}
                  href={s.url}
                  style={{ marginBottom: 12 }}
                  target="_blank"
                  rel="noreferrer"
                >
                  <div>
                    <small>
                      {s.publisher} · {s.year}
                    </small>
                    {s.title}
                  </div>
                  <ArrowUpRight />
                </a>
              ))}
            </section>
          </div>
        ) : (
          <Library
            open={(key) => {
              setOrgan(key);
              setModal("evidence");
            }}
            explore={(key) => {
              setOrgan(key);
              navigate(0);
            }}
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
        <Dialog title={titles[modal]} close={close}>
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
                drag to rotate the schematic, then click an organ or use the
                menu. The artwork is illustrative.
              </p>
              <h3>
                <LockKeyhole />
                Local session
              </h3>
              <p>External source links need internet access.</p>
            </>
          )}
          {modal === "evidence" && (
            <>
              <Evidence organ={organ} />
              <div className="notice">
                <ShieldCheck />
                Historical observations apply to study populations. They cannot
                establish tissue targeting from a file.
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
