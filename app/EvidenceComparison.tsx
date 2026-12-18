import { useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Download,
  Info,
  ChevronDown,
  BookOpen,
} from "lucide-react";
import { organKeys, organs, type Topic, type Organ } from "../lib/evidence";
import { compareEvidence, downloadBrief } from "../lib/brief";
import { Icon } from "./common";
import type { Pair } from "./Library";

export default function EvidenceComparison({
  topic,
  pair,
  setPair,
}: {
  topic: Topic;
  pair: Pair;
  setPair: (pair: Pair) => void;
}) {
  const [busy, loading] = useState(false);
  const [error, failed] = useState(false);
  const brief = compareEvidence(...pair, topic);
  const swap = () => setPair([pair[1], pair[0]]);
  async function download() {
    loading(true);
    failed(false);
    try {
      await downloadBrief(brief);
    } catch {
      failed(true);
    } finally {
      loading(false);
    }
  }
  return (
    <section
      className="evidence-comparison"
      aria-label="Historical evidence comparison"
    >
      <div className="evidence-pair">
        {brief.columns.map((col, i) => (
          <article key={i}>
            <div className="pair-heading">
              <Icon organ={col.key} />
              <div>
                <label>
                  <select
                    aria-label={i ? "Second organ" : "First organ"}
                    value={col.key}
                    onChange={(e) => {
                      const value = e.target.value as Organ;
                      if (value === pair[1 - i]) swap();
                      else setPair(i ? [pair[0], value] : [value, pair[1]]);
                    }}
                  >
                    {organKeys.map((key) => (
                      <option value={key} key={key}>
                        {organs[key].name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </label>
                <small>{col.system}</small>
              </div>
            </div>
            <div className="pair-section">
              <h3>Observation</h3>
              <p>{col.summary}</p>
            </div>
            <div className="pair-section">
              <h3>Public health history</h3>
              <p>{col.detail}</p>
            </div>
            <div className="pair-refs">
              {col.refs.map((n) => {
                const ref = brief.sources[n - 1];
                return (
                  <a key={n} target="_blank" rel="noreferrer" href={ref.url}>
                    [{n}] {ref.publisher} · {ref.year}
                    <ArrowUpRight />
                  </a>
                );
              })}
            </div>
          </article>
        ))}
        <button
          className="square swap-organs"
          onClick={swap}
          aria-label="Swap organs"
          title="Swap organs"
        >
          <ArrowLeftRight />
        </button>
      </div>
      <div className="notice">
        <Info />
        These historical observations cannot establish comparative organ risk.
        The comparison is independent of FASTA uploads and illustrative
        simulations.
      </div>
      <div className="row ref-heading">
        <h2>
          <BookOpen />
          References
        </h2>
        <button className="btn primary" onClick={download} disabled={busy}>
          <Download />
          {busy ? "Preparing…" : "Download PDF"}
        </button>
      </div>
      {error && (
        <p role="alert">
          The PDF could not be created. Try downloading it again.
        </p>
      )}
      <ol className="ref-list">
        {brief.sources.map((ref, i) => (
          <li key={ref.url}>
            <a href={ref.url} target="_blank" rel="noreferrer">
              <b>[{i + 1}]</b>
              <span>
                {ref.title}{" "}
                <small>
                  · {ref.publisher}, {ref.year}
                </small>
              </span>
              <ArrowUpRight />
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
