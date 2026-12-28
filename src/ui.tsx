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
  mint: "Menta",
  lilac: "Lilás",
  peach: "Pêssego",
  sky: "Azul",
  rose: "Rosa",
  lemon: "Amarelo",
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
        href="https://github.com/ubiratanfilho/memoraize-oss"
        target="_blank"
        rel="noreferrer"
      >
        Código-fonte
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
  return <LoaderCircle className="spin" aria-label="Carregando" size={20} />;
}
export function Loading({ text = "Carregando…" }: { text?: string }) {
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
          Tentar de novo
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
            aria-label="Fechar"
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
  label = "Salvar",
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
        Cancelar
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
      Baralho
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
          Se você mudar os textos, o exercício manterá os valores deste exemplo
          em todas as revisões.
        </small>
      )}
      <label className="checkbox">
        <input type="checkbox" name="remove_visual" />
        Remover gráfico ao salvar
      </label>
    </div>
  );
  return (
    <>
      <label>
        Pergunta
        <textarea
          rows={3}
          name="question"
          required
          placeholder="O que você quer lembrar?"
          maxLength={1200}
          defaultValue={draft?.question}
        />
      </label>
      {draft?.visual?.side === "question" && chart}
      <label>
        Resposta de referência
        <textarea
          rows={4}
          name="answer"
          required
          placeholder="Escreva uma resposta curta e precisa."
          maxLength={6000}
          defaultValue={draft?.answer}
        />
      </label>
      {draft?.visual?.side === "answer" && chart}
      <details open={!!draft?.criteria.length}>
        <summary>
          Critérios para a IA <span className="muted">· opcional</span>
        </summary>
        <label className="note">
          Um ponto essencial por linha, até 16 pontos.
          <textarea
            rows={3}
            name="criteria"
            placeholder="Ex. Identifica o denominador correto"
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
      <summary>Fonte · {title}</summary>
      {excerpt && (
        <p>
          <MathText text={excerpt} />
        </p>
      )}
      {url && (
        <a className="link" href={url} target="_blank" rel="noreferrer">
          Abrir no Notion ↗
        </a>
      )}
    </details>
  );
}
