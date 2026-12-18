import {
  Activity,
  SlidersHorizontal,
  Play,
  Pause,
  RotateCcw,
  ChevronDown,
  Info,
  GitCompareArrows,
  Download,
} from "lucide-react";
import { useState, useEffect, useId, type CSSProperties } from "react";
import {
  comparisonCsv,
  signalPercent,
  curves,
  defaults,
  days,
  limits,
  type Settings,
} from "../lib/workspace";
import { Dialog } from "./common";

const sx = (n: number) => (n * 1000) / days;
const sy = (n: number) => 200 - 200 * n;
const colors = ["var(--signal)", "var(--response)"];
function Plot({
  day,
  settings,
  choose,
  original,
}: {
  day: number;
  settings: Settings;
  original?: Settings;
  choose: (n: number) => void;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const cursor = hover ?? day;
  const value = curves(cursor, settings);
  function path(config: Settings, k: number) {
    return Array.from({ length: days * 6 + 1 }, (_, i) => {
      const v = curves(i / 6, config)[k];
      return (i ? "L" : "M") + sx(i / 6).toFixed(3) + " " + sy(v).toFixed(3);
    }).join(" ");
  }
  return (
    <div className="plot">
      {[0, 25, 50, 75, 100].map((percent) => (
        <div
          className="gridline"
          key={percent}
          style={{ bottom: percent + "%" }}
        >
          <span>{percent}%</span>
        </div>
      ))}
      <div className="cursor" style={{ left: (cursor / days) * 100 + "%" }} />
      <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden>
        {colors.map((color, k) => {
          const d = path(settings, k);
          return (
            <g key={color}>
              <defs>
                <linearGradient id={id + k} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor={color} stopOpacity=".2" />
                  <stop offset="1" stopColor={color} stopOpacity=".012" />
                </linearGradient>
              </defs>
              {original && (
                <path
                  d={path(original, k)}
                  fill="none"
                  stroke={color}
                  strokeOpacity=".66"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray="5 5"
                />
              )}
              <path d={d + " L1000 200 H0Z"} fill={"url(#" + id + k + ")"} />
              <path
                d={d}
                fill="none"
                strokeWidth={2.7}
                vectorEffect="non-scaling-stroke"
                stroke={color}
                strokeLinecap="round"
              />
            </g>
          );
        })}
      </svg>
      {value.map((v, i) => (
        <span
          className="marker"
          key={i}
          style={{
            left: (cursor / days) * 100 + "%",
            bottom: (v * 100).toFixed(3) + "%",
            background: colors[i],
          }}
        />
      ))}
      {[0, 7, 14, 21, 28].map((n) => (
        <span className="tick" key={n} style={{ left: (n / days) * 100 + "%" }}>
          Day {n}
        </span>
      ))}
      <input
        className="hoverplot"
        aria-label="Inspect day"
        aria-valuetext={dayDescription(day, settings)}
        type="range"
        value={day}
        min={0}
        max={days}
        onFocus={() => setHover(day)}
        onBlur={() => setHover(null)}
        onChange={(e) => {
          setHover(+e.target.value);
          choose(+e.target.value);
        }}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setHover(
            Math.round(
              Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) *
                days,
            ),
          );
        }}
        onPointerLeave={() => setHover(null)}
      />
      {hover !== null && (
        <div
          className="tooltip"
          style={{
            left: (cursor / days) * 100 + "%",
            transform:
              cursor > 14
                ? "translateX(calc(-100% - 12px))"
                : "translateX(12px)",
          }}
        >
          <b>Day {cursor}</b>
          {value.map((v, i) => (
            <div key={i}>
              <span className="key" style={{ background: colors[i] }} />
              {i ? "Response" : "Infection"} {signalPercent(v)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
type Props = {
  paused: boolean;
  day: number;
  change: (d: number) => void;
  settings: Settings;
  update: (v: Settings) => void;
};
function dayDescription(day: number, settings: Settings) {
  const [signal, response] = curves(day, settings);
  return `Day ${day}, infection signal ${signalPercent(signal)}, immune response ${signalPercent(response)}`;
}
function Timing({ settings, update }: Pick<Props, "settings" | "update">) {
  return (
    <>
      {" "}
      {(["peak", "delay"] as const).map((k, i) => (
        <label className="setting" key={k}>
          <span className="row">
            {i ? "Response delay" : "Infection signal peak"}{" "}
            <strong>
              {settings[k]} {settings[k] === 1 ? "day" : "days"}
            </strong>
          </span>
          <input
            type="range"
            min={limits[k][0]}
            max={limits[k][1]}
            value={settings[k]}
            onChange={(e) => update({ ...settings, [k]: +e.target.value })}
          />
        </label>
      ))}
    </>
  );
}

function Comparison({
  day,
  settings,
  apply,
  close,
}: {
  day: number;
  settings: Settings;
  apply: (settings: Settings, day: number) => void;
  close: () => void;
}) {
  const [draft, adjust] = useState({
    ...settings,
    delay: settings.delay <= 7 ? settings.delay + 2 : settings.delay - 2,
  });
  const [cursor, inspect] = useState(day);
  const original = curves(cursor, settings),
    edited = curves(cursor, draft);
  function download() {
    const file = new Blob([comparisonCsv(settings, draft)], {
      type: "text/csv;charset=utf-8",
    });
    const anchor = document.createElement("a");
    const url = URL.createObjectURL(file);
    anchor.href = url;
    anchor.download = "PathoShield-illustrative-comparison.csv";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <Dialog title="Compare timelines" close={close} large>
      <p>
        Change the timing of two illustrative signals. The dashed lines keep
        your original settings. All values use a fictional scale.
      </p>
      <div className="line-guide">
        <span>
          Original · peak day {settings.peak}, delay {settings.delay}d
        </span>
        <span>Adjusted</span>
      </div>
      <div className="comparison-chart">
        <Plot
          settings={draft}
          original={settings}
          day={cursor}
          choose={inspect}
        />
      </div>
      <div className="comparison-controls">
        <Timing settings={draft} update={adjust} />
      </div>
      <div className="comparison-results">
        <label>
          Day {cursor}
          <input
            type="range"
            aria-label="Comparison day"
            min={0}
            max={days}
            value={cursor}
            onChange={(e) => inspect(+e.target.value)}
          />
        </label>
        <table>
          <thead>
            <tr>
              <th>Signal</th>
              <th>Original</th>
              <th>Adjusted</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {["Infection", "Response"].map((label, i) => {
              const before = Math.round(original[i] * 1000),
                after = Math.round(edited[i] * 1000);
              return (
                <tr key={label}>
                  <th>
                    <span className="key" style={{ background: colors[i] }} />
                    {label}
                  </th>
                  <td>{(before / 10).toFixed(1)}%</td>
                  <td>{(after / 10).toFixed(1)}%</td>
                  <td>
                    {after > before ? "+" : ""}
                    {((after - before) / 10).toFixed(1)} pp
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <small>Change is measured in percentage points (pp).</small>
      </div>
      <div className="row compare-actions">
        <button
          className="link"
          onClick={() => {
            adjust(settings);
            inspect(day);
          }}
        >
          <RotateCcw /> Reset
        </button>
        <div className="group">
          <button className="btn" onClick={download}>
            <Download /> CSV
          </button>
          <button className="btn primary" onClick={() => apply(draft, cursor)}>
            Use adjusted
          </button>
        </div>
      </div>
    </Dialog>
  );
}
export default function Simulation({
  day,
  change,
  settings,
  update,
  paused,
}: Props) {
  const [signal, response] = curves(day, settings);
  const [compare, setCompare] = useState(false);
  const [show, setShow] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [playing, play] = useState(false);
  function choose(n: number) {
    play(false);
    change(n);
  }
  useEffect(() => {
    if (!playing) return;
    if (paused || day >= days) {
      play(false);
      return;
    }
    const timer = setTimeout(() => change(day + 1), 530 / speed);
    return () => clearTimeout(timer);
  }, [playing, day, speed, change, paused]);
  return (
    <section className="card simulation">
      <div className="row">
        <div className="group">
          <h2>
            <Activity />
            Response timeline
          </h2>
          <button
            className="pill"
            onClick={() => {
              play(false);
              setShow(true);
            }}
          >
            Illustrative
          </button>
        </div>
        <button
          title="Simulation settings"
          className="square outline"
          aria-label="Simulation settings"
          onClick={() => {
            play(false);
            setShow(true);
          }}
        >
          <SlidersHorizontal />
        </button>
      </div>
      <p className="study-note">
        Fictional signals stay the same across files, viruses and organs.
      </p>
      <div className="legend">
        <span>
          <i className="key" />
          Infection signal <strong>{signalPercent(signal)}</strong>
        </span>
        <span>
          <i className="key" />
          Immune response <strong>{signalPercent(response)}</strong>
        </span>
        <button
          title="Compare timelines"
          aria-label="Compare timelines"
          className="link compare"
          onClick={() => {
            play(false);
            setCompare(true);
          }}
        >
          <GitCompareArrows />
          <span>Compare</span>
        </button>
      </div>
      <Plot day={day} settings={settings} choose={choose} />
      <div className="playback">
        <button
          className="play"
          aria-label={playing ? "Pause" : "Play simulation"}
          onClick={() => {
            if (day === days) change(0);
            play((v) => !v);
          }}
        >
          {playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
        <div className="counter">
          Day {day} <span>/ {days}</span>
        </div>
        <input
          type="range"
          aria-label="Simulation day"
          aria-valuetext={dayDescription(day, settings)}
          min={0}
          max={days}
          value={day}
          onChange={(e) => choose(+e.target.value)}
          style={{ "--value": (day / days) * 100 + "%" } as CSSProperties}
        />
        <label className="speed">
          <select
            aria-label="Playback speed"
            value={speed}
            onChange={(e) => setSpeed(+e.target.value)}
          >
            {[0.5, 1, 1.5, 2].map((s) => (
              <option value={s} key={s}>
                {s}×
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      </div>
      {compare && (
        <Comparison
          settings={settings}
          day={day}
          close={() => setCompare(false)}
          apply={(draft, cursor) => {
            update(draft);
            choose(cursor);
            setCompare(false);
          }}
        />
      )}
      {show && (
        <Dialog title="Response simulation" close={() => setShow(false)}>
          <div className="notice">
            <Info />
            <span>
              Two illustrative curves show how timing affects overlap.
              Percentages show relative signal strength on a fictional scale. No
              patient, organ or FASTA data is used.
            </span>
          </div>
          <div className="preview">
            <Plot day={day} settings={settings} choose={choose} />
          </div>
          <Timing settings={settings} update={update} />
          <div className="row">
            <button
              className="btn"
              onClick={() => {
                choose(7);
                setSpeed(1);
                update(defaults);
              }}
            >
              <RotateCcw />
              Reset defaults
            </button>
            <button className="btn primary" onClick={() => setShow(false)}>
              Done
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
