import { useState } from "react";
import {
  ArrowRight,
  Languages,
  ArrowUpRight,
  Check,
  Box,
  BookOpen,
  Shield,
  Scan,
  DoorOpen,
} from "lucide-react";
import { topics, topicKeys, type Topic, concepts } from "../lib/evidence";
import { Icon } from "./common";

type Topics = { topic: Topic; choose: (topic: Topic) => void };

export function TopicSelector({ topic, choose }: Topics) {
  return (
    <div className="study-topics" role="group" aria-label="Evidence topic">
      {topicKeys.map((id) => (
        <button key={id} aria-pressed={id === topic} onClick={() => choose(id)}>
          {id === topic && <Check />}
          {topics[id].name}
        </button>
      ))}
    </div>
  );
}
const portable =
  JSON.parse(process.env.PATHOSHIELD_BUILD!).target === "portable";

function HistoryNote({ topic }: { topic: Topic }) {
  const [status, setStatus] = useState<
    "idle" | "loading" | "ready" | "fallback"
  >("idle");
  const [summary, setSummary] = useState("");
  const original = topics[topic].historical;
  async function simplify() {
    if (status === "ready") return setStatus("idle");
    if (summary) return setStatus("ready");
    setStatus("loading");
    try {
      const response = await fetch("/api/history?topic=" + topic, {
        method: "POST",
        headers: { "x-pathoshield-history": "1" },
        signal: AbortSignal.timeout(12000),
      });
      if (response.ok) {
        const data = await response.json();
        if (
          data.source === "openai" &&
          typeof data.summary === "string" &&
          data.summary.trim()
        ) {
          setSummary(data.summary);
          setStatus("ready");
          return;
        }
      }
    } catch {
      // The local paragraph is always available.
    }
    setStatus("fallback");
  }
  return (
    <>
      <p>{status === "ready" ? summary : original}</p>
      {!portable && (
        <div className="history-rewrite">
          <button
            className="link"
            disabled={status === "loading"}
            onClick={simplify}
          >
            <Languages />
            {status === "ready"
              ? "Show original"
              : status === "loading"
                ? "Simplifying…"
                : "Simplify history"}
          </button>
          <small role="status">
            {status === "ready"
              ? "GPT-4o mini rewrite · Check the original for accuracy."
              : status === "fallback"
                ? "Rewrite unavailable. Showing the original."
                : "Only the public history paragraph goes to GPT-4o mini."}
          </small>
        </div>
      )}
    </>
  );
}

export function TopicHistory({
  topic,
  choose,
  next,
}: Topics & { next: () => void }) {
  const info = topics[topic];
  return (
    <>
      <p>
        Choose a public health topic. Your file check cannot identify a virus.
      </p>
      <TopicSelector topic={topic} choose={choose} />
      <div className="study-history" aria-live="polite">
        <div className="group">
          <Icon organ={info.focus} />
          <div>
            <h3>{info.name}</h3>
            <p>{info.overview}</p>
          </div>
        </div>
        <h3>US vaccination history</h3>
        <HistoryNote key={topic} topic={topic} />
      </div>
      <div className="study-refs">
        {info.sources.map((item) => (
          <a key={item.url} href={item.url} target="_blank" rel="noreferrer">
            <BookOpen />
            {item.publisher} · {item.title}
            <ArrowUpRight />
          </a>
        ))}
      </div>
      <button className="btn primary wide" onClick={next}>
        Explore three concepts <ArrowRight />
      </button>
    </>
  );
}

const icons = [DoorOpen, Shield, Scan];
type Reading = { index: number; read: (index: number) => void };
export function ConceptTabs({ index, read }: Reading) {
  return (
    <div className="study-concepts" role="group" aria-label="Biology concepts">
      {concepts.map(({ name }, i) => {
        const Symbol = icons[i];
        return (
          <button key={name} onClick={() => read(i)} aria-pressed={index === i}>
            <Symbol />
            <span>{name}</span>
          </button>
        );
      })}
    </div>
  );
}
export function Concepts({
  index,
  read,
  explore,
}: Reading & { explore: () => void }) {
  const entry = concepts[index];
  return (
    <>
      <ConceptTabs index={index} read={read} />
      <div aria-live="polite" className="study-definition">
        <h3>{entry.question}</h3>
        <p>{entry.text}</p>
      </div>
      <p>
        These definitions apply generally. The atlas illustrates anatomy. The
        timeline uses fictional signals independent of the file, virus and
        organ.
      </p>
      <button className="btn primary wide" onClick={explore}>
        <Box />
        Open 3D anatomy
      </button>
    </>
  );
}
