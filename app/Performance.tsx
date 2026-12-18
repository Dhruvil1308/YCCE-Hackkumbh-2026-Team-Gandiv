"use client";

import { useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";

type Matrix = { tp: number; fp: number; fn: number; tn: number };
type Classification = Matrix & {
  accuracy: number;
  balanced_accuracy: number;
  precision: number;
  recall: number;
  specificity: number;
  f1: number;
  mcc: number;
  flagged: number;
  majority_class_accuracy: number;
};
type SarsPerf = {
  split: { cutoff: string; train: string[]; holdout: string[]; candidates: number; positives: number };
  ranking: {
    auroc: number;
    random_auroc: number;
    random_auroc_sd: number;
    site_recall: { k: number; ours: number; random: number }[];
    mutation_recall_at_100: { ours: number; random: number };
  };
  classification: Classification & { name: string; threshold: number; derived: boolean };
  ablation: { name: string; auroc: number }[];
  seeds: number[];
};
type FluTask = {
  key: string;
  label: string;
  blurb: string;
  candidates: number;
  positives: number;
  auroc: number;
  auroc_ci95: [number, number];
  average_precision: number;
  flag_rate: number;
  classification: Classification;
  random_classification: Classification;
  seen_only?: { auroc: number; candidates: number; positives: number };
};
type Regression = { name: string; n: number; rmse: number; mae: number; r2: number; pearson: number | null };
type FluPerf = {
  split: { boundary: string; train_strains: number; test_strains: number; candidates: number };
  tasks: FluTask[];
  regression: { target: string; rows: Regression[] };
  seeds: number[];
};
type Perf = { note: string; sars2: SarsPerf; influenza: FluPerf };

const n = (v: number) => v.toLocaleString("en-US");
const p = (v: number, d = 2) => (v * 100).toFixed(d) + "%";

function ConfusionMatrix({ m }: { m: Matrix }) {
  const cells: [string, number, string][] = [
    ["True positive", m.tp, "good"],
    ["False positive", m.fp, "bad"],
    ["False negative", m.fn, "bad"],
    ["True negative", m.tn, "good"],
  ];
  return (
    <div className="pf-matrix" role="table" aria-label="Confusion matrix">
      <span className="pf-axis" />
      <span className="pf-axis">Flagged</span>
      <span className="pf-axis">Not flagged</span>
      <span className="pf-axis pf-row">Emerged</span>
      <div className="pf-cell good">
        <b>{n(m.tp)}</b>
        <small>{cells[0][0]}</small>
      </div>
      <div className="pf-cell bad">
        <b>{n(m.fn)}</b>
        <small>{cells[2][0]}</small>
      </div>
      <span className="pf-axis pf-row">Did not</span>
      <div className="pf-cell bad">
        <b>{n(m.fp)}</b>
        <small>{cells[1][0]}</small>
      </div>
      <div className="pf-cell good">
        <b>{n(m.tn)}</b>
        <small>{cells[3][0]}</small>
      </div>
    </div>
  );
}

function ClassificationBlock({
  c,
  baseline,
  baselineLabel,
}: {
  c: Classification;
  baseline?: Classification;
  baselineLabel?: string;
}) {
  const rows: [string, string, string | null][] = [
    ["Accuracy", p(c.accuracy), baseline ? p(baseline.accuracy) : null],
    ["Balanced accuracy", p(c.balanced_accuracy), baseline ? p(baseline.balanced_accuracy) : null],
    ["Precision", p(c.precision), baseline ? p(baseline.precision) : null],
    ["Recall", p(c.recall), baseline ? p(baseline.recall) : null],
    ["F1", c.f1.toFixed(3), baseline ? baseline.f1.toFixed(3) : null],
    ["MCC", c.mcc.toFixed(3), baseline ? baseline.mcc.toFixed(3) : null],
  ];
  return (
    <div className="pf-class">
      <table className="pr-table">
        <thead>
          <tr>
            <th>Metric</th>
            <th>This model</th>
            {baseline && <th>{baselineLabel ?? "Random"}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, v, b]) => (
            <tr key={name}>
              <td>{name}</td>
              <td>{v}</td>
              {baseline && <td>{b}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <ConfusionMatrix m={c} />
    </div>
  );
}

function SarsDetail({ s }: { s: SarsPerf }) {
  const c = s.classification;
  return (
    <>
      <p>
        Holdout {s.split.holdout[0]} to {s.split.holdout[1]}, scored on {n(s.split.candidates)} possible
        single substitutions of which {s.split.positives} later spread. The model was fitted on data up to{" "}
        {s.split.cutoff} only.
      </p>
      <div className="pf-tiles">
        <div className="pf-tile">
          <small>AUROC</small>
          <strong>{s.ranking.auroc.toFixed(3)}</strong>
          <span>random {s.ranking.random_auroc.toFixed(3)} ± {s.ranking.random_auroc_sd.toFixed(3)}</span>
        </div>
        <div className="pf-tile">
          <small>Accuracy</small>
          <strong>{p(c.accuracy)}</strong>
          <span>always saying &ldquo;no&rdquo; scores {p(c.majority_class_accuracy)}</span>
        </div>
        <div className="pf-tile">
          <small>Recall</small>
          <strong>{p(c.recall, 1)}</strong>
          <span>{c.tp} of {s.split.positives} escapes caught</span>
        </div>
        <div className="pf-tile">
          <small>Precision</small>
          <strong>{p(c.precision, 2)}</strong>
          <span>{n(c.flagged)} substitutions flagged</span>
        </div>
      </div>
      <h3 className="pf-sub">Classification at the threshold fixed before the cutoff ({c.threshold.toFixed(2)})</h3>
      <ClassificationBlock c={c} />
      <p className="pr-note">
        This matrix is derived arithmetically from the stored holdout sensitivity and flag count. At this
        threshold the model catches a third of the escapes and flags {n(c.fp)} that did not spread, so
        accuracy sits below the always-&ldquo;no&rdquo; rate. Use the ranking, not the hard flag, as the
        primary signal.
      </p>
      <h3 className="pf-sub">Where the ranking finds escapes</h3>
      <table className="pr-table">
        <thead>
          <tr>
            <th>Recall of spreading sites among the top</th>
            <th>This model</th>
            <th>Random</th>
          </tr>
        </thead>
        <tbody>
          {s.ranking.site_recall.map((r) => (
            <tr key={r.k}>
              <td>{r.k} sites</td>
              <td className={r.ours > r.random ? "pos" : "neg"}>{p(r.ours, 1)}</td>
              <td>{p(r.random, 1)}</td>
            </tr>
          ))}
          <tr>
            <td>100 individual mutations</td>
            <td className={s.ranking.mutation_recall_at_100.ours > s.ranking.mutation_recall_at_100.random ? "pos" : "neg"}>
              {p(s.ranking.mutation_recall_at_100.ours, 1)}
            </td>
            <td>{p(s.ranking.mutation_recall_at_100.random, 1)}</td>
          </tr>
        </tbody>
      </table>
      <h3 className="pf-sub">Which signal carries the score (AUROC)</h3>
      <div className="pf-bars">
        {s.ablation.map((a) => (
          <div key={a.name} className="pf-bar">
            <span>{a.name}</span>
            <span className="pr-track">
              <i style={{ width: `${Math.max(2, a.auroc * 100)}%` }} />
            </span>
            <b>{a.auroc.toFixed(3)}</b>
          </div>
        ))}
      </div>
    </>
  );
}

function FluDetail({ f }: { f: FluPerf }) {
  const reg = f.regression.rows;
  const best = Math.min(...reg.map((r) => r.rmse));
  return (
    <>
      <p>
        Chronological split at {f.split.boundary}: {n(f.split.train_strains)} strains for training,{" "}
        {n(f.split.test_strains)} held out, {n(f.split.candidates)} candidate substitutions. Flags use a rate
        fixed from the training data alone.
      </p>
      {f.tasks.map((t) => (
        <div key={t.key} className="pf-task">
          <h3 className="pf-sub">
            {t.label} task <small>{t.blurb}</small>
          </h3>
          <div className="pf-tiles">
            <div className="pf-tile">
              <small>AUROC</small>
              <strong>{t.auroc.toFixed(3)}</strong>
              <span>CI {t.auroc_ci95[0].toFixed(2)} to {t.auroc_ci95[1].toFixed(2)}</span>
            </div>
            <div className="pf-tile">
              <small>Accuracy</small>
              <strong>{p(t.classification.accuracy)}</strong>
              <span>always &ldquo;no&rdquo; scores {p(t.classification.majority_class_accuracy)}</span>
            </div>
            <div className="pf-tile">
              <small>F1</small>
              <strong>{t.classification.f1.toFixed(3)}</strong>
              <span>precision {p(t.classification.precision, 1)} · recall {p(t.classification.recall, 1)}</span>
            </div>
            <div className="pf-tile">
              <small>Positives</small>
              <strong>{t.positives}</strong>
              <span>of {n(t.candidates)} candidates</span>
            </div>
          </div>
          <ClassificationBlock c={t.classification} baseline={t.random_classification} />
          {t.seen_only && (
            <p className="pr-note">
              Among the {n(t.seen_only.candidates)} substitutions already seen in training, AUROC is{" "}
              {t.seen_only.auroc.toFixed(3)}. None of the {t.seen_only.positives} that emerged was unseen, so
              the all-candidate figure above is flattered; this is the harder and fairer number.
            </p>
          )}
        </div>
      ))}
      <h3 className="pf-sub">Frequency prediction (RMSE) <small>{f.regression.target}</small></h3>
      <table className="pr-table">
        <thead>
          <tr>
            <th>Predictor</th>
            <th>RMSE</th>
            <th>MAE</th>
            <th>R²</th>
            <th>Pearson</th>
          </tr>
        </thead>
        <tbody>
          {reg.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td className={r.rmse === best ? "pos" : undefined}>{r.rmse.toFixed(5)}</td>
              <td>{r.mae.toFixed(5)}</td>
              <td>{r.r2.toFixed(3)}</td>
              <td>{r.pearson === null ? "n/a" : r.pearson.toFixed(3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pr-note">
        A simple recent-frequency rule beats the trained model on RMSE and R². The model is competitive on
        ranking, not on predicting how common a substitution will become.
      </p>
    </>
  );
}

/** Detailed development-holdout metrics, read from public/model/performance.json. */
export default function Performance({ pathogen }: { pathogen: "sars2" | "influenza" }) {
  const [perf, setPerf] = useState<Perf | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/model/performance.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Perf) => live && setPerf(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  if (failed) return null;
  if (!perf) return null;
  const seeds = (pathogen === "sars2" ? perf.sars2.seeds : perf.influenza.seeds).join(", ");

  return (
    <section className="pr-card pf-card" aria-labelledby="pf-title">
      <h2 id="pf-title">
        <BarChart3 size={16} /> Model performance in detail
      </h2>
      <p>
        {pathogen === "sars2" ? "SARS-CoV-2 spike" : "Influenza A (H3N2) hemagglutinin"}: accuracy, precision,
        recall, F1, confusion matrix and error, measured on the development holdout. These describe the
        model on historical data. They are not a score for the file you uploaded. Seeds {seeds}.
      </p>
      {pathogen === "sars2" ? <SarsDetail s={perf.sars2} /> : <FluDetail f={perf.influenza} />}
    </section>
  );
}
