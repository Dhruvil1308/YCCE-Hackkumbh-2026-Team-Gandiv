import { useState, useEffect, useRef, lazy, Suspense } from "react";
import {
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Scan,
  Box,
  Layers2,
  X,
  Rotate3D,
  Focus,
  BookOpen,
  Orbit,
  Bone,
  Hand,
} from "lucide-react";
import {
  type Organ,
  type Topic,
  organEvidence,
  organs,
  organKeys,
} from "../lib/evidence";
import { Icon } from "./common";
import type { LungLayer } from "./anatomy";
const Model = lazy(() => import("./Model"));

// Anchor in the original atlas, then place a label on the left or right rail.
const pins: Record<Organ, [number, number, number, number]> = {
  brain: [0.572, 0.066, 0.764, 0.087],
  nasal: [0.498, 0.17, 0.231, 0.222],
  lungs: [0.655, 0.453, 0.807, 0.379],
  liver: [0.394, 0.667, 0.207, 0.606],
  gut: [0.566, 0.792, 0.79, 0.707],
};
const masks: Record<Organ, string> = {
  lungs:
    "polygon(22% 63%, 24% 46%, 34% 36%, 45% 34%, 50% 43%, 56% 34%, 65% 35%, 75% 46%, 77% 65%, 62% 61%, 38% 61%)",
  brain: "ellipse(14% 5.4% at 50% 6.1%)",
  nasal: "ellipse(4% 3.7% at 50% 15.5%)",
  liver:
    "polygon(30% 67%, 36% 63%, 49% 61%, 59% 62%, 55% 67%, 42% 70%, 31% 74%)",
  gut: "ellipse(18% 10.2% at 50% 81.5%)",
};
type Props = { organ: Organ; select: (organ: Organ) => void };
function Diagram({ organ, select, zoom }: Props & { zoom: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(1.1);
  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setRatio(width / height);
    });
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  const height = Math.min(1.065, ratio * 1.54);
  const width = (height * 2) / 3 / ratio;
  const top = (1 - height) / 2 + 0.068;
  const x = (v: number) => 50 + (v - 0.5) * width * 100;
  const y = (v: number) => (top + height * v) * 100;
  const [cx, cy] = pins[organ];
  return (
    <div className="diagram" ref={ref}>
      <div
        className="figure"
        style={{
          width: width * 100 + "%",
          height: height * 100 + "%",
          top: top * 100 + "%",
          transformOrigin: cx * 100 + "% " + cy * 100 + "%",
          transform: "translateX(-50%) scale(" + zoom + ")",
        }}
      >
        <div className="body-art" />
        {organ !== "lungs" && (
          <div className="body-art neutral" style={{ clipPath: masks.lungs }} />
        )}
        <div
          className={"body-art highlight " + organ}
          style={{ clipPath: masks[organ] }}
        />
        {organKeys.map((key) => (
          <button
            key={key}
            className="organ-region"
            tabIndex={-1}
            aria-label={"Focus " + organs[key].name}
            onClick={() => select(key)}
            style={{ clipPath: masks[key] }}
          />
        ))}
      </div>
      {organKeys.map((key) => {
        if (zoom > 1 && organ !== key) return null;
        const [px, py, lx, ly] = pins[key];
        const left = lx < 0.5,
          active = organ === key;
        const ax = x(cx) + (x(px) - x(cx)) * zoom,
          ay = y(cy) + (y(py) - y(cy)) * zoom,
          bx = lx * 100,
          by = y(ly);
        const knee =
          ax +
          (left ? -1 : 1) *
            Math.min(Math.abs(ay - by) / ratio, Math.abs(bx - ax) * 0.55);
        return (
          <div
            key={key}
            className={
              "callout " +
              (active ? "selected " : "") +
              (left ? "left" : "right")
            }
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <path
                d={`M${ax},${ay} L${knee},${by} H${bx}`}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <button
              className="dot"
              aria-label={"Select " + organs[key].name}
              tabIndex={-1}
              onClick={() => select(key)}
              style={{ left: ax + "%", top: ay + "%" }}
            />
            <button
              aria-pressed={active}
              onClick={() => select(key)}
              className="label"
              style={{ left: bx + "%", top: by + "%" }}
            >
              {organs[key].name}
            </button>
          </div>
        );
      })}
    </div>
  );
}

