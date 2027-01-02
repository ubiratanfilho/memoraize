import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CircleHelp,
  CornerDownLeft,
  Ellipsis,
  Infinity as InfinityIcon,
  Keyboard,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  count,
  type Feedback,
  type Home,
  interval,
  type Prompt,
  type Rating,
  ratings,
  type Result,
  type SessionPlan,
  totalDue,
  type User,
  useResource,
} from "../data";
import {
  Brand,
  DeckIcon,
  Evidence,
  FormButtons,
  Loading,
  Modal,
  Spinner,
  Warning,
} from "../components/ui";
import { Dictation } from "./Dictation";
import { MathText } from "../components/MathText";
import { CardChart } from "../components/CardChart";
import { ReviewChat } from "./ReviewChat";

const statusText = {
  correct: "Correct",
  partial: "Partially correct",
  incorrect: "Incorrect",
  uncertain: "Needs clarification",
};

export function Study({
  plan,
  user,
  exit,
}: {
  plan: SessionPlan;
  user: User;
  exit: () => void;
}) {
  const [question, setQuestion] = useState<Prompt | null>();
  const [result, setResult] = useState<Result>();
  const [answer, setAnswer] = useState("");
  const [clarify, setClarify] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  const [infiniteOn, setInfiniteOn] = useState(plan.infiniteOn);
  const [paused, setPaused] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [size, setSize] = useState(plan.size);
  const [last, setLast] = useState<
    { id: number; cardId: number; infiniteOn?: string }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<number[]>([]);
  const [help, setHelp] = useState(false);
  const [reviewAgain, setReviewAgain] = useState(false);
  const lock = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const focusedAttempt = useRef<string>(undefined);
  const attempt = question?.attempt;
  const summary = useResource<Home>(limitReached ? "/home" : null);
  const day =
    limitReached && !summary.loading && !summary.error
      ? summary.data
      : undefined;
  const canEvaluate = user.has_key && !!answer.trim();
  const canDictate = user.has_key && !paused && !help;
  const completion = last.length;
  const expected = Math.max(size, completion + (question ? 1 : 0));
  const helpButton = (
    <button
      className="plain icon"
      aria-label="Review help"
      onClick={() => setHelp(true)}
    >
      <CircleHelp />
    </button>
  );

  async function perform(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setReload(false);
    try {
      await action();
    } catch (e) {
      if (e instanceof ApiError && e.code === "review_limit") {
        setLimitReached(true);
        setQuestion(null);
        return;
      }
      if (e instanceof ApiError && e.code === "infinite_unavailable") {
        setInfiniteOn(undefined);
        setQuestion(undefined);
      }
      setReload(
        e instanceof ApiError &&
          ["stale_card", "daily_limit", "cannot_undo"].includes(e.code),
      );
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function next(skip: number[], date: string | undefined) {
    setQuestion(undefined);
    setLimitReached(false);
    setInfiniteOn(date);
    setAnswer("");
    setResult(undefined);
    setClarify("");
    setReviewAgain(false);
    const value = await api<Prompt | null>("/review/next", "POST", {
      deck_id: plan.deck,
      skip,
      infinite_on: date,
    });
    setQuestion(value);
    if (value) window.scrollTo(0, 0);
  }
  useEffect(() => {
    void perform(() => next([], plan.infiniteOn));
  }, []);
  useEffect(() => {
    if (
      attempt &&
      focusedAttempt.current !== attempt &&
      !busy &&
      !paused &&
      !help &&
      textarea.current
    ) {
      textarea.current.focus({ preventScroll: true });
      focusedAttempt.current = attempt;
    }
  }, [attempt, busy, paused, help]);
  function check(evaluate: boolean) {
    if (!question) return;
    void perform(async () => {
      const back = await api<Result | { clarify: true; verdict: Feedback }>(
        "/review/" + question.attempt + "/check",
        "POST",
        { answer, evaluate },
      );
      if ("clarify" in back) {
        setClarify(back.verdict.feedback);
        return;
      }
      setClarify("");
      setResult(back);
      setReviewAgain(false);
    });
  }
  function rate(rating: Rating) {
    if (!question || !result || paused || reviewAgain) return;
    void perform(async () => {
      const accepted = await api<{ review_id: number }>(
        "/review/rate",
        "POST",
        { attempt: question.attempt, rating, infinite_on: infiniteOn },
      );
      setLast([
        ...last,
        { id: accepted.review_id, cardId: question.id, infiniteOn },
      ]);
      await next(skipped, infiniteOn);
    });
  }
  function undo() {
    const latest = last.at(-1);
    if (!latest) return;
    void perform(async () => {
      await api("/review/undo", "POST", { review_id: latest.id });
      setLast(last.slice(0, -1));
      await next(skipped, latest.infiniteOn);
    });
  }
  function skip() {
    if (!question) return;
    void perform(async () => {
      const ids = [...skipped, question.id];
      setSkipped(ids);
      await next(ids, infiniteOn);
    });
  }
  async function reloadQueue(kept: typeof last, updated?: Home) {
    setConfirmDelete(false);
    setQuestion(undefined);
    const home = updated ?? (await api<Home>("/home"));
    // Deleting a card can erase earlier ratings. Only the most recent
    // ratings above the daily limit can still undo into infinite mode.
    const extra = home.today - home.review_limit;
    setLast(
      kept.map((review, i) =>
        kept.length - i <= extra
          ? review
          : { ...review, infiniteOn: undefined },
      ),
    );
    setSize(kept.length + totalDue(home, plan.deck).total);
    const stillInfinite = home.remaining === 0 && home.date === infiniteOn;
    await next(skipped, stillInfinite ? infiniteOn : undefined);
  }
  function deleteCard() {
    if (!question || reload) return;
    void perform(async () => {
      const updated = await api<Home>(
        "/review/" + question.attempt + "/card",
        "DELETE",
      );
      const kept = last.filter((review) => review.cardId !== question.id);
      await reloadQueue(kept, updated);
    });
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (confirmDelete) return;
      if (e.key === "Escape" && !help && !paused) {
        e.preventDefault();
        setPaused(true);
        return;
      }
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.repeat ||
        paused ||
        help ||
        busy ||
        reload ||
        !question ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLInputElement
      )
        return;
      if (result && /^[1-4]$/.test(e.key)) {
        e.preventDefault();
        rate(+e.key as Rating);
      }
      if (
        !result &&
        e.code === "Space" &&
        !(e.target instanceof HTMLButtonElement)
      ) {
        e.preventDefault();
        check(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const reloadButton = (
    <button
      type="button"
      className="secondary center"
      disabled={busy}
      onClick={() => void perform(() => reloadQueue(last))}
    >
      Reload queue
    </button>
  );
  return (
    <div className="study-shell">
      <header className="study-nav">
        <button className="plain back" aria-label="End review" onClick={exit}>
          <X size={22} />
          <span>End</span>
        </button>
        <Brand />
        <div className="actions">
          <button
            className="icon plain"
            title="Undo last review"
            aria-label="Undo last review"
            disabled={busy || !last.length}
            onClick={undo}
          >
            <RotateCcw />
          </button>
          <button
            className="icon plain"
            title="Pause"
            aria-label="Pause"
            disabled={!question}
            onClick={() => setPaused(true)}
          >
            <Pause />
          </button>
        </div>
      </header>
      <main className="study">
        {question && (
          <div className="session-progress">
            <div className="between">
              <div className="inline">
                <DeckIcon color={question.color} />
                <strong>{question.title}</strong>
              </div>
              {infiniteOn ? (
                <small className="infinite-mode">
                  <InfinityIcon size={18} /> Infinite mode
                </small>
              ) : (
                <small>
                  {completion + 1} of {expected}
                </small>
              )}
            </div>
            {!infiniteOn && (
              <progress
                aria-label="Current card"
                max={expected}
                value={completion + 1}
                style={{
                  maskSize:
                    expected <= 40 ? 100 / expected + "% 100%" : undefined,
                }}
              />
            )}
          </div>
        )}
        {!confirmDelete && <Warning message={error} />}
        {!confirmDelete &&
          (reload || (error && question === undefined)) &&
          reloadButton}
        {question === undefined && !error && (
          <Loading text="Loading the next question…" />
        )}
        {question === null && (
          <section className="panel empty done">
            <span className="success-icon">
              <CheckCircle2 size={42} />
            </span>
            <h1>
              {limitReached
                ? "Daily limit reached"
                : skipped.length
                  ? "Session complete"
                  : "All caught up!"}
            </h1>
            {limitReached && summary.loading ? (
              <Loading text="Checking for more cards…" />
            ) : (
              <p>
                {day
                  ? `${day.today} answered today`
                  : count(last.length, "review recorded", "reviews recorded")}
                {skipped.length
                  ? " · " +
                    count(skipped.length, "card skipped", "cards skipped")
                  : ""}
              </p>
            )}
            {limitReached && (
              <Warning message={summary.error} retry={summary.refresh} />
            )}
            <div className="actions">
              {day && totalDue(day, plan.deck).canContinue && (
                <button
                  className="secondary"
                  onClick={() => void perform(() => next(skipped, day.date))}
                >
                  <InfinityIcon size={19} /> Infinite mode
                </button>
              )}
              {skipped.length > 0 && !limitReached && (
                <button
                  className="secondary"
                  onClick={() =>
                    void perform(() => {
                      setSkipped([]);
                      return next([], infiniteOn);
                    })
                  }
                >
                  Review skipped cards
                </button>
              )}
              <button className="primary" onClick={exit}>
                Finish review <ArrowRight size={17} />
              </button>
            </div>
          </section>
        )}
        {question && (
          <section className={result ? "flash revealed" : "flash"}>
            {!result && (
              <div className="between question-type">
                <span className="eyebrow">
                  {question.fresh ? "New" : "Review"}
                </span>
                {helpButton}
              </div>
            )}
            <div className="question" aria-live="polite">
              <h1>
                <MathText text={question.question} />
              </h1>
              {question.visual && (
                <CardChart visual={question.visual} revealed={!!result} />
              )}
            </div>
            {result ? (
              <section className="answer stack" aria-live="polite">
                {answer.trim() && (
                  <div className="your-answer">
                    <div className="between">
                      <span className="answer-label">Your answer</span>
                      <button
                        disabled={busy}
                        className="link"
                        onClick={() => {
                          setResult(undefined);
                          setReviewAgain(true);
                          setTimeout(() => textarea.current?.focus(), 0);
                        }}
                      >
                        <Pencil size={14} /> Edit answer
                      </button>
                    </div>
                    <p className="prose">
                      <MathText text={answer} />
                    </p>
                  </div>
                )}
                {result.verdict && (
                  <div className={"verdict " + result.verdict.verdict}>
                    <div className="between">
                      <strong>
                        <Sparkles size={16} />{" "}
                        {statusText[result.verdict.verdict]}
                      </strong>
                      <button
                        className="link"
                        disabled={busy}
                        onClick={() =>
                          setResult({
                            ...result,
                            verdict: null,
                            chat_token: null,
                          })
                        }
                      >
                        I disagree with this grade
                      </button>
                    </div>
                    <p>
                      <MathText text={result.verdict.feedback} />
                    </p>
                    {result.chat_token && (
                      <div className="verdict-follow-up">
                        <span>
                          If you missed a key point, choose <b>Again</b>.
                        </span>
                        <ReviewChat
                          key={question.attempt}
                          attempt={question.attempt}
                          token={result.chat_token}
                          disabled={busy || reload}
                          onStale={() => setReload(true)}
                        />
                      </div>
                    )}
                  </div>
                )}
                <div>
                  <div className="between">
                    <span className="answer-label">Reference answer</span>
                    <button
                      className="link red"
                      disabled={busy || reload}
                      onClick={() => {
                        setError("");
                        setConfirmDelete(true);
                      }}
                    >
                      <Trash2 size={14} /> Delete card
                    </button>
                  </div>
                  <p className="reference prose">
                    <MathText text={result.answer} />
                  </p>
                </div>
                {result.visual?.side === "answer" && (
                  <CardChart visual={result.visual} revealed />
                )}
                {result.criteria.length > 0 && (
                  <ul className="criteria">
                    {result.criteria.map((c, i) => (
                      <li key={i}>
                        <Check size={16} />
                        <span>
                          <MathText text={c} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <Evidence
                  url={result.source_url}
                  title={result.source_title}
                  excerpt={result.excerpt}
                />
              </section>
            ) : (
              <div className="response-field">
                {clarify && (
                  <div className="warning">
                    <span>
                      <MathText text={clarify} />
                    </span>
                  </div>
                )}
                {reviewAgain && (
                  <div className="note">
                    You’ve already seen the reference answer. Rate what you
                    remembered on your first try.
                  </div>
                )}
                <label htmlFor="answer" className="answer-label">
                  Your answer
                </label>
                <div className="answer-composer">
                  <textarea
                    ref={textarea}
                    id="answer"
                    rows={3}
                    maxLength={6000}
                    value={answer}
                    disabled={busy}
                    placeholder={
                      user.has_key
                        ? "Type or dictate your answer…"
                        : "Type your answer or think it through before revealing it…"
                    }
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault();
                        check(canEvaluate);
                      }
                    }}
                    onChange={(e) => setAnswer(e.target.value)}
                  />
                  {canDictate && !busy && (
                    <Dictation
                      key={question.attempt}
                      insert={(text) =>
                        setAnswer((draft) =>
                          (
                            (draft.trimEnd() ? draft.trimEnd() + " " : "") +
                            text
                          ).slice(0, 6000),
                        )
                      }
                    />
                  )}
                </div>
                <div className="answer-actions">
                  <button
                    disabled={busy || reload}
                    className={canEvaluate ? "secondary" : "primary"}
                    onClick={() => check(false)}
                  >
                    {busy ? (
                      <Spinner />
                    ) : (
                      <>Show answer{!answer.trim() && <kbd>Space</kbd>}</>
                    )}
                  </button>
                  {canEvaluate && (
                    <button
                      className="primary"
                      disabled={busy || reload}
                      onClick={() => check(true)}
                    >
                      {busy ? <Spinner /> : <Sparkles size={16} />}Grade with AI
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        )}
        {question && result && (
          <div className="rate-block">
            <div className="between">
              <div className="inline">
                <h2>How well did you remember?</h2>
                {helpButton}
              </div>
              <small>Next review</small>
            </div>
            <div className="ratings">
              {ratings.map((r) => (
                <button
                  key={r.id}
                  className={"rate-" + r.id}
                  disabled={busy || reload}
                  onClick={() => rate(r.id)}
                  title={r.hint}
                >
                  <b>{r.name}</b>
                  <strong>{interval(result.intervals[r.id])}</strong>
                  <small>{r.hint}</small>
                  <kbd>{r.id}</kbd>
                </button>
              ))}
            </div>
          </div>
        )}
        {question && (
          <div className="between study-footer">
            <span>
              {busy ? (
                <>
                  <Ellipsis size={18} />
                  Working…
                </>
              ) : result ? (
                <>
                  <Keyboard size={15} />
                  Keys 1–4
                </>
              ) : (
                <>
                  <CornerDownLeft size={15} />
                  Ctrl or ⌘ + Enter
                </>
              )}
            </span>
            <button className="plain" disabled={busy} onClick={skip}>
              Skip card
              <SkipForward size={17} />
            </button>
          </div>
        )}
      </main>
      {confirmDelete && question && (
        <Modal
          title="Delete this card?"
          close={() => {
            if (!busy) setConfirmDelete(false);
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              deleteCard();
            }}
          >
            <strong className="prose">
              <MathText text={question.question} />
            </strong>
            <p>
              This will delete the card from all decks and your review queue,
              along with its review history. This can’t be undone.
            </p>
            <Warning message={error} />
            {reload ? (
              reloadButton
            ) : (
              <FormButtons
                close={() => setConfirmDelete(false)}
                label="Delete card"
                busy={busy}
                danger
              />
            )}
          </form>
        </Modal>
      )}
      {paused && (
        <Modal title="Review paused" close={() => setPaused(false)}>
          <div className="stack">
            <p>Your previous ratings have been saved.</p>
            <button className="primary" onClick={() => setPaused(false)}>
              <Play size={17} />
              Resume
            </button>
            <button className="secondary" onClick={exit}>
              End review
            </button>
          </div>
        </Modal>
      )}
      {help && (
        <Modal title="How to review" close={() => setHelp(false)}>
          <div className="stack">
            <p>
              Try to answer before you look at the back of the card. If you
              forgot or needed a hint, choose Again. If you got it right, choose
              Hard, Good or Easy based on how much effort it took.
            </p>
            {infiniteOn && (
              <p>
                Infinite mode ends when you run out of due reviews and new cards
                allowed in Settings. Each rating still counts.
              </p>
            )}
            {user.has_key && (
              <p>
                To dictate your answer, use the microphone and tap Transcribe.
                Check the text before asking AI to grade it.
              </p>
            )}
            <p>
              Press Space to show the answer, 1–4 to rate it and Esc to pause.
            </p>
            <button className="primary" onClick={() => setHelp(false)}>
              Got it
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
