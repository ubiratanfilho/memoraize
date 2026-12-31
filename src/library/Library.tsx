import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  FolderPlus,
  Infinity as InfinityIcon,
  LibraryBig,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  SquareCheck,
  Trash2,
} from "lucide-react";
import {
  api,
  count,
  formatTime,
  ratings,
  type Card,
  type Color,
  type Deck,
  type Home,
  type Rating,
  type Refresh,
  type Start,
  type User,
  totalDue,
  useAction,
  useResource,
} from "../data";
import {
  colorLabels,
  DeckIcon,
  DeckSelect,
  DraftFields,
  draftValues,
  Evidence,
  FormButtons,
  Loading,
  Modal,
  Warning,
} from "../components/ui";
import { MathText } from "../components/MathText";

export type Editor =
  { type: "deck"; deck?: Deck } | { type: "card"; card?: Card; deck: number };
export function DeckForm({
  deck,
  canDelete,
  close,
  refresh,
  onDeleted,
}: {
  deck?: Deck;
  canDelete: boolean;
  close: () => void;
  refresh: Refresh;
  onDeleted: (deckId: number) => void;
}) {
  const [color, setColor] = useState<Color>(deck?.color || "mint");
  const [deleting, setDeleting] = useState(false);
  const { run, error, busy } = useAction();
  return (
    <Modal
      title={deleting ? "Delete deck?" : deck ? "Edit deck" : "New deck"}
      close={close}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const title = new FormData(e.currentTarget).get("title");
          void run(async () => {
            if (deleting && deck) {
              await api("/decks/" + deck.id + "?contents=true", "DELETE");
              onDeleted(deck.id);
            } else {
              const result = await api<{ id: number }>(
                deck ? "/decks/" + deck.id : "/decks",
                deck ? "PUT" : "POST",
                { title, color },
              );
              if (!deck) window.location.hash = "/library?deck=" + result.id;
            }
            refresh(
              deleting
                ? "Deck deleted."
                : deck
                  ? "Deck updated."
                  : "Deck created.",
            );
            close();
          });
        }}
      >
        {deleting && deck ? (
          <>
            <p>
              “{deck.title}” and {count(deck.total, "card", "cards")} will leave
              your library. Memoraize will also remove the sources and
              suggestions linked to this deck.
            </p>
            <p className="note">
              Your review history and original materials will stay intact.
            </p>
          </>
        ) : (
          <>
            <label>
              Deck name
              <input
                defaultValue={deck?.title}
                name="title"
                maxLength={80}
                required
                placeholder="e.g. Statistics"
              />
            </label>
            <fieldset>
              <legend>Color and icon</legend>
              <div className="colors">
                {(Object.keys(colorLabels) as Color[]).map((c) => (
                  <button
                    key={c}
                    aria-label={colorLabels[c]}
                    type="button"
                    aria-pressed={c === color}
                    onClick={() => setColor(c)}
                  >
                    <DeckIcon color={c} />
                    {c === color && <Check size={14} />}
                  </button>
                ))}
              </div>
            </fieldset>
            {deck && canDelete && (
              <button
                className="link red"
                type="button"
                onClick={() => setDeleting(true)}
              >
                <Trash2 size={17} />
                Delete deck
              </button>
            )}
            {deck && !canDelete && (
              <p className="note">
                Create another deck before deleting this one.
              </p>
            )}
          </>
        )}
        <Warning message={error} />
        <FormButtons
          close={close}
          danger={deleting}
          label={
            deleting ? "Delete deck and cards" : deck ? "Save" : "Create deck"
          }
          busy={busy}
        />
      </form>
    </Modal>
  );
}

