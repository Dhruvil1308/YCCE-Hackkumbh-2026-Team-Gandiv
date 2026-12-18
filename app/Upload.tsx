import { useState } from "react";
import {
  CloudUpload,
  Dna,
  ChartNoAxesColumn,
  LockKeyhole,
  CircleCheck,
  AlertCircle,
} from "lucide-react";
import { inspectFasta, sample, LIMIT, type Check } from "../lib/workspace";
export default function Upload({
  check,
  save,
  close,
  next,
  studio,
}: {
  check: Check | null;
  save: (value: Check | null) => void;
  close: () => void;
  next: () => void;
  studio: () => void;
}) {
  if (check)
    return (
      <>
        <div className="notice success">
          <CircleCheck /> {check.example ? "Synthetic sample" : "Local input"} ·
          Format check passed
        </div>
        <div className="stats">
          {[
            ["Records", check.records],
            ["Sequence characters", check.total],
            ["Shortest record", check.shortest],
            ["Longest record", check.longest],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v.toLocaleString("en-US")}</strong>
            </div>
          ))}
        </div>
        <p>
          Only these counts are attached to the report. The historical evidence
          and illustrative curves are independent of this check.
        </p>
        <button className="btn primary wide" onClick={studio}>
          <ChartNoAxesColumn /> View counts in 3D studio
        </button>
        <div className="study-start">
          <button
            className="link"
            onClick={() => {
              save(null);
            }}
          >
            Remove result
          </button>
          <button className="btn" onClick={close}>
            Done
          </button>
          <button className="btn" onClick={next}>
            Choose evidence
          </button>
        </div>
      </>
    );
  return <FormatInput save={save} />;
}

export function FormatInput({ save }: { save: (value: Check) => void }) {
  const [content, set] = useState("");
  const [example, setExample] = useState(false);
  const [error, message] = useState("");
  const [drag, dragging] = useState(false);
  const [busy, loading] = useState(false);
  const [filename, name] = useState("");
  const reset = () => {
    set("");
    name("");
    setExample(false);
    message("");
  };
  async function read(files: FileList | null) {
    if (!files?.length || busy) return;
    reset();
    if (files.length !== 1) {
      message("Choose one FASTA file at a time.");
      return;
    }
    const f = files[0];
    if (f.size > LIMIT) {
      message("Choose a file no larger than 10 MiB.");
      return;
    }
    loading(true);
    try {
      const v = await f.text();
      if (!v.trim()) throw Error();
      set(v);
      name(f.name);
    } catch {
      message("This file is empty or could not be read.");
    } finally {
      loading(false);
    }
  }
  function run() {
    try {
      save({ ...inspectFasta(content), example });
      reset();
    } catch (e) {
      message(e instanceof Error ? e.message : "Invalid file.");
    }
  }
  return (
    <>
      <p>
        Check a DNA, RNA or protein FASTA file locally. The check covers
        headers, text characters and record lengths. It cannot identify a virus
        or verify biological content.
      </p>
      <label
        className={"drop " + (drag ? "drag" : "")}
        onDragOver={(e) => {
          e.preventDefault();
          dragging(true);
        }}
        onDragLeave={() => dragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          dragging(false);
          read(e.dataTransfer.files);
        }}
      >
        <input
          type="file"
          accept=".fa,.fasta,.fna,.faa,.fas,.txt"
          disabled={busy}
          onChange={(e) => {
            read(e.target.files);
            e.target.value = "";
          }}
        />
        <CloudUpload />
        <b>{busy ? "Reading…" : filename || "Drop a FASTA file or browse"}</b>
        <small>.fa, .fasta, .fna, .faa or text · 10 MiB max</small>
      </label>
      {filename ? (
        <button className="link" onClick={reset}>
          Clear file
        </button>
      ) : (
        <>
          <div className="row">
            <label htmlFor="paste">Or paste FASTA text</label>
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                set(sample);
                setExample(true);
                message("");
              }}
            >
              <Dna />
              Try sample
            </button>
          </div>
          <textarea
            id="paste"
            value={content}
            disabled={busy}
            onChange={(e) => {
              set(e.target.value);
              setExample(false);
              message("");
            }}
            placeholder={">record_1\nACGT…"}
            spellCheck={false}
          />
        </>
      )}
      {error && (
        <div role="alert" className="notice error">
          <AlertCircle />
          {error}
        </div>
      )}
      <div className="row">
        <small className="group">
          <LockKeyhole /> Stays in your browser
        </small>
        <button
          className="btn primary"
          disabled={!content.trim() || busy}
          onClick={run}
        >
          Check format
        </button>
      </div>
    </>
  );
}
