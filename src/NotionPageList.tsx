import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  NotebookText,
} from "lucide-react";
import { api, useAction } from "./data";
import { Spinner, Warning } from "./ui";

export type NotionPage = {
  id: string;
  title: string;
  url: string;
  kind: "page" | "database" | "data_source" | "view";
  emoji?: string;
};
export type PageResults = {
  pages: NotionPage[];
  next_cursor: string | null;
  parent_emoji?: string;
  parent_title?: string | null;
};

type Selection = {
  picked: NotionPage[];
  toggle: (page: NotionPage, checked: boolean) => void;
  disabled: boolean;
};

export function NotionPageList({
  pages,
  ...selection
}: Selection & { pages: NotionPage[] }) {
  return (
    <ul className="notion-tree">
      {pages.map((page) => (
        <NotionRow key={page.id} page={page} {...selection} />
      ))}
    </ul>
  );
}

function NotionRow({ page, ...selection }: Selection & { page: NotionPage }) {
  const { disabled, picked, toggle } = selection;
  const [expanded, setExpanded] = useState(false);
  const [branch, setBranch] = useState<PageResults>();
  const action = useAction();
  const isPage = page.kind === "page";
  const emoji = branch?.parent_emoji || page.emoji;
  const name = branch?.parent_title || page.title;
  const label = (expanded ? "Recolher " : "Expandir ") + name;

  function fetchChildren(cursor?: string) {
    void action.run(async () => {
      const response = isPage
        ? await api<PageResults>(
            "/notion/children/" +
              page.id +
              (cursor ? "?" + new URLSearchParams({ cursor }) : ""),
          )
        : await api<PageResults>("/notion/search", "POST", {
            query: page.kind === "view" ? page.url : page.id,
            database: page.kind !== "view",
            cursor,
          });
      setBranch((previous) => {
        const pages =
          cursor && previous
            ? [
                ...new Map(
                  [...previous.pages, ...response.pages].map((p) => [p.id, p]),
                ).values(),
              ]
            : response.pages;
        return { ...response, pages };
      });
    });
  }
  function disclose() {
    setExpanded(!expanded);
    if (!expanded && !branch && !action.busy) fetchChildren();
  }

  const title = (
    <>
      <span className="notion-tree-icon" aria-hidden="true">
        {emoji &&
        /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(
          emoji,
        ) ? (
          emoji
        ) : isPage ? (
          <FileText size={16} />
        ) : (
          <NotebookText size={16} />
        )}
      </span>
      <span className="notion-tree-title">{name}</span>
    </>
  );
  return (
    <li>
      <div className="notion-tree-row">
        <button
          type="button"
          className="plain icon"
          aria-label={label}
          aria-expanded={expanded}
          title={label}
          disabled={disabled}
          onClick={disclose}
        >
          {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        {isPage ? (
          <label className="checkbox">
            <input
              type="checkbox"
              aria-label={"Selecionar " + page.title}
              disabled={disabled}
              checked={picked.some((p) => p.id === page.id)}
              onChange={(e) => toggle(page, e.target.checked)}
            />
            {title}
          </label>
        ) : (
          <button
            type="button"
            className="notion-tree-group"
            disabled={disabled}
            onClick={disclose}
          >
            {title}
          </button>
        )}
        {page.kind !== "data_source" && (
          <a
            className="plain icon"
            href={page.url}
            target="_blank"
            rel="noreferrer"
            aria-label={"Abrir no Notion: " + name}
          >
            <ExternalLink size={15} />
          </a>
        )}
      </div>
      <div className="notion-tree-branch" hidden={!expanded}>
        <Warning
          message={action.error}
          retry={() => fetchChildren(branch?.next_cursor ?? undefined)}
        />
        {action.busy && !branch && (
          <p className="notion-tree-empty note" role="status">
            <Spinner /> Buscando subpáginas…
          </p>
        )}
        {branch && (
          <>
            {branch.pages.length ? (
              <NotionPageList pages={branch.pages} {...selection} />
            ) : (
              <p className="notion-tree-empty note">Sem subpáginas.</p>
            )}
            {branch.next_cursor && (
              <button
                type="button"
                className="plain compact"
                disabled={disabled || action.busy}
                onClick={() => fetchChildren(branch.next_cursor!)}
              >
                {action.busy ? "Buscando…" : "Carregar mais subpáginas"}
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
