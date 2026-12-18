import { useEffect, useRef, useState } from "react";
import { animate, stagger } from "animejs";
import {
  ArrowLeft,
  Box,
  ChartNoAxesColumn,
  CircleCheck,
  FileText,
  Info,
  RefreshCw,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  X,
} from "lucide-react";
import type { Organ, Topic } from "../lib/evidence";
import type { Check } from "../lib/workspace";
import Atlas from "./Atlas";
import { FormatInput } from "./Upload";

const numbers = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function Lengths({ check, clear }: { check: Check; clear: () => void }) {
  const { total, records, shortest, longest } = check;
  const bars = useRef<HTMLDivElement>(null);
  const [repeat, replay] = useState(0);
  const rows = [
    { name: "Shortest", value: shortest },
    { name: "Average", value: total / records },
    { name: "Longest", value: longest },
  ];
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = animate(bars.current!.querySelectorAll("i"), {
      scaleX: [0, 1],
      duration: 780,
      delay: stagger(110),
      ease: "outCubic",
    });
    return () => {
      animation.revert();
    };
  }, [check, repeat]);
  return (
    <div className="studio-counts">
      <div className="row">
        <span className="group" role="status">
          <CircleCheck />{" "}
          {check.example ? "Synthetic sample" : "Format check passed"}
        </span>
        <button className="link" onClick={clear}>
          <X />
          Clear
        </button>
      </div>
      <dl className="studio-totals">
        <div>
          <dt>Records</dt>
          <dd>{numbers.format(records)}</dd>
        </div>
        <div>
          <dt>Characters</dt>
          <dd>{numbers.format(total)}</dd>
        </div>
      </dl>
      <div className="row">
        <h3>
          <ChartNoAxesColumn /> Record lengths
        </h3>
        <button
          className="square motion-control"
          aria-label="Replay length chart"
          title="Replay length chart"
          onClick={() => replay((n) => n + 1)}
        >
          <RotateCcw />
        </button>
      </div>
      <div className="studio-bars" ref={bars}>
        {rows.map(({ name, value }) => (
          <div key={name}>
            <div className="row">
              <span>{name}</span>
              <strong>{numbers.format(value)}</strong>
            </div>
            <div aria-hidden="true">
              <i style={{ width: (value / longest) * 100 + "%" }} />
            </div>
          </div>
        ))}
      </div>
      <p>
        Lengths count characters per record, including gaps. Each bar is scaled
        to the longest record.
      </p>
      <button className="btn wide" onClick={clear}>
        <RefreshCw /> Check another file
      </button>
    </div>
  );
}

type Props = {
  organ: Organ;
  select: (key: Organ) => void;
  topic: Topic;
  check: Check | null;
  save: (value: Check | null) => void;
  back: () => void;
};

export default function Studio({
  organ,
  select,
  topic,
  check,
  save,
  back,
}: Props) {
  const [three, setThree] = useState(true);
  const panel = useRef<HTMLElement>(null);
  function changeFile(value: Check | null) {
    save(value);
    requestAnimationFrame(() => {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "nearest" });
    });
  }
  return (
    <>
      <header>
        <div className="wrap bar studio-header">
          <button
            className="brand"
            onClick={back}
            aria-label="PathoShield AI workspace"
          >
            <img width="35" height="39" src="/icon.svg" alt="" />
            PathoShield<span>AI</span>
          </button>
          <button className="btn" onClick={back}>
            <ArrowLeft />
            Workspace
          </button>
        </div>
      </header>
      <main className="wrap studio">
        <div className="top row">
          <div>
            <h1>3D anatomy studio</h1>
            <p>
              Select an organ to trace its location. Drag the model to see it
              from another angle.
            </p>
          </div>
          <span className="studio-privacy group">
            <ShieldCheck /> Local file check
          </span>
        </div>
        <div className="studio-grid">
          <Atlas
            organ={organ}
            select={select}
            three={three}
            setThree={setThree}
            topic={topic}
            annotated
          />
          <aside className="studio-side">
            <section
              className="card studio-file"
              aria-label="FASTA file overview"
              ref={panel}
              tabIndex={-1}
            >
              <h2>
                <FileText />
                {check ? "FASTA overview" : "Upload FASTA"}
              </h2>
              {check ? (
                <Lengths check={check} clear={() => changeFile(null)} />
              ) : (
                <FormatInput save={changeFile} />
              )}
            </section>
            <section className="card studio-about">
              <h2>
                <ScanLine /> Reading the view
              </h2>
              <p>
                The purple highlight marks your selection. File contents never
                change the model. This viewer cannot predict infection or which
                organ is affected first.
              </p>
            </section>
          </aside>
        </div>
        <footer className="row">
          <span>
            <Info /> Educational anatomy
          </span>
          <span>
            <Box /> BodyParts3D · DBCLS
          </span>
        </footer>
      </main>
    </>
  );
}
