import {
  Activity,
  SlidersHorizontal,
  Play,
  Pause,
  RotateCcw,
  ChevronDown,
  Info,
} from "lucide-react";
import { useState, useEffect, useId, type CSSProperties } from "react";
import { curves, defaults, days, type Settings } from "../lib/workspace";
import { Dialog } from "./common";

const sx = (n: number) => (n * 1000) / days;
const sy = (n: number) => 200 - 200 * n;
const colors = ["#7646f5", "#12b4a4"];
function Plot({
  day,
  settings,
  choose,
}: {
  day: number;
  settings: Settings;
  choose: (n: number) => void;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const cursor = hover ?? day;
  const value = curves(cursor, settings);
  const series = Array.from({ length: days * 6 + 1 }, (_, i) =>
    curves(i / 6, settings),
  );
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
          const d = series
            .map(
              (v, i) =>
                (i ? "L" : "M") +
                sx(i / 6).toFixed(3) +
                " " +
                sy(v[k]).toFixed(3),
            )
            .join(" ");
          return (
            <g key={color}>
              <defs>
                <linearGradient id={id + k} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor={color} stopOpacity=".2" />
                  <stop offset="1" stopColor={color} stopOpacity=".012" />
                </linearGradient>
              </defs>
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
              {i ? "Response" : "Infection"} {Math.round(v * 100)}%
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
type Props = {
  day: number;
  change: (d: number) => void;
  settings: Settings;
  update: (v: Settings) => void;
};
export default function Simulation({ day, change, settings, update }: Props) {
  const [show, setShow] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [playing, play] = useState(false);
  function choose(n: number) {
    play(false);
    change(n);
  }
  useEffect(() => {
    if (!playing) return;
    if (day >= days) {
      play(false);
      return;
    }
    const timer = setTimeout(() => change(day + 1), 530 / speed);
    return () => clearTimeout(timer);
  }, [playing, day, speed, change]);
  return (
    <section className="card simulation">
      <div className="row">
        <div className="group">
          <h2>
            <Activity />
            Response simulation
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
      <div className="legend">
        <span>
          <i className="key" />
          Infection signal
        </span>
        <span>
          <i className="key" />
          Immune response
        </span>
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
          {(["peak", "delay"] as const).map((k, i) => (
            <label className="setting" key={k}>
              <span className="row">
                {i ? "Response delay" : "Infection signal peak"}{" "}
                <strong>{settings[k]} days</strong>
              </span>
              <input
                type="range"
                min={i ? 0 : 3}
                max={i ? 9 : 12}
                value={settings[k]}
                onChange={(e) => update({ ...settings, [k]: +e.target.value })}
              />
            </label>
          ))}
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
