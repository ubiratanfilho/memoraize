import { Check, Pencil, X } from "lucide-react";
import { Evidence } from "../components/ui";
import { MathText } from "../components/MathText";
import { CardChart } from "../components/CardChart";
import type { Proposal, Overlay } from "./source";

const labels = {
  create: "New",
  revise: "Revision",
  replace: "Replacement",
  flag: "Conflict",
};

export function Suggestion({
  proposal,
  open,
  checked,
  select,
  resolve,
  busy,
}: {
  proposal: Proposal;
  open: (o: Overlay) => void;
  checked: boolean;
  select: () => void;
  resolve: (ids: number[], accept: boolean) => void;
  busy: boolean;
}) {
  const p = proposal;
  const conflict = p.action === "flag" || p.action === "replace";
  return (
    <article className="panel proposal stack">
      <div className="between">
        <div className="inline">
          {p.action === "create" && (
            <input
              type="checkbox"
              aria-label={"Select " + p.question}
              checked={checked}
              onChange={select}
            />
          )}
          <span
            className={
              "tag " +
              (conflict ? "peach" : p.action === "revise" ? "lilac" : "mint")
            }
          >
            {labels[p.action]}
          </span>
          <small>{p.title}</small>
        </div>
      </div>
      {conflict && (
        <p className="warning">
          The previous card is paused. Its replacement will start with new
          intervals. Discard this suggestion to keep the previous card.
        </p>
      )}
      {p.previous && (
        <p className="note">
          Previous · <MathText text={p.previous} />
        </p>
      )}
      <h3>
        <MathText text={p.question} />
      </h3>
      {p.visual?.side === "question" && <CardChart visual={p.visual} />}
      <p className="prose">
        <MathText text={p.answer} />
      </p>
      {p.visual?.side === "answer" && <CardChart visual={p.visual} revealed />}
      {p.criteria.length > 0 && (
        <ul className="criteria">
          {p.criteria.map((c, i) => (
            <li key={i}>
              <MathText text={c} />
            </li>
          ))}
        </ul>
      )}
      <p className="note">{p.reason}</p>
      <Evidence title={p.title} url={p.url} excerpt={p.excerpt} />
      <div className="actions">
        {p.action !== "flag" && (
          <button
            disabled={busy}
            className="primary compact"
            onClick={() => resolve([p.id], true)}
          >
            <Check size={16} />
            Approve
          </button>
        )}
        <button
          className="secondary compact"
          disabled={busy}
          onClick={() => open({ edit: p })}
        >
          <Pencil size={15} />
          Edit
        </button>
        <button
          className="plain compact"
          disabled={busy}
          onClick={() => resolve([p.id], false)}
        >
          <X size={15} />
          Discard
        </button>
      </div>
    </article>
  );
}