// A direct picker for the 3D view, so organs can be reached without hunting.
function OrganRail({ organ, select }: Props) {
  return (
    <div className="organ-rail" role="group" aria-label="Select organ">
      {organKeys.map((key) => (
        <button
          key={key}
          aria-label={organs[key].name}
          aria-pressed={organ === key}
          onClick={() => select(key)}
          title={organs[key].name + " · " + organs[key].system}
        >
          <Icon organ={key} />
          <span className="rail-name">{organs[key].name}</span>
        </button>
      ))}
    </div>
  );
}

export default function Atlas({
  organ,
  select,
  sources,
  topic,
  three,
  setThree,
  annotated = false,
}: Props & {
  topic: Topic;
  annotated?: boolean;
  three: boolean;
  setThree: (value: boolean) => void;
  sources?: (organ: Organ) => void;
}) {
  const [trace, replay] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [solo, isolate] = useState(false);
  const [spin, setSpin] = useState(false);
  const [skeleton, setSkeleton] = useState(true);
  const [layer, setLayer] = useState<LungLayer>("Airways");
  useEffect(() => {
    function open3d() {
      if (window.location.hash === "#3d") setThree(true);
    }
    open3d();
    window.addEventListener("hashchange", open3d);
    return () => window.removeEventListener("hashchange", open3d);
  }, [setThree]);
  const inspectLungs = solo && organ === "lungs";
  const [reset, setReset] = useState(0);
  const [full, setFull] = useState(false);
  const panel = useRef<HTMLDialogElement>(null);
  const toggleFull = () => {
    if (full) panel.current?.close();
    else panel.current?.showModal();
    setFull(!full);
  };
  function switchView(on: boolean) {
    if (!on && window.location.hash === "#3d") {
      history.replaceState(history.state, "", "#workspace");
    }
    setThree(on);
    setSkeleton(true);
    setLayer("Airways");
    isolate(false);
    setSpin(false);
    setZoom(1);
  }
  const data = organEvidence(topic, organ);
  const contents = (
    <>
      <div className="panel-heading row">
        <h2>
          <Scan />
          Organ explorer
        </h2>
        <div className="group">
          <div className="seg">
            <button aria-pressed={!three} onClick={() => switchView(false)}>
              <Layers2 /> Atlas
            </button>
            <button aria-pressed={three} onClick={() => switchView(true)}>
              <Box /> 3D
            </button>
          </div>
          <button
            className="square"
            aria-label={full ? "Close full screen" : "Full screen"}
            title={full ? "Close full screen" : "Full screen"}
            onClick={toggleFull}
          >
            {full ? <X /> : <Maximize2 />}
          </button>
        </div>
      </div>
      <div
        className={
          three ? "canvas spatial" + (solo ? " isolated" : "") : "canvas"
        }
      >
        {three ? (
          <Suspense
            fallback={
              <span className="loading-model" role="status">
                <Orbit />
                Loading 3D model…
              </span>
            }
          >
            <Model
              organ={organ}
              trace={annotated ? trace : undefined}
              select={select}
              zoom={zoom}
              reset={reset}
              solo={solo}
              spin={spin}
              skeleton={skeleton}
              layer={inspectLungs ? layer : "Airways"}
              setZoom={setZoom}
            />
          </Suspense>
        ) : (
          <Diagram organ={organ} select={select} zoom={zoom} />
        )}
        {three && <OrganRail organ={organ} select={select} />}
        {(three || zoom !== 1) && (
          <span className="scale-readout" aria-label="Zoom level">
            {Math.round(zoom * 100)}%
          </span>
        )}
        <div className="zoom">
          <button
            className="square"
            title="Zoom in"
            aria-label="Zoom in"
            disabled={zoom >= 2}
            onClick={() => setZoom((v) => Math.min(2, v + 0.25))}
          >
            <Plus />
          </button>
          <button
            className="square"
            title="Zoom out"
            aria-label="Zoom out"
            disabled={zoom <= 0.75}
            onClick={() => setZoom((v) => Math.max(0.75, v - 0.25))}
          >
            <Minus />
          </button>
          {three && (
            <>
              {!solo && (
                <button
                  className="square divide"
                  title={
                    skeleton
                      ? "Hide surrounding anatomy"
                      : "Show surrounding anatomy"
                  }
                  aria-label={
                    skeleton
                      ? "Hide surrounding anatomy"
                      : "Show surrounding anatomy"
                  }
                  aria-pressed={skeleton}
                  onClick={() => setSkeleton((shown) => !shown)}
                >
                  <Bone />
                </button>
              )}
              <button
                className="square"
                aria-pressed={solo}
                title={solo ? "Show whole body" : "Isolate organ"}
                aria-label={solo ? "Show whole body" : "Isolate organ"}
                onClick={() => {
                  isolate(!solo);
                  setZoom(1);
                }}
              >
                <Focus />
              </button>
              <button
                className="square"
                aria-pressed={spin}
                title={spin ? "Stop turntable" : "Start turntable"}
                aria-label={spin ? "Stop turntable" : "Start turntable"}
                onClick={() => setSpin(!spin)}
              >
                {spin ? <Hand /> : <Orbit />}
              </button>
            </>
          )}
          <button
            className="square"
            title="Reset view"
            aria-label="Reset view"
            onClick={() => {
              setZoom(1);
              isolate(false);
              setSpin(false);
              setSkeleton(true);
              setLayer("Airways");
              setReset((v) => v + 1);
            }}
          >
            <RotateCcw />
          </button>
        </div>
        {!three && zoom > 1 && (
          <select
            className="view-select"
            value={organ}
            aria-label="Organ"
            onChange={(e) => select(e.target.value as Organ)}
          >
            {organKeys.map((key) => (
              <option key={key} value={key}>
                {organs[key].name}
              </option>
            ))}
          </select>
        )}
        {three && (
          <span className="hint">
            <Rotate3D /> Drag to rotate
          </span>
        )}
      </div>
      {three && (
        <div className="organ-readout" aria-live="polite">
          <div className="model-description">
            <strong>{data.name}</strong>
            <span className="model-note">
              {annotated ? "Manual selection" : "Illustrative model"}
            </span>
            <small>
              {inspectLungs
                ? {
                    Airways: "Trachea and bronchial tree",
                    Arteries: "Pulmonary arteries",
                    Lobes: "Three right lobes and two left lobes",
                  }[layer]
                : data.parts}
            </small>
          </div>
          {inspectLungs && (
            <div className="lung-layers" role="group" aria-label="Lung detail">
              {(["Lobes", "Airways", "Arteries"] as const).map((choice) => (
                <button
                  key={choice}
                  aria-pressed={layer === choice}
                  onClick={() => setLayer(choice)}
                >
                  {choice}
                </button>
              ))}
            </div>
          )}
          {annotated && (
            <button
              className="link trace-button motion-control"
              onClick={() => replay((value) => value + 1)}
              aria-label="Replay highlight"
            >
              <Scan />
              <span>Replay highlight</span>
            </button>
          )}
          {sources && (
            <button
              className="link"
              aria-label={
                data.sources.length +
                (data.sources.length === 1 ? " source" : " sources")
              }
              onClick={() => sources(organ)}
            >
              <BookOpen />
              <span>
                {data.sources.length}{" "}
                {data.sources.length === 1 ? "source" : "sources"}
              </span>
            </button>
          )}
        </div>
      )}
      {full && (
        <div className="atlas-foot">
          <b>{data.name}</b> {annotated ? data.parts : data.summary}
        </div>
      )}
    </>
  );
  return (
    <>
      <section className="card atlas">{!full && contents}</section>
      <dialog
        aria-label="Organ explorer"
        className="atlas expanded"
        ref={panel}
        onCancel={() => setFull(false)}
      >
        {full && contents}
      </dialog>
    </>
  );
}
