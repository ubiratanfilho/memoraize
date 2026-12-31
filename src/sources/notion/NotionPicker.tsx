import { useEffect, useState } from "react";
import { ArrowLeft, ChevronRight, Plus, Search, Unlink2 } from "lucide-react";
import { api, count, type Deck, useAction } from "../../data";
import {
  NotionPageList,
  type NotionPage,
  type PageResults,
} from "./NotionPageList";
import {
  DeckSelect,
  Loading,
  Modal,
  Spinner,
  Warning,
} from "../../components/ui";
import type { SourceIndex, ImportProps } from "../source";

const browseSections = {
  private: "Private",
  shared: "Shared",
  favorites: "Favorites",
  recent: "Recent",
};
type BrowseSection = keyof typeof browseSections;
type PageLocation = { section: BrowseSection } | { query: string };

export function NotionPicker({
  decks,
  refresh,
  close,
  connection,
  syncDays,
  manage,
}: ImportProps & {
  connection: NonNullable<SourceIndex["connection"]>;
  syncDays: number;
  manage: (dialog: "webhook" | "disconnect") => void;
}) {
  const mcp = connection.kind === "mcp";
  const [location, setLocation] = useState<PageLocation>({
    section: "private",
  });
  const [request, setRequest] = useState<{ cursor?: string }>({});
  const [section, setSection] = useState<BrowseSection>("private");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PageResults>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deck, setDeck] = useState(decks[0].id);
  const [createdDecks, setCreatedDecks] = useState<
    Pick<Deck, "id" | "title">[]
  >([]);
  const [addingDeck, setAddingDeck] = useState(false);
  const [picked, setPicked] = useState<NotionPage[]>([]);
  const [includeChildren, setIncludeChildren] = useState(true);
  const [step, setStep] = useState("");
  const create = useAction();
  const action = useAction();
  useEffect(() => {
    const controller = new AbortController();
    const { cursor } = request;
    const getPages =
      "section" in location
        ? api<PageResults>(
            "/notion/browse?" +
              new URLSearchParams(
                cursor
                  ? { section: location.section, cursor }
                  : { section: location.section },
              ),
            "GET",
            undefined,
            controller.signal,
          )
        : api<PageResults>(
            "/notion/search",
            "POST",
            { query: location.query, cursor },
            controller.signal,
          );
    void getPages
      .then((response) => {
        if (controller.signal.aborted) return;
        setResults((previous) => {
          const pages =
            cursor && previous
              ? [
                  ...new Map(
                    [...previous.pages, ...response.pages].map((p) => [
                      p.id,
                      p,
                    ]),
                  ).values(),
                ]
              : response.pages;
          return { ...response, pages };
        });
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [location, request]);

  function load(next: PageLocation, cursor?: string) {
    if (!cursor) setResults(undefined);
    setError("");
    setLoading(true);
    setLocation(next);
    setRequest({ cursor });
  }
  function browse(next: BrowseSection) {
    setSection(next);
    setQuery("");
    load({ section: next });
  }
  const busy = action.busy || create.busy;
  const destinations = [
    ...decks,
    ...createdDecks.filter(
      (created) => !decks.some((d) => d.id === created.id),
    ),
  ];
  return (
    <Modal
      title="Import from Notion"
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="between">
        <div className="grow">
          <small>Connected · {connection.workspace}</small>
          <a className="link" href="#/settings">
            {syncDays === 1
              ? "Daily sync"
              : syncDays
                ? `Sync every ${syncDays} days`
                : "Manual sync"}
            <ChevronRight size={15} />
          </a>
        </div>
        {!mcp && (
          <button
            className="plain compact"
            disabled={busy}
            onClick={() => manage("webhook")}
          >
            Webhook
          </button>
        )}
        <button
          className="plain icon"
          aria-label="Disconnect Notion"
          title="Disconnect Notion"
          disabled={busy}
          onClick={() => manage("disconnect")}
        >
          <Unlink2 />
        </button>
      </div>
      <form
        className="search-line"
        onSubmit={(e) => {
          e.preventDefault();
          const next = query.trim();
          if (next) load({ query: next });
          else browse(section);
        }}
      >
        <input
          placeholder="Page or database title or link"
          aria-label="Find page"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={650}
        />
        <button
          className="secondary icon"
          aria-label="Search Notion"
          disabled={busy}
        >
          <Search />
        </button>
      </form>
      {"section" in location ? (
        mcp && (
          <div
            className="filters horizontal notion-sections"
            role="group"
            aria-label="Notion sections"
          >
            {(Object.entries(browseSections) as [BrowseSection, string][]).map(
              ([value, text]) => (
                <button
                  key={value}
                  className={"pill" + (section === value ? " selected" : "")}
                  aria-pressed={section === value}
                  disabled={busy}
                  onClick={() => browse(value)}
                >
                  {text}
                </button>
              ),
            )}
          </div>
        )
      ) : (
        <div className="inline notion-location">
          <button
            className="plain icon"
            aria-label="Back to Notion pages"
            disabled={busy}
            onClick={() => browse(section)}
          >
            <ArrowLeft size={17} />
          </button>
          <strong>Search results</strong>
        </div>
      )}
      <Warning message={error} retry={() => load(location, request.cursor)} />
      {loading && !results && <Loading text="Loading pages…" />}
      {results && (
        <div className="picker">
          {!results.pages.length && (
            <p className="empty">No pages found. Try pasting a link.</p>
          )}
          {!!results.pages.length && (
            <NotionPageList
              pages={results.pages}
              picked={picked}
              disabled={busy}
              toggle={(page, checked) =>
                setPicked((previous) =>
                  checked
                    ? [...previous, page]
                    : previous.filter((p) => p.id !== page.id),
                )
              }
            />
          )}
          {results.next_cursor && (
            <button
              type="button"
              className="plain"
              disabled={loading || busy}
              onClick={() => load(location, results.next_cursor!)}
            >
              {loading ? "Searching…" : "Load more pages"}
            </button>
          )}
        </div>
      )}
      <div className="picker-destination">
        <DeckSelect decks={destinations} value={deck} change={setDeck} />
        {!addingDeck && (
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => {
              create.setError("");
              setAddingDeck(true);
            }}
          >
            <Plus size={17} /> New deck
          </button>
        )}
      </div>
      {addingDeck && (
        <form
          className="stack picker-create"
          onSubmit={(e) => {
            e.preventDefault();
            const title = String(
              new FormData(e.currentTarget).get("title"),
            ).trim();
            if (!title) {
              create.setError("Enter a deck name.");
              return;
            }
            void create.run(async () => {
              const created = await api<Pick<Deck, "id" | "title">>(
                "/decks",
                "POST",
                { title, color: "mint" },
              );
              setCreatedDecks((previous) => [...previous, created]);
              setDeck(created.id);
              setAddingDeck(false);
              refresh();
            });
          }}
        >
          <label>
            New deck name
            <input
              name="title"
              autoFocus
              required
              maxLength={80}
              placeholder="e.g. Statistics"
              disabled={create.busy}
            />
          </label>
          <Warning message={create.error} />
          <div className="actions right">
            <button
              className="plain compact"
              type="button"
              disabled={create.busy}
              onClick={() => setAddingDeck(false)}
            >
              Cancel creation
            </button>
            <button className="primary compact" disabled={create.busy}>
              {create.busy && <Spinner />} Create deck
            </button>
          </div>
        </form>
      )}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            let saved = 0;
            let existing = 0;
            const failures: string[] = [];
            const queue = [...picked];
            const seen = new Set(queue.map((page) => page.id));
            for (const [index, page] of queue.entries()) {
              setStep("Importing " + (index + 1) + " of " + queue.length);
              try {
                const result = await api<{
                  id: number | null;
                  children?: NotionPage[];
                  added?: boolean;
                }>("/sources", "POST", {
                  provider: "notion",
                  external_id: page.id,
                  title: page.title.slice(0, 80),
                  deck_id: deck,
                  include_children: includeChildren,
                });
                for (const child of result.children ?? []) {
                  if (!seen.has(child.id)) {
                    queue.push(child);
                    seen.add(child.id);
                  }
                }
                if (result.id !== null) {
                  if (result.added === false) existing++;
                  else saved++;
                }
              } catch (e) {
                failures.push(page.title + " · " + (e as Error).message);
              }
            }
            setStep("");
            if (!saved && !existing) {
              refresh();
              throw new Error(
                failures.join(" ") ||
                  "None of the selected pages contain study material.",
              );
            }
            refresh(
              count(saved, "page saved", "pages saved") +
                ". " +
                (existing
                  ? count(
                      existing,
                      "page already imported",
                      "pages already imported",
                    ) + ". "
                  : "") +
                (failures.join(" ") ||
                  "Choose a page to generate suggestions."),
            );
            close();
          });
        }}
      >
        <label className="checkbox">
          <input
            type="checkbox"
            checked={includeChildren}
            onChange={(e) => setIncludeChildren(e.target.checked)}
            disabled={busy}
          />
          Include subpages
        </label>
        <p className="note">
          After importing, select Generate with AI on the page you want to
          study.
          {mcp && " You can include images attached to the page."}
        </p>
        <Warning message={action.error} />
        <div className="actions right">
          <button
            type="button"
            className="plain"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            className="primary"
            disabled={!picked.length || busy || addingDeck}
          >
            {action.busy ? (
              <>
                <Spinner />
                {step}
              </>
            ) : (
              "Import " + count(picked.length, "page", "pages")
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
