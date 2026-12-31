import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Ellipsis,
  Flame,
  Infinity as InfinityIcon,
  Pencil,
  Plus,
  Sparkles,
} from "lucide-react";
import {
  type Deck,
  type Home,
  type Refresh,
  type Start,
  type User,
  api,
  count,
  formatNext,
  totalDue,
  useAction,
} from "./data";
import { DeckIcon, FormButtons, Modal, Warning } from "./components/ui";
import { Week } from "./Progress";

function greeting(now: string, zone: string) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: zone,
    }).format(new Date(now)),
  );
  return hour < 5 || hour >= 18
    ? "Good evening"
    : hour < 12
      ? "Good morning"
      : "Good afternoon";
}
function currentDate(date: string) {
  return new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}
export function Today({
  home,
  user,
  start,
  editDeck,
  addCard,
  refresh,
}: {
  home: Home;
  user: User;
  start: Start;
  editDeck: (deck?: Deck) => void;
  addCard: () => void;
  refresh: Refresh;
}) {
  const [limitOpen, setLimitOpen] = useState(false);
  const limit = useAction();
  const closeLimit = () => {
    if (!limit.busy) setLimitOpen(false);
  };
  const { total, fresh, due, canContinue } = totalDue(home, null);
  const limitReached = home.remaining === 0;
  const hasCards = home.decks.some((d) => d.total > 0);
  const next = home.decks
    .map((d) => d.upcoming)
    .filter((s): s is string => Boolean(s))
    .sort()[0];
  const waiting = home.decks.some((d) => d.fresh > 0) && home.available === 0;
  const tomorrow = Math.min(
    user.daily_limit,
    home.decks.reduce((n, d) => n + d.fresh, 0),
  );
  const late = home.decks.reduce((n, d) => n + d.late, 0);
  return (
    <>
      <div className="between greeting">
        <div>
          <h1>
            {greeting(home.now, user.timezone)}, {user.name.split(" ")[0]}
          </h1>
          <p>{currentDate(home.date)}</p>
        </div>
        <a
          href="#/progress"
          className="streak"
          aria-label={
            count(home.streak, "day", "days") + " in a row. View progress"
          }
        >
          <Flame size={17} />
          {count(home.streak, "day", "days")}
        </a>
      </div>
      <div className="today-layout">
        <div className="today-review">
          <section className="review-card panel" aria-label="Today’s review">
            {total > 0 ? (
              <>
                <h2 className="review-total">
                  <strong>{total}</strong> to review
                </h2>
                <p className="review-counts">
                  <span>{count(due, "review", "reviews")}</span>
                  <span>{fresh} new</span>
                </p>
                {late > 0 && (
                  <p className="overdue">
                    {count(late, "card", "cards")} overdue
                  </p>
                )}
                <button
                  className="primary big start-review"
                  onClick={() => start(null)}
                >
                  Start review <ArrowRight size={20} />
                </button>
              </>
            ) : (
              <>
                <h2>
                  {limitReached
                    ? "Daily limit reached"
                    : hasCards
                      ? "All caught up!"
                      : "Your first card"}
                </h2>
                <p className="review-empty">
                  {limitReached && (!waiting || canContinue)
                    ? "Your limit of " +
                      count(home.review_limit, "question", "questions") +
                      " resets at midnight."
                    : !hasCards
                      ? "Write a question or turn your notes into flashcards."
                      : waiting
                        ? tomorrow
                          ? "Tomorrow you can study up to " +
                            count(tomorrow, "new card.", "new cards.")
                          : "New cards are turned off in Settings."
                        : !next
                          ? "You’ve reviewed all available cards."
                          : null}
                  {next && !canContinue && (
                    <span className="next-review">
                      Next review {formatNext(next, home.now, user.timezone)}.
                    </span>
                  )}
                </p>
                <div className="actions">
                  {canContinue ? (
                    <button className="primary" onClick={() => start(null)}>
                      <InfinityIcon size={19} />
                      Infinite mode
                    </button>
                  ) : (
                    <button className="primary" onClick={addCard}>
                      <Plus size={18} />
                      New card
                    </button>
                  )}
                  <a
                    className="btn secondary"
                    href={hasCards ? "#/progress" : "#/sources"}
                  >
                    {hasCards ? "View progress" : "Import notes"}
                  </a>
                </div>
              </>
            )}
            <div className="between review-budget">
              <span>
                {limitReached
                  ? `${home.today} answered today`
                  : `${home.today} of ${home.review_limit} answered`}
              </span>
              <button
                className="link"
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  limit.setError("");
                  setLimitOpen(true);
                }}
              >
                <Pencil size={14} />
                Edit limit
              </button>
            </div>
          </section>
          {home.proposals > 0 && (
            <a className="suggestions" href="#/sources?tab=drafts">
              <Sparkles size={20} />
              <span>
                {count(
                  home.proposals,
                  "suggestion to review",
                  "suggestions to review",
                )}
              </span>
              <ChevronRight size={19} />
            </a>
          )}
        </div>
        <section className="today-decks">
          <div className="section-head">
            <h2>Your decks</h2>
            <a className="link" href="#/library">
              View all <ChevronRight size={15} />
            </a>
          </div>
          {home.decks.slice(0, 6).map((d) => {
            const { total: available, canContinue: infinite } = totalDue(
              home,
              d.id,
            );
            const href = "#/library?deck=" + d.id;
            const capped = d.fresh > 0 && home.available === 0;
            return (
              <article className="today-deck" key={d.id}>
                <a className="deck-info" href={href}>
                  <DeckIcon color={d.color} />
                  <div>
                    <h3>{d.title}</h3>
                    <div className="meta">
                      {count(d.total, "card", "cards")} <span>·</span>{" "}
                      {d.learned} seen
                    </div>
                  </div>
                </a>
                {available > 0 || infinite ? (
                  <button
                    className="link deck-action"
                    title={infinite ? "Infinite mode" : undefined}
                    aria-label={
                      infinite
                        ? "Start infinite mode for " + d.title
                        : "Review " +
                          count(available, "card", "cards") +
                          " from " +
                          d.title
                    }
                    onClick={() => start(d.id)}
                  >
                    {infinite ? <InfinityIcon size={20} /> : available}{" "}
                    <ArrowRight size={16} />
                  </button>
                ) : d.total ? (
                  <a
                    className="deck-action"
                    href={href}
                    title={capped ? "Daily new card limit reached" : undefined}
                  >
                    {capped ? (
                      "New card limit"
                    ) : (
                      <>
                        <Check size={16} /> Up to date
                      </>
                    )}
                  </a>
                ) : (
                  <a
                    className="link deck-action"
                    href={href + "&create=1"}
                    aria-label={"Create a card in " + d.title}
                  >
                    <Plus size={16} /> Create
                  </a>
                )}
                <button
                  className="plain icon"
                  aria-label={"Edit deck " + d.title}
                  onClick={() => editDeck(d)}
                >
                  <Ellipsis size={18} />
                </button>
              </article>
            );
          })}
          {home.decks.length < 3 && (
            <button className="add-deck" onClick={() => editDeck()}>
              <Plus size={20} />
              New deck
            </button>
          )}
        </section>
        <section className="today-week">
          <div className="section-head">
            <h2>Last 7 days</h2>
            <a href="#/progress" className="link">
              View progress <ChevronRight size={15} />
            </a>
          </div>
          <Week home={home} />
        </section>
      </div>
      {limitOpen && (
        <Modal title="Daily question limit" close={closeLimit}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const value = Number(new FormData(e.currentTarget).get("limit"));
              void limit.run(async () => {
                await api("/preferences/review-limit", "PATCH", {
                  review_limit: value,
                });
                setLimitOpen(false);
                refresh("Daily limit saved.");
              });
            }}
          >
            <p className="note">
              This limit applies across all decks. It includes new cards and
              reviews of cards you’ve already studied. After you reach it, you
              can keep studying in infinite mode without changing your limit.
            </p>
            <label>
              Questions per day
              <input
                type="number"
                name="limit"
                min={1}
                max={200}
                defaultValue={home.review_limit}
                disabled={limit.busy}
                required
                autoFocus
              />
            </label>
            <Warning message={limit.error} />
            <FormButtons busy={limit.busy} close={closeLimit} />
          </form>
        </Modal>
      )}
    </>
  );
}