export function CardForm({
  editor,
  decks,
  close,
  refresh,
}: {
  editor: Extract<Editor, { type: "card" }>;
  decks: Deck[];
  close: () => void;
  refresh: Refresh;
}) {
  const { card } = editor;
  const [deck, setDeck] = useState(editor.deck);
  const [deleting, setDeleting] = useState(false);
  const { run, error, busy } = useAction();
  function change(status: "removed" | "active" | "paused") {
    if (!card) return;
    void run(async () => {
      await api("/cards/" + card.id, "PATCH", {
        version: card.version,
        status,
      });
      refresh(
        status === "removed"
          ? "Card removed."
          : status === "active"
            ? "Card resumed."
            : "Card paused.",
      );
      close();
    });
  }
  return (
    <Modal
      title={deleting ? "Remove card?" : card ? "Edit card" : "New card"}
      close={close}
    >
      {deleting && card ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            change("removed");
          }}
        >
          <p>
            “<MathText text={card.question} />” will be removed from your
            library and review queue. Your review history will stay intact.
          </p>
          <Warning message={error} />
          <FormButtons close={close} label="Remove" danger busy={busy} />
        </form>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const values = {
              ...draftValues(e.currentTarget),
              deck_id: deck,
              version: card?.version,
              reset: new FormData(e.currentTarget).has("reset"),
            };
            void run(async () => {
              await api(
                card ? "/cards/" + card.id : "/cards",
                card ? "PUT" : "POST",
                values,
              );
              refresh(card ? "Card updated." : "Card created.");
              close();
            });
          }}
        >
          <DeckSelect decks={decks} value={deck} change={setDeck} />
          <DraftFields draft={card} />
          {card && (
            <>
              <Evidence
                title={card.source_title}
                url={card.source_url}
                excerpt={card.excerpt}
              />
              {card.due_at && (
                <label className="checkbox">
                  <input type="checkbox" name="reset" />
                  Reset intervals if the concept has changed
                </label>
              )}
              <div className="between">
                <button
                  className="link"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    change(card.status === "active" ? "paused" : "active")
                  }
                >
                  {card.status === "active" ? (
                    <>
                      <Pause size={16} />
                      Pause card
                    </>
                  ) : (
                    <>
                      <Play size={16} />
                      Resume card
                    </>
                  )}
                </button>
                <button
                  className="link red"
                  type="button"
                  onClick={() => setDeleting(true)}
                >
                  <Trash2 size={16} />
                  Remove
                </button>
              </div>
            </>
          )}
          <Warning message={error} />
          <FormButtons
            close={close}
            label={card ? "Save changes" : "Create card"}
            busy={busy}
          />
        </form>
      )}
    </Modal>
  );
}

const recallGroups = [
  { key: "remembered", label: "Recalled", color: "mint" },
  { key: "forgotten", label: "Forgotten", color: "peach" },
  { key: "unseen", label: "Unseen", color: "gray" },
] as const;
type Recall = (typeof recallGroups)[number]["key"];

function RatingLabel({ rating }: { rating: Rating }) {
  const Icon = rating === 1 ? RotateCcw : Check;
  return (
    <b className={"rating-label " + (rating === 1 ? "peach" : "mint")}>
      <Icon size={15} />
      {ratings[rating - 1].name}
    </b>
  );
}

function Pagination({
  page,
  setPage,
  size,
  total,
  loading,
}: {
  page: number;
  setPage: (page: number) => void;
  size: number;
  total: number;
  loading: boolean;
}) {
  const first = page * size + 1;
  const last = Math.min(total, (page + 1) * size);
  return (
    <div className="between pagination">
      <small aria-live="polite">
        {first === last ? first : first + "–" + last} of {total}
      </small>
      {total > size && (
        <div className="actions">
          <button
            className="secondary icon"
            aria-label="Previous page"
            disabled={!page || loading}
            onClick={() => setPage(page - 1)}
          >
            <ArrowLeft />
          </button>
          <button
            className="secondary icon"
            aria-label="Next page"
            disabled={last >= total || loading}
            onClick={() => setPage(page + 1)}
          >
            <ArrowRight />
          </button>
        </div>
      )}
    </div>
  );
}

type Review = {
  id: number;
  rating: Rating;
  reviewed_at: string;
  total: number;
};

