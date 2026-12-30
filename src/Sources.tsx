import { type ReactNode, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronRight,
  ExternalLink,
  ClipboardPaste,
  File,
  Gem,
  Globe,
  Link2,
  NotebookText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Unlink2,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  count,
  formatTime,
  type Deck,
  type Draft,
  type Home,
  type Refresh,
  type User,
  useAction,
  useResource,
} from "./data";
import {
  NotionPageList,
  type NotionPage,
  type PageResults,
} from "./NotionPageList";
import {
  DeckSelect,
  DraftFields,
  draftValues,
  Evidence,
  FormButtons,
  Loading,
  Modal,
  Spinner,
  Warning,
} from "./ui";
import { MathText } from "./MathText";
import { CardChart } from "./CardChart";
import { ObsidianSource } from "./ObsidianSource";
import { PdfSource } from "./PdfSource";
import { WebSource } from "./WebSource";
import { readNote } from "./reading";

export type Source = {
  id: number;
  deck_id: number;
  title: string;
  url: string | null;
  provider: "text" | "notion" | "web" | "pdf" | "obsidian";
  path: string | null;
  status: "ready" | "pending" | "revoked" | "empty";
  changed: boolean;
  checked_at: string;
  cards: number;
  images: number;
  revision: string;
  generating: boolean;
  generation_id: string | null;
  generation_error: string | null;
  pending: number;
};
type Proposal = Draft & {
  id: number;
  source_id: number;
  title: string;
  url: string | null;
  deck_id: number;
  reason: string;
  excerpt: string;
  action: "create" | "revise" | "replace" | "flag";
  previous: string | null;
};
type Index = {
  sources: Source[];
  proposals: Proposal[];
  connection: { workspace: string; kind: string } | null;
};
type Overlay =
  | "text"
  | "pdf"
  | "obsidian"
  | { web: string }
  | "connect"
  | "pick"
  | "disconnect"
  | "webhook"
  | { passages: Source }
  | { remove: Source }
  | { edit: Proposal };
type Shared = { close: () => void; refresh: Refresh };
export type NewProps = Shared & { decks: Deck[] };
const formats = {
  text: { icon: ClipboardPaste, name: "Text", color: "mint" },
  pdf: { icon: File, name: "PDF", color: "rose" },
  web: { icon: Globe, name: "Web page", color: "sky" },
  obsidian: { icon: Gem, name: "Obsidian", color: "lilac" },
  notion: { icon: NotebookText, name: "Notion", color: "lilac" },
};
const labels = {
  create: "New",
  revise: "Revision",
  replace: "Replacement",
  flag: "Conflict",
};
const endpoint = (s: Source) => "/sources/" + s.id;
const browseSections = {
  private: "Private",
  shared: "Shared",
  favorites: "Favorites",
  recent: "Recent",
};
type BrowseSection = keyof typeof browseSections;
type PageLocation = { section: BrowseSection } | { query: string };

