import {
  ArrowRight,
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
        <p>{info.historical}</p>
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