function CardHistory({
  card,
  timezone,
  close,
  edit,
}: {
  card: Card;
  timezone: string;
  close: () => void;
  edit: () => void;
}) {
  const [page, setPage] = useState(0);
  const size = 8;
  const { data, error, refresh, loading } = useResource<Review[]>(
    "/cards/" + card.id + "/reviews?offset=" + page * size,
  );
  const total = data?.[0]?.total ?? 0;
  return (
    <Modal title="Rating history" close={close}>
      <strong>
        <MathText text={card.question} />
      </strong>
      <Warning message={error} retry={refresh} />
      {!data && !error && <Loading />}
      {data &&
        (total ? (
          <div className="card-history">
            <small>{count(total, "rating", "ratings")}</small>
            {!card.last_rating && (
              <p className="note">
                These ratings are from before the intervals were reset.
              </p>
            )}
            <ol>
              {data.map((review) => (
                <li key={review.id} className="between">
                  <time dateTime={review.reviewed_at}>
                    {new Date(review.reviewed_at).toLocaleString("en-US", {
                      timeZone: timezone,
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </time>
                  <RatingLabel rating={review.rating} />
                </li>
              ))}
            </ol>
            {total > size && (
              <Pagination
                page={page}
                setPage={setPage}
                size={size}
                total={total}
                loading={loading}
              />
            )}
          </div>
        ) : (
          <p>No ratings yet.</p>
        ))}
      {card.status === "paused" ? (
        <p>Card paused.</p>
      ) : (
        card.due_at && (
          <p>Next review scheduled for {formatTime(card.due_at, timezone)}.</p>
        )
      )}
      <div className="actions right">
        <button className="plain compact" onClick={close}>
          Back to list
        </button>
        <button className="secondary compact" onClick={edit}>
          <Pencil size={16} />
          Edit card
        </button>
      </div>
    </Modal>
  );
}

export function Library({
  home,
  user,
  initial,
  edit,
  start,
  revision,
  refreshHome,
}: {
  home: Home;
  user: User;
  initial: number;
  edit: (editor: Editor) => void;
  start: Start;
  revision: number;
  refreshHome: Refresh;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [recall, setRecall] = useState<Recall | "">("");
  const [history, setHistory] = useState<Card>();
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<Map<number, Card> | null>(null);
  const [confirm, setConfirm] = useState(false);
  const selectedDeck = useRef<HTMLAnchorElement>(null);
  const removal = useAction();
  useEffect(() => {
    if (search.trim() === query) return;
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [search, query]);
  const deck =
    home.decks.length === 1
      ? home.decks[0]
      : home.decks.find((d) => d.id === initial);
  const selected = deck?.id || 0;
  useEffect(() => {
    selectedDeck.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [selected]);
  const { total, canContinue } = totalDue(home, deck?.id ?? null);
  const summary = useResource<Record<Recall, number>>(
    "/cards/summary" + (deck ? "?deck_id=" + deck.id : ""),
    revision,
  );
  const counts = summary.data;
  const seen = counts ? counts.remembered + counts.forgotten : 0;
  const cardCount = counts && seen + counts.unseen;
  const activeGroup = recallGroups.find((group) => group.key === recall);
  function filterRecall(value: Recall | "") {
    setRecall(value === recall ? "" : value);
    setPage(0);
  }
  const size = 40;
  const params = new URLSearchParams({
    offset: String(page * size),
    search: query,
    status,
    recall,
  });
  if (selected) params.set("deck_id", String(selected));
  const { data, loading, error, refresh } = useResource<Card[]>(
    "/cards?" + params,
    revision,
  );
  const n = data?.[0]?.total || 0;
  const visibleSelected =
    !!data?.length && data.every((c) => selection?.has(c.id));
  const selectedCount = selection?.size ?? 0;
  function choose(cards: Card[], checked: boolean) {
    setSelection((previous) => {
      if (!previous) return previous;
      const next = new Map(previous);
      for (const card of cards) {
        if (!checked) next.delete(card.id);
        else if (next.size < 1000) next.set(card.id, card);
      }
      return next;
    });
  }
  function removeSelected() {
    if (!selection?.size) return;
    void removal.run(async () => {
      const result = await api<{ removed: number }>("/cards/remove", "POST", {
        cards: Array.from(selection.values(), ({ id, version }) => ({
          id,
          version,
        })),
      });
      setConfirm(false);
      setSelection(null);
      refreshHome(count(result.removed, "card removed.", "cards removed."));
    });
  }
  useEffect(() => {
    if (page && !loading && data?.length === 0) setPage((p) => p - 1);
  }, [data, loading, page]);
  return (
    <>
      <div className="page-title between">
        <div>
          <h1>Library</h1>
          <p>
            {count(home.decks.length, "deck", "decks")} ·{" "}
            {count(
              home.decks.reduce((n, d) => n + d.total, 0),
              "card",
              "cards",
            )}
          </p>
        </div>
        <button className="secondary" onClick={() => edit({ type: "deck" })}>
          <FolderPlus size={18} />
          New deck
        </button>
      </div>
      {home.decks.length > 1 && (
        <div className="filters horizontal">
          <a
            className={!selected ? "pill selected" : "pill"}
            href="#/library"
            aria-current={!selected ? "page" : undefined}
          >
            All
          </a>
          {home.decks.map((d) => (
            <a
              href={"#/library?deck=" + d.id}
              className={selected === d.id ? "pill selected" : "pill"}
              ref={selected === d.id ? selectedDeck : null}
              aria-current={selected === d.id ? "page" : undefined}
              key={d.id}
            >
              <i className={"dot " + d.color} />
              {d.title}
            </a>
          ))}
        </div>
      )}
      <section className="panel recall-summary" aria-label="Recall summary">
        <div className="between deck-heading">
          <div className="inline">
            {deck ? (
              <DeckIcon color={deck.color} />
            ) : (
              <span className="deck-icon sky">
                <LibraryBig size={22} />
              </span>
            )}
            <div>
              <h2>{deck ? deck.title : "All decks"}</h2>
              {!!cardCount && (
                <small>
                  <b>
                    {seen} of {cardCount}
                  </b>{" "}
                  {cardCount === 1 ? "card seen" : "cards seen"}
                </small>
              )}
            </div>
            {deck && (
              <button
                className="icon plain"
                aria-label="Edit deck"
                onClick={() => edit({ type: "deck", deck })}
              >
                <Pencil />
              </button>
            )}
          </div>
          {(total > 0 || canContinue) && (
            <button className="primary" onClick={() => start(deck?.id ?? null)}>
              {canContinue ? (
                <>
                  <InfinityIcon size={18} /> Infinite mode
                </>
              ) : (
                <>
                  <Play size={16} fill="currentColor" /> Review {total}
                </>
              )}
            </button>
          )}
        </div>
        <Warning message={summary.error} retry={summary.refresh} />
        {counts && !!cardCount && (
          <>
            <div className="recall-bar" aria-hidden="true">
              {recallGroups.map(
                ({ key, color }) =>
                  counts[key] > 0 && (
                    <span
                      key={key}
                      className={color}
                      style={{ flex: counts[key] }}
                    />
                  ),
              )}
            </div>
            <div
              className="recall-filters"
              role="group"
              aria-label="Filter by latest rating"
            >
              {recallGroups.map(({ key, label, color }) => (
                <button
                  key={key}
                  className={color}
                  aria-pressed={recall === key}
                  onClick={() => filterRecall(key)}
                >
                  <b>
                    <i className="dot" />
                    {counts[key]}
                  </b>
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
      </section>
      <div className="library-filters">
        <label className="search">
          <Search size={19} />
          <input
            aria-label="Search cards"
            type="search"
            placeholder="Search cards"
            value={search}
            maxLength={180}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            setPage(0);
            setStatus(e.target.value);
          }}
        >
          <option value="">All statuses</option>
          <option value="due">Due</option>
          <option value="new">New</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
        </select>
      </div>
      <Warning message={error} retry={refresh} />
      {(selection || !!data?.length || recall) && (
        <div className="between card-selection">
          {selection ? (
            <>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={visibleSelected}
                  disabled={
                    loading ||
                    !data?.length ||
                    (selectedCount === 1000 && !visibleSelected)
                  }
                  onChange={(e) => choose(data!, e.target.checked)}
                />
                Select this page
              </label>
              <div className="actions">
                <button
                  className="plain compact"
                  onClick={() => setSelection(null)}
                >
                  Cancel selection
                </button>
                <button
                  className="secondary red compact"
                  disabled={!selectedCount}
                  onClick={() => {
                    removal.setError("");
                    setConfirm(true);
                  }}
                >
                  <Trash2 size={16} />
                  Remove ({selectedCount})
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="inline">
                <h3 aria-live="polite">
                  {activeGroup?.label ?? "Latest rating"}
                </h3>
                {recall && (
                  <button className="link" onClick={() => filterRecall("")}>
                    Clear filter
                  </button>
                )}
              </div>
              {!!data?.length && (
                <button
                  className="plain compact select-cards"
                  aria-label="Select cards"
                  onClick={() => setSelection(new Map())}
                >
                  <SquareCheck size={17} />
                  <span>Select cards</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
      {!error && (
        <div className="panel rows">
          {!data ? (
            <Loading />
          ) : !data.length ? (
            <div className="empty">
              <p>
                {query || status || recall
                  ? "No cards match your filters."
                  : "No cards here yet."}
              </p>
              {!query && !status && !recall && (
                <button
                  className="link"
                  onClick={() =>
                    edit({ type: "card", deck: selected || home.decks[0].id })
                  }
                >
                  <Plus />
                  Create a card
                </button>
              )}
            </div>
          ) : (
            data.map((card) => {
              const owner = home.decks.find((d) => d.id === card.deck_id);
              const paused = card.revoked || card.status !== "active";
              const due =
                card.due_at && Date.parse(card.due_at) <= Date.parse(home.now);
              const label = card.revoked
                ? "No access"
                : card.status === "conflict"
                  ? "Conflict"
                  : paused
                    ? "Paused"
                    : !card.due_at
                      ? "New"
                      : due
                        ? "Due"
                        : "Scheduled";
              const details = (
                <>
                  <span className="grow">
                    <strong>
                      <MathText text={card.question} />
                    </strong>
                    <small className="last-review">
                      {!deck && owner && <span>{owner.title} · </span>}
                      {card.last_rating && card.last_reviewed_at ? (
                        <>
                          <RatingLabel rating={card.last_rating} />
                          <time dateTime={card.last_reviewed_at}>
                            · {formatTime(card.last_reviewed_at, user.timezone)}
                          </time>
                        </>
                      ) : (
                        "Unseen"
                      )}
                    </small>
                  </span>
                  <span
                    className={
                      "tag " +
                      (paused
                        ? "gray"
                        : !card.due_at
                          ? "lilac"
                          : due
                            ? "peach"
                            : "mint")
                    }
                  >
                    {label}
                  </span>
                </>
              );
              return selection ? (
                <label className="row card-row checkbox" key={card.id}>
                  <input
                    type="checkbox"
                    checked={selection.has(card.id)}
                    disabled={
                      loading ||
                      (selectedCount === 1000 && !selection.has(card.id))
                    }
                    onChange={(e) => choose([card], e.target.checked)}
                  />
                  {details}
                </label>
              ) : (
                <button
                  key={card.id}
                  className="row card-row"
                  onClick={() => {
                    if (card.status === "conflict" || card.revoked)
                      window.location.hash =
                        "/sources?tab=" + (card.revoked ? "sources" : "drafts");
                    else setHistory(card);
                  }}
                >
                  {owner && <DeckIcon color={owner.color} />}
                  {details}
                  <ChevronRight size={17} />
                </button>
              );
            })
          )}
        </div>
      )}
      {history && (
        <CardHistory
          card={history}
          timezone={user.timezone}
          close={() => setHistory(undefined)}
          edit={() => {
            setHistory(undefined);
            edit({ type: "card", card: history, deck: history.deck_id });
          }}
        />
      )}
      {confirm && selection && (
        <Modal
          title={"Remove " + count(selectedCount, "card?", "cards?")}
          close={() => {
            if (!removal.busy) setConfirm(false);
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              removeSelected();
            }}
          >
            <p>
              These cards will be removed from your library and review queue.
              Your review history will stay intact.
            </p>
            <ul className="selected-cards">
              {Array.from(selection.values(), (card) => (
                <li key={card.id}>
                  <MathText text={card.question} />
                </li>
              ))}
            </ul>
            <Warning
              message={removal.error}
              retry={() => {
                setConfirm(false);
                setSelection(new Map());
                refreshHome();
              }}
            />
            <FormButtons
              close={() => setConfirm(false)}
              label="Remove selected cards"
              busy={removal.busy}
              danger
            />
          </form>
        </Modal>
      )}
      {n > 0 && (
        <Pagination
          page={page}
          setPage={setPage}
          size={size}
          total={n}
          loading={loading}
        />
      )}
    </>
  );
}