function Connect({ close, refresh }: Shared) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Connect to Notion" close={close}>
      <div className="stack">
        <p>
          Authorize access in Notion, then choose the pages you want to study.
          Memoraize only reads your pages.
        </p>
        <p className="note">
          Notion may grant access to other pages in your workspace. Memoraize
          saves only the pages you choose to import.
        </p>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const { url } = await api<{ url: string }>(
                "/notion/connect",
                "POST",
              );
              window.location.assign(url);
            })
          }
        >
          {busy ? <Spinner /> : <Link2 size={18} />}Continue to Notion
          <ArrowRight size={17} />
        </button>
        <details>
          <summary>Use an internal integration</summary>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const value = new FormData(e.currentTarget).get("token");
              void run(async () => {
                await api("/notion/token", "PUT", { value });
                refresh("Notion connected. Choose pages to import.");
                close();
              });
            }}
          >
            <p className="note">
              Share your pages with a read-only{" "}
              <a
                className="link"
                href="https://www.notion.so/my-integrations"
                target="_blank"
                rel="noreferrer"
              >
                internal integration
              </a>{" "}
              and paste the token below. The server encrypts the token before
              storing it.
            </p>
            <label>
              Integration token
              <input
                name="token"
                type="password"
                required
                autoComplete="off"
                maxLength={600}
              />
            </label>
            <button disabled={busy} className="secondary">
              Connect with token
            </button>
          </form>
        </details>
        <Warning message={error} />
      </div>
    </Modal>
  );
}
function WebhookSetup({ close }: { close: () => void }) {
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [configured, setConfigured] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <Modal title="Change notifications" close={close}>
      <div className="stack">
        <p>
          If you manage a Notion integration, you can enable notifications to
          flag changed pages for the next sync. You can also sync manually.
        </p>
        {!url && !configured && (
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await api<{ url: string; configured?: boolean }>(
                  "/notion/webhook/setup",
                  "POST",
                );
                if (result.configured) setConfigured(true);
                else setUrl(result.url);
              })
            }
          >
            Start verification
          </button>
        )}
        {configured && !code && (
          <p className="valid">The server already has a verification key.</p>
        )}
        {url && !code && (
          <>
            <p className="note">
              Within 15 minutes, open the Webhooks tab of your{" "}
              <a
                className="link"
                href="https://www.notion.so/my-integrations"
                target="_blank"
                rel="noreferrer"
              >
                Notion integration
              </a>{" "}
              and subscribe to page events. Use this URL and keep this window
              open.
            </p>
            <label>
              Webhook URL
              <textarea
                readOnly
                value={url}
                rows={3}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await api<{ code: string }>(
                    "/notion/webhook/verify",
                    "POST",
                  );
                  setCode(result.code);
                })
              }
            >
              Get verification code
            </button>
          </>
        )}
        {code && (
          <>
            <p>
              Paste the code into Notion’s verification field before closing
              this window. The code appears only once. Keep it private.
            </p>
            <label>
              Verification code
              <input
                type="password"
                readOnly
                value={code}
                autoComplete="off"
                onFocus={(e) => e.target.select()}
              />
            </label>
            <button
              className="secondary"
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(code);
                  setConfigured(true);
                })
              }
            >
              {configured ? "Copied" : "Copy code"}
            </button>
          </>
        )}
        <Warning message={error} />
      </div>
    </Modal>
  );
}

function TextSource({ decks, refresh, close }: NewProps) {
  const [deck, setDeck] = useState(decks[0].id);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [method, setMethod] = useState("later");
  const { busy, run, error, setError } = useAction();
  const firstLine = text.trim().split("\n", 1)[0].slice(0, 80);
  return (
    <Modal
      title="Paste text"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) {
            setError("Paste some text or choose a file to import.");
            return;
          }
          if (text.length > 60000) {
            setError(new ApiError("source_large").message);
            return;
          }
          if (
            method === "manual" &&
            !text.split("\n").some((line) => /\S.*::.*\S/.test(line))
          ) {
            setError("Use the format question :: answer on each line.");
            return;
          }
          void run(async () => {
            const { id } = await api<{ id: number }>("/sources", "POST", {
              provider: "text",
              deck_id: deck,
              title: title.trim() || firstLine,
              text,
            });
            if (method === "later") {
              refresh(
                "Note saved. Generate suggestions whenever you’re ready.",
              );
              close();
              return;
            }
            try {
              const { added } = await api<{ added: number }>(
                "/sources/" + id + "/generate?method=manual",
                "POST",
              );
              if (added) window.location.hash = "/sources?tab=drafts";
              refresh(
                added
                  ? count(added, "suggestion created.", "suggestions created.")
                  : "No new suggestions. Check your existing cards.",
              );
            } catch (e) {
              refresh("Note saved. " + (e as Error).message);
            }
            close();
          });
        }}
      >
        <label>
          Note text
          <textarea
            data-initial-focus
            rows={7}
            required
            value={text}
            placeholder={
              method === "manual"
                ? "What is the capital of Peru? :: Lima"
                : "Paste the passage you want to study…"
            }
            onChange={(e) => setText(e.target.value)}
          />
          <small>
            {text.length.toLocaleString("en-US")} / 60,000 characters
          </small>
        </label>
        <label className="file">
          <Upload size={16} />
          Open .txt or .md
          <input
            type="file"
            accept=".md,.txt,text/plain,text/markdown"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = "";
              void run(async () => {
                setText(await readNote(file));
                if (!title)
                  setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 80));
              });
            }}
          />
        </label>
        <label>
          Note title · optional
          <input
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={firstLine || "Uses the first line of your text"}
          />
        </label>
        <DeckSelect decks={decks} value={deck} change={setDeck} />
        <label>
          Import method
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="later">Save and generate later</option>
            <option value="manual">Q&amp;A pairs (no AI)</option>
          </select>
        </label>
        {method === "manual" && (
          <p className="note">
            Enter one question :: answer pair per line, up to 100 pairs. Lines
            without :: are skipped.
          </p>
        )}
        <Warning message={error} />
        <FormButtons
          busy={busy}
          label={busy ? "Importing…" : "Import"}
          close={close}
        />
      </form>
    </Modal>
  );
}
function Pick({ decks, refresh, close, mcp }: NewProps & { mcp: boolean }) {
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
      title="Choose pages"
      close={() => {
        if (!busy) close();
      }}
    >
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
function Generate({
  source,
  close,
  confirm,
}: {
  source: Source;
  close: () => void;
  confirm: (includeImages: boolean) => void;
}) {
  const [images, setImages] = useState(
    source.images > 0 && source.images <= 12,
  );
  return (
    <Modal title="Generate with AI" close={close}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          confirm(images);
        }}
      >
        <div className="generation-summary">
          <Sparkles size={18} />
          <div>
            <strong>{source.title}</strong>
            <p className="note">GPT-6.1 Terra · High reasoning effort</p>
          </div>
        </div>
        <p>
          OpenAI will receive this note and up to 45 related cards or
          suggestions. Your API account will be charged for this request.
        </p>
        {source.images > 0 &&
          (source.images > 12 ? (
            <p className="note">
              This page has {source.images} images. To include them, split the
              note into pages with up to 12 images each. This request will use
              only the text.
            </p>
          ) : (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={images}
                onChange={(event) => setImages(event.target.checked)}
              />
              Include {count(source.images, "Notion image", "Notion images")}
            </label>
          ))}
        <p className="note">
          Track progress in My sources. Suggestions become cards only after you
          approve them.
        </p>
        <FormButtons close={close} busy={false} label="Confirm generation" />
      </form>
    </Modal>
  );
}

