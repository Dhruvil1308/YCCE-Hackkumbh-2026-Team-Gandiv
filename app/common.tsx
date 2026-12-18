import { useEffect, useRef, type ReactNode } from "react";
import { X, ArrowUpRight, BookOpen } from "lucide-react";
import { organs, organEvidence, type Topic, type Organ } from "../lib/evidence";
import { animate } from "animejs";

export function enter(node: HTMLElement | null) {
  if (node && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    animate(node, {
      opacity: [0.3, 1],
      y: [6, 0],
      duration: 310,
      ease: "outCubic",
    });
  }
}
export function Icon({ organ }: { organ: Organ }) {
  return (
    <span
      aria-hidden
      className="organ-icon"
      style={{ backgroundPosition: organs[organ].image }}
    />
  );
}
export function Dialog({
  title,
  close,
  children,
  large = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  large?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    enter(dialog);
    return () => dialog.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={large ? "large" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-body">
        <div className="row">
          <h2>{title}</h2>
          <button aria-label="Close" className="square" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Evidence({ organ, topic }: { organ: Organ; topic: Topic }) {
  const data = organEvidence(topic, organ);
  return (
    <>
      <div className="organ-intro">
        <Icon organ={organ} />
        <div>
          <h2>{data.name}</h2>
          <p>{data.system}</p>
        </div>
      </div>
      <p>{data.summary}</p>
      <h3>Public health history</h3>
      <p>{data.detail}</p>
      <h3>Sources</h3>
      {data.sources.map((s) => (
        <a
          className="source"
          key={s.title}
          href={s.url}
          target="_blank"
          rel="noreferrer"
        >
          <BookOpen />
          <div>
            <small>
              {s.publisher} · {s.year}
            </small>
            {s.title}
          </div>
          <ArrowUpRight />
        </a>
      ))}
    </>
  );
}
