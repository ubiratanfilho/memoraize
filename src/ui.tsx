import { type ReactNode, useLayoutEffect, useRef } from "react";
import {
  AlertCircle,
  AudioLines,
  BookOpen,
  BrainCircuit,
  ChartLine,
  Check,
  Code2,
  Languages,
  Layers3,
  LoaderCircle,
  X,
} from "lucide-react";
import type { Color, Deck, Draft } from "./data";
import { MathText } from "./MathText";
import { CardChart } from "./CardChart";
import license from "../LICENSE.txt?url";

const art = {
  mint: BrainCircuit,
  lilac: BookOpen,
  peach: Languages,
  sky: ChartLine,
  rose: Code2,
  lemon: Layers3,
};
export const colorLabels = {
  mint: "Mint",
  lilac: "Lilac",
  peach: "Peach",
  sky: "Blue",
  rose: "Pink",
  lemon: "Yellow",
};

export function Brand() {
  return (
    <span className="brand">
      <AudioLines size={26} strokeWidth={2.65} />
      Memoraize
    </span>
  );
}
export function SourceLinks() {
  return (
    <span>
      <a
        href="https://github.com/ubiratanfilho/memoraize"
        target="_blank"
        rel="noreferrer"
      >
        Source code
      </a>{" "}
      ·{" "}
      <a href={license} download="LICENSE.txt">
        AGPLv3
      </a>
    </span>
  );
}
export function DeckIcon({ color }: { color: Color }) {
  const Icon = art[color];
  return (
    <span className={"deck-icon " + color}>
      <Icon size={22} strokeWidth={1.95} />
    </span>
  );
}
export function Spinner() {
  return <LoaderCircle className="spin" aria-label="Loading" size={20} />;
}
export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <div className="loading" role="status">
      <Spinner />
      {text}
    </div>
  );
}
export function Warning({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return message ? (
    <div className="warning" role="alert">
      <AlertCircle size={18} />
      <span>{message}</span>
      {retry && (
        <button className="link" onClick={retry} type="button">
          Try again
        </button>
      )}
    </div>
  ) : null;
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    node.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      node.close();
      document.body.style.overflow = overflow;
    };
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.currentTarget === e.target) close();
      }}
    >
      <section className="dialog-body">
        <div className="between">
          <h2>{title}</h2>
          <button
            type="button"
            className="icon plain"
            aria-label="Close"
            onClick={close}
          >
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}

export function FormButtons({
  close,
  busy,
  label = "Save",
  danger = false,
}: {
  close: () => void;
  busy: boolean;
  label?: string;
  danger?: boolean;
}) {
  return (
    <div className="actions right">
      <button className="plain" type="button" onClick={close} disabled={busy}>
        Cancel
      </button>
      <button
        className={danger ? "danger" : "primary"}
        type="submit"
        disabled={busy}
      >
        {busy ? <Spinner /> : <Check size={18} />}
        {label}
      </button>
    </div>
  );
}
export function DeckSelect({
  decks,
  value,
  change,
}: {
  decks: Pick<Deck, "id" | "title">[];
  value: number;
  change: (id: number) => void;
}) {
  return (
    <label>
      Deck
      <select value={value} onChange={(e) => change(+e.target.value)} required>
        {decks.map((d) => (
          <option key={d.id} value={d.id}>
            {d.title}
          </option>
        ))}
      </select>
    </label>
  );
}
export function draftValues(form: HTMLFormElement): Draft {
  const data = new FormData(form);
  return {
    remove_visual: data.has("remove_visual"),
    question: String(data.get("question")).trim(),
    answer: String(data.get("answer")).trim(),
    criteria: String(data.get("criteria"))
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}
export function DraftFields({ draft }: { draft?: Draft }) {
  const chart = draft?.visual && (
    <div className="chart-edit">
      <CardChart
        visual={draft.visual}
        revealed={draft.visual.side === "answer"}
      />
      {draft.visual.side === "question" && (
        <small>
          If you edit the text, this exercise will use the same example values
          in every review.
        </small>
      )}
      <label className="checkbox">
        <input type="checkbox" name="remove_visual" />
        Remove chart when saving
      </label>
    </div>
  );
  return (
    <>
      <label>
        Question
        <textarea
          rows={3}
          name="question"
          required
          placeholder="What do you want to remember?"
          maxLength={1200}
          defaultValue={draft?.question}
        />
      </label>
      {draft?.visual?.side === "question" && chart}
      <label>
        Reference answer
        <textarea
          rows={4}
          name="answer"
          required
          placeholder="Write a short, precise answer."
          maxLength={6000}
          defaultValue={draft?.answer}
        />
      </label>
      {draft?.visual?.side === "answer" && chart}
      <details open={!!draft?.criteria.length}>
        <summary>
          AI grading criteria <span className="muted">· optional</span>
        </summary>
        <label className="note">
          Enter one key point per line, up to 16 points.
          <textarea
            rows={3}
            name="criteria"
            placeholder="e.g. Identifies the correct denominator"
            defaultValue={draft?.criteria.join("\n")}
          />
        </label>
      </details>
    </>
  );
}
export function Evidence({
  url,
  title,
  excerpt,
}: {
  url?: string | null;
  title?: string | null;
  excerpt?: string | null;
}) {
  if (!title) return null;
  return (
    <details className="evidence">
      <summary>Source · {title}</summary>
      {excerpt && (
        <p>
          <MathText text={excerpt} />
        </p>
      )}
      {url && (
        <a className="link" href={url} target="_blank" rel="noreferrer">
          Open original ↗
        </a>
      )}
    </details>
  );
}