type Passage = { text: string; cards: string[]; suggestions: string[] };
function Material({ source, close }: { source: Source; close: () => void }) {
  const { data, error, refresh } = useResource<Passage[]>(
    endpoint(source) + "/passages",
  );
  const [unlinked, filter] = useState(false);
  const missing = (p: Passage) => !p.cards.length && !p.suggestions.length;
  return (
    <Modal title="Source passages" close={close}>
      <div>
        <h3>{source.title}</h3>
        <p className="note">
          Each link shows which passage a card came from. The same idea may
          appear in other passages.
        </p>
      </div>
      {source.changed && (
        <p className="warning">
          This page has changed. Sync to see the latest version.
        </p>
      )}
      <Warning message={error} retry={refresh} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={unlinked}
              onChange={(e) => filter(e.target.checked)}
            />
            Unlinked passages only ({data.filter(missing).length} of{" "}
            {data.length})
          </label>
          <div className="passages">
            {data
              .filter((p) => !unlinked || missing(p))
              .map((p, i) => (
                <article key={i}>
                  <p>{p.text}</p>
                  {p.cards.map((card, j) => (
                    <small key={j}>
                      <b>Card</b> · {card}
                    </small>
                  ))}
                  {p.suggestions.map((card, j) => (
                    <small key={j}>
                      <b>Suggestion</b> · {card}
                    </small>
                  ))}
                  {missing(p) && <small>Unlinked</small>}
                </article>
              ))}
            {unlinked && !data.some(missing) && <p>All passages have links.</p>}
          </div>
        </>
      )}
    </Modal>
  );
}

