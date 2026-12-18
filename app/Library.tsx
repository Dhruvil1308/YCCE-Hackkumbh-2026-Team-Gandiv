import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  GitCompareArrows,
  Search,
  SearchX,
  CalendarDays,
  Layers,
} from "lucide-react";
import {
  organEvidence,
  organKeys,
  type Topic,
  type Organ,
  timeline,
} from "../lib/evidence";
import { Icon } from "./common";
import EvidenceComparison from "./EvidenceComparison";
import WeeklyData from "./WeeklyData";

const panels = {
  evidence: "Organ evidence",
  timeline: "Variant timeline",
  compare: "Compare",
  dataset: "Dataset",
};
export type Panel = keyof typeof panels;
export type Pair = [Organ, Organ];

export function pairFor(first: Organ): Pair {
  return [first, first === "lungs" ? "brain" : "lungs"];
}
export function isPanel(page: string): page is Panel {
  return Object.hasOwn(panels, page);
}

type Props = {
  topic: Topic;
  panel: Panel;
  datasetYear: string;
  setDatasetYear: (year: string) => void;
  show: (panel: Panel) => void;
  open: (key: Organ) => void;
  explore: (key: Organ) => void;
  pair: Pair;
  setPair: (pair: Pair) => void;
  term: string;
  search: (text: string) => void;
};
export default function Library({
  topic,
  panel,
  datasetYear,
  setDatasetYear,
  show,
  open,
  explore,
  pair,
  setPair,
  term,
  search,
}: Props) {
  const evidence = (k: Organ) => organEvidence(topic, k);
  const history = panel === "timeline";
  const comparing = panel === "compare";
  const query = term.trim().toLowerCase();
  const match = (v: string) => v.toLowerCase().includes(query);
  const list = organKeys.filter((k) =>
    match(
      [
        evidence(k).name,
        evidence(k).system,
        evidence(k).summary,
        ...evidence(k).sources.map((v) => v.title + " " + v.publisher),
      ].join(" "),
    ),
  );
  const events = timeline.filter((t) => match(t.slice(0, 3).join(" ")));
  const count = history ? events.length : list.length;
  return (
    <section className="library" aria-label="Evidence browser">
      <div className="row tools">
        <div className="seg" role="group" aria-label="Library view">
          {(Object.keys(panels) as Panel[]).map((key) => (
            <button
              key={key}
              aria-pressed={panel === key}
              onClick={() => show(key)}
            >
              {panels[key]}
            </button>
          ))}
        </div>
        {!comparing && panel !== "dataset" && (
          <label className="finder">
            <Search />
            <input
              key={panel}
              placeholder={
                history ? "Find a variant" : "Search organs or sources"
              }
              type="search"
              aria-label="Search library"
              value={term}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        )}
      </div>
      {!comparing && query && (
        <p className="result-count" role="status">
          {count} {count === 1 ? "result" : "results"}
        </p>
      )}
      {panel === "dataset" ? (
        <WeeklyData year={datasetYear} choose={setDatasetYear} />
      ) : comparing ? (
        <div className="card">
          <EvidenceComparison topic={topic} pair={pair} setPair={setPair} />
        </div>
      ) : !count ? (
        <div className="card empty">
          <SearchX />
          <h2>No matches</h2>
          <p>
            {history
              ? "Try a variant name, lineage or date."
              : "Try an organ name, body system or source."}
          </p>
          <button className="btn" onClick={() => search("")}>
            Clear search
          </button>
        </div>
      ) : history ? (
        <div className="card timeline">
          <h2>
            <CalendarDays />
            WHO classification dates
          </h2>
          <p>
            Selected SARS-CoV-2 variants of concern, ordered by the date WHO
            classified them. First detection may have been earlier.
          </p>
          <ol>
            {events.map(([name, code, date, url]) => (
              <li key={name}>
                <a target="_blank" rel="noreferrer" href={url}>
                  <span className="event-date">{date}</span>
                  <span className="event-name">
                    <strong>{name}</strong> {code}
                  </span>
                  <span className="event-source">
                    WHO <ArrowUpRight />
                  </span>
                </a>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="collection">
          {list.map((k) => (
            <article className="card" key={k} aria-label={evidence(k).name}>
              <div className="group">
                <Icon organ={k} />
                <div>
                  <h2>{evidence(k).name}</h2>
                  <small>{evidence(k).system}</small>
                </div>
              </div>
              <p>{evidence(k).summary}</p>
              <div className="row">
                <button className="btn" onClick={() => open(k)}>
                  <BookOpen /> {evidence(k).sources.length}{" "}
                  {evidence(k).sources.length === 1 ? "source" : "sources"}
                </button>
                <button className="link" onClick={() => explore(k)}>
                  Explore <ArrowRight />
                </button>
              </div>
            </article>
          ))}
          {!query && (
            <article className="card compare-invite">
              <div className="group">
                <span className="comparison-icon">
                  <Layers />
                </span>
                <div>
                  <h2>Compare organs</h2>
                  <small>Side by side</small>
                </div>
              </div>
              <p>
                Review observations, public health history and sources for two
                organs in one place. Save the comparison as a one-page PDF.
              </p>
              <div className="row">
                <button className="btn primary" onClick={() => show("compare")}>
                  <GitCompareArrows />
                  Open comparison
                </button>
              </div>
            </article>
          )}
        </div>
      )}
    </section>
  );
}