function SourceRow({
  source,
  deck,
  user,
  open,
  refresh,
}: {
  source: Source;
  deck?: Deck;
  user: User;
  open: (value: Overlay) => void;
  refresh: Refresh;
}) {
  const sync = useAction();
  const generation = useAction();
  const [ask, setAsk] = useState<Source | null>(null);
  const notion = source.provider === "notion";
  const { icon: SourceIcon, name, color } = formats[source.provider];
  const pending = source.status === "pending" && !source.changed;
  const generating = source.generating || generation.busy;
  const busy = generating || sync.busy;
  const failure =
    source.generation_error && !source.changed && source.status !== "revoked"
      ? new ApiError(source.generation_error).message
      : "";
  const path = endpoint(source);
  function generate(confirmation?: {
    revision: string;
    previous_generation: string | null;
    include_images: boolean;
  }) {
    const method = confirmation ? "ai" : "manual";
    setAsk(null);
    void generation.run(async () => {
      try {
        const { added } = await api<{ added: number }>(
          path + "/generate?method=" + method,
          "POST",
          confirmation,
        );
        refresh(
          added
            ? count(added, "suggestion created.", "suggestions created.")
            : "No new suggestions for this note.",
        );
      } catch (err) {
        refresh();
        throw err;
      }
    });
  }
  return (
    <article className="source">
      <div className="row">
        <span className={"deck-icon " + color}>
          <SourceIcon />
        </span>
        <div className="grow">
          <strong>
            {source.url ? (
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.title} <ExternalLink size={14} />
              </a>
            ) : (
              source.title
            )}
          </strong>
          {source.path && <small>{source.path}</small>}
          <small>
            {name} · {deck?.title} · {count(source.cards, "card", "cards")} ·{" "}
            {count(source.pending, "suggestion", "suggestions")}
            {source.images > 0 &&
              " · " + count(source.images, "image", "images")}
          </small>
        </div>
        <button
          className="plain icon"
          disabled={busy}
          aria-label="Remove source"
          onClick={() => open({ remove: source })}
        >
          <Trash2 />
        </button>
      </div>
      <div className="source-sub">
        <div className="meta" role="status">
          {generating
            ? "Generating suggestions…"
            : source.status === "revoked"
              ? "Access lost. Linked cards are paused."
              : source.changed
                ? "Changes detected. Sync this page."
                : source.status === "empty"
                  ? "No study material on this page. Import its subpages."
                  : failure
                    ? "Generation interrupted"
                    : pending
                      ? "Ready to generate"
                      : source.pending
                        ? "Suggestions available"
                        : "No pending suggestions"}{" "}
          · {notion ? "Synced" : "Imported"} on{" "}
          {formatTime(source.checked_at, user.timezone)}
        </div>
        <div className="actions">
          {source.provider === "web" && source.url && (
            <button
              className="secondary compact"
              disabled={busy}
              onClick={() => open({ web: source.url! })}
            >
              <RefreshCw size={15} /> Reimport
            </button>
          )}
          {notion && (
            <button
              className="secondary compact"
              disabled={busy}
              onClick={() =>
                void sync.run(async () => {
                  const result = await api<{ changed: boolean; empty?: true }>(
                    path + "/sync",
                    "POST",
                  );
                  refresh(
                    result.empty
                      ? "This page has no study material of its own. Import its subpages."
                      : result.changed
                        ? "Content updated. Generate suggestions for the new version."
                        : "Page synced.",
                  );
                })
              }
            >
              <RefreshCw size={15} />
              Sync
            </button>
          )}
          {!generating &&
            !source.changed &&
            (source.status === "pending" || source.status === "ready") &&
            (user.has_key ? (
              <button
                className={pending ? "primary compact" : "secondary compact"}
                disabled={busy}
                onClick={() => setAsk(source)}
              >
                <Sparkles size={15} />
                Generate with AI
              </button>
            ) : (
              <a className="link" href="#/settings">
                Set up OpenAI API key <ArrowRight size={15} />
              </a>
            ))}
          {!generating && pending && (
            <button
              className="secondary compact"
              disabled={busy}
              onClick={() => generate()}
            >
              Read :: pairs
            </button>
          )}
          {source.status !== "revoked" && source.status !== "empty" && (
            <button
              className="plain compact"
              onClick={() => open({ passages: source })}
            >
              View passages
            </button>
          )}
          {source.pending > 0 &&
            !source.changed &&
            source.status !== "revoked" && (
              <a
                className="link"
                href={"#/sources?tab=drafts&source=" + source.id}
              >
                Review <ArrowRight size={15} />
              </a>
            )}
          {busy && <Spinner />}
        </div>
        {ask && (
          <Generate
            source={ask}
            close={() => setAsk(null)}
            confirm={(images) =>
              generate({
                revision: ask.revision,
                previous_generation: ask.generation_id,
                include_images: images,
              })
            }
          />
        )}
        <Warning
          message={
            sync.error || (!generating && (generation.error || failure)) || ""
          }
        />
      </div>
    </article>
  );
}
function Suggestion({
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

export function Sources({
  home,
  user,
  refresh,
  revision,
  params,
  callback,
}: {
  home: Home;
  user: User;
  refresh: Refresh;
  revision: number;
  params: URLSearchParams;
  callback: string | null;
}) {
  const {
    data,
    error,
    refresh: retry,
  } = useResource<Index>("/sources", revision);
  const generating = data?.sources.some((s) => s.generating);
  useEffect(() => {
    if (!generating) return;
    const timer = window.setTimeout(() => {
      if (!document.hidden) retry();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [data, generating, retry]);
  const [overlay, open] = useState<Overlay | null>(
    callback === "ok" ? "pick" : null,
  );
  const [checked, check] = useState<number[]>([]);
  const [keep, setKeep] = useState(true);
  const [authorizing, showNotice] = useState(callback === "error");
  const action = useAction();
  const tab = params.get("tab") === "drafts";
  const filter = Number(params.get("source"));
  function close() {
    if (action.busy) return;
    open(null);
    action.setError("");
    setKeep(true);
  }
  function resolve(ids: number[], accept: boolean, edit?: Draft) {
    void action.run(async () => {
      await api("/proposals/resolve", "POST", { ids, accept, edit });
      check((c) => c.filter((id) => !ids.includes(id)));
      refresh(
        accept
          ? count(ids.length, "card approved.", "cards approved.")
          : count(
              ids.length,
              "suggestion discarded.",
              "suggestions discarded.",
            ),
      );
      open(null);
    });
  }
  if (error) return <Warning message={error} retry={retry} />;
  if (!data) return <Loading />;
  const shared = { close, refresh };
  const config = { ...shared, decks: home.decks };
  const drafts = data.proposals.filter(
    (p) => !filter || p.source_id === filter,
  );
  const selectable = drafts
    .filter((p) => p.action === "create")
    .map((p) => p.id);
  const selected = selectable.filter((id) => checked.includes(id));
  const dialogError = <Warning message={action.error} />;
  let modal: ReactNode;
  if (overlay === "connect") modal = <Connect {...shared} />;
  else if (overlay === "webhook") modal = <WebhookSetup close={close} />;
  else if (overlay === "text") modal = <TextSource {...config} />;
  else if (overlay === "pdf") modal = <PdfSource {...config} />;
  else if (overlay === "obsidian")
    modal = <ObsidianSource {...config} sources={data.sources} />;
  else if (overlay === "pick")
    modal = data.connection && (
      <Pick {...config} mcp={data.connection.kind === "mcp"} />
    );
  else if (overlay === "disconnect")
    modal = (
      <Modal title="Disconnect Notion?" close={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api("/notion/connection", "DELETE");
              refresh("Notion disconnected.");
              close();
            });
          }}
        >
          <p>
            Memoraize will remove your saved credentials and pause linked cards.
            You can reconnect or remove the source and keep the cards.
          </p>
          {dialogError}
          <FormButtons
            close={close}
            danger
            busy={action.busy}
            label="Disconnect"
          />
        </form>
      </Modal>
    );
  else if (overlay && "web" in overlay)
    modal = (
      <WebSource {...config} sources={data.sources} initialUrl={overlay.web} />
    );
  else if (overlay && "passages" in overlay)
    modal = <Material source={overlay.passages} close={close} />;
  else if (overlay && "edit" in overlay)
    modal = (
      <Modal title="Edit suggestion" close={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            resolve([overlay.edit.id], true, draftValues(e.currentTarget));
          }}
        >
          <DraftFields draft={overlay.edit} />
          <Evidence
            excerpt={overlay.edit.excerpt}
            title={overlay.edit.title}
            url={overlay.edit.url}
          />
          {dialogError}
          <FormButtons
            close={close}
            busy={action.busy}
            label="Save and approve"
          />
        </form>
      </Modal>
    );
  else if (overlay && "remove" in overlay)
    modal = (
      <Modal title="Remove source?" close={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api(endpoint(overlay.remove) + "?keep=" + keep, "DELETE");
              refresh("Source removed.");
              close();
            });
          }}
        >
          <p>
            Memoraize will remove passages and suggestions from “
            {overlay.remove.title}”. The original material will stay intact.
          </p>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={keep}
              onChange={(e) => setKeep(e.target.checked)}
            />
            Keep approved cards in the library
          </label>
          {dialogError}
          <FormButtons
            close={close}
            danger
            busy={action.busy}
            label={keep ? "Remove source" : "Remove source and cards"}
          />
        </form>
      </Modal>
    );
  return (
    <>
      <div className="page-title">
        <h1>Sources</h1>
        <p>Choose what you’d like to turn into cards.</p>
      </div>
      {!tab && (
        <div
          className="import-options"
          role="group"
          aria-label="Import sources"
        >
          {(["text", "pdf", "web", "obsidian"] as const).map((provider) => {
            const { icon: Icon, name, color } = formats[provider];
            return (
              <button
                className="panel"
                key={provider}
                onClick={() =>
                  open(provider === "web" ? { web: "" } : provider)
                }
              >
                <span className={"deck-icon " + color}>
                  <Icon size={21} />
                </span>
                {provider === "text" ? "Paste text" : name}
                <ChevronRight size={16} />
              </button>
            );
          })}
        </div>
      )}
      {authorizing && (
        <div className="warning">
          Couldn’t connect to Notion. Try again.
          <button
            className="icon plain"
            aria-label="Dismiss notice"
            onClick={() => showNotice(false)}
          >
            <X />
          </button>
        </div>
      )}
      {!tab && (
        <section className="panel connection">
          <span className="deck-icon lilac">
            <NotebookText size={22} />
          </span>
          <div className="grow">
            <h3>Notion</h3>
            <p>
              {data.connection
                ? "Connected · " + data.connection.workspace
                : "Import pages and track changes to your notes."}
            </p>
            {data.connection && (
              <a className="link" href="#/settings">
                {user.sync_days === 1
                  ? "Daily sync"
                  : user.sync_days
                    ? `Sync every ${user.sync_days} days`
                    : "Manual sync"}{" "}
                <ChevronRight size={15} />
              </a>
            )}
          </div>
          {data.connection ? (
            <div className="actions">
              {data.connection.kind !== "mcp" && (
                <button
                  className="plain compact"
                  onClick={() => open("webhook")}
                >
                  Webhook
                </button>
              )}
              <button className="primary" onClick={() => open("pick")}>
                <Plus size={17} />
                Choose pages
              </button>
              <button
                className="plain icon"
                aria-label="Disconnect Notion"
                title="Disconnect Notion"
                onClick={() => open("disconnect")}
              >
                <Unlink2 />
              </button>
            </div>
          ) : (
            <button className="primary" onClick={() => open("connect")}>
              <Link2 size={18} />
              Connect Notion
            </button>
          )}
        </section>
      )}
      <div className="source-tabs">
        <a href="#/sources" aria-current={!tab ? "page" : undefined}>
          My sources <b>{data.sources.length}</b>
        </a>
        <a href="#/sources?tab=drafts" aria-current={tab ? "page" : undefined}>
          Suggestions <b>{data.proposals.length}</b>
        </a>
      </div>
      {!overlay && dialogError}
      {tab ? (
        <div className="stack">
          {filter > 0 && (
            <a className="link" href="#/sources?tab=drafts">
              View all sources
            </a>
          )}
          {selectable.length > 0 && (
            <div className="between select-line">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={selected.length === Math.min(selectable.length, 100)}
                  onChange={() =>
                    check(
                      selected.length === Math.min(selectable.length, 100)
                        ? []
                        : selectable.slice(0, 100),
                    )
                  }
                />
                Select new
              </label>
              <button
                className="secondary compact"
                disabled={!selected.length || action.busy}
                onClick={() => resolve(selected, true)}
              >
                <CheckCheck size={17} />
                Approve ({selected.length})
              </button>
            </div>
          )}
          {drafts.length ? (
            drafts.map((p) => (
              <Suggestion
                key={p.id}
                busy={action.busy}
                proposal={p}
                checked={checked.includes(p.id)}
                open={open}
                resolve={resolve}
                select={() =>
                  check(
                    checked.includes(p.id)
                      ? checked.filter((id) => id !== p.id)
                      : [...checked, p.id].slice(0, 100),
                  )
                }
              />
            ))
          ) : (
            <div className="panel empty">
              <Sparkles size={28} />
              <h3>{generating ? "Generating suggestions" : "All caught up"}</h3>
              <p>New suggestions will appear here.</p>
              <a className="link" href="#/sources">
                View my sources <ArrowRight size={15} />
              </a>
            </div>
          )}
        </div>
      ) : data.sources.length ? (
        <section className="panel rows">
          {data.sources.map((s) => (
            <SourceRow
              key={s.id}
              source={s}
              deck={home.decks.find((d) => d.id === s.deck_id)}
              open={open}
              user={user}
              refresh={refresh}
            />
          ))}
        </section>
      ) : (
        <section className="panel empty">
          <span className="deck-icon mint">
            <NotebookText />
          </span>
          <h3>Your study notes</h3>
          <p>Add a source above. You decide which suggestions become cards.</p>
        </section>
      )}
      {modal}
    </>
  );
}
