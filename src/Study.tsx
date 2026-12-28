import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CircleHelp,
  CornerDownLeft,
  Ellipsis,
  Keyboard,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  count,
  type Feedback,
  interval,
  type Prompt,
  type Rating,
  ratings,
  type Result,
  type SessionPlan,
  type User,
} from "./data";
import {
  Brand,
  DeckIcon,
  Evidence,
  Loading,
  Modal,
  Spinner,
  Warning,
} from "./ui";
import { Dictation } from "./Dictation";
import { MathText } from "./MathText";
import { CardChart } from "./CardChart";

const statusText = {
  correct: "Correta",
  partial: "Parcial",
  incorrect: "Incorreta",
  uncertain: "Precisa de esclarecimento",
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
  const [paused, setPaused] = useState(false);
  const [last, setLast] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<number[]>([]);
  const [help, setHelp] = useState(false);
  const [reviewAgain, setReviewAgain] = useState(false);
  const lock = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const canEvaluate = user.has_key && !!answer.trim();
  const canDictate = user.has_key && !paused && !help;
  const completion = last.length;
  const expected = Math.max(plan.size, completion + (question ? 1 : 0));
  const helpButton = (
    <button
      className="plain icon"
      aria-label="Ajuda da revisão"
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
  async function next(skip: number[]) {
    setQuestion(undefined);
    setLimitReached(false);
    setAnswer("");
    setResult(undefined);
    setClarify("");
    setReviewAgain(false);
    const value = await api<Prompt | null>("/review/next", "POST", {
      deck_id: plan.deck,
      skip,
    });
    setQuestion(value);
    if (value) window.scrollTo(0, 0);
  }
  useEffect(() => {
    void perform(() => next([]));
  }, []);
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
        { attempt: question.attempt, rating },
      );
      setLast([...last, accepted.review_id]);
      await next(skipped);
    });
  }
  function undo() {
    const latest = last.at(-1);
    if (!latest) return;
    void perform(async () => {
      await api("/review/undo", "POST", { review_id: latest });
      setLast(last.slice(0, -1));
      await next(skipped);
    });
  }
  function skip() {
    if (!question) return;
    void perform(async () => {
      const ids = [...skipped, question.id];
      setSkipped(ids);
      await next(ids);
    });
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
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
  return (
    <div className="study-shell">
      <header className="study-nav">
        <button
          className="plain back"
          aria-label="Encerrar revisão"
          onClick={exit}
        >
          <X size={22} />
          <span>Encerrar</span>
        </button>
        <Brand />
        <div className="actions">
          <button
            className="icon plain"
            title="Desfazer última revisão"
            aria-label="Desfazer última revisão"
            disabled={busy || !last.length}
            onClick={undo}
          >
            <RotateCcw />
          </button>
          <button
            className="icon plain"
            title="Pausar"
            aria-label="Pausar"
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
              <small>
                {completion + 1} de {expected}
              </small>
            </div>
            <progress
              aria-label="Cartão atual"
              max={expected}
              value={completion + 1}
              style={{
                maskSize:
                  expected <= 40 ? 100 / expected + "% 100%" : undefined,
              }}
            />
          </div>
        )}
        <Warning message={error} />
        {(reload || (error && question === undefined)) && (
          <button
            className="secondary center"
            disabled={busy}
            onClick={() => void perform(() => next(skipped))}
          >
            Recarregar fila
          </button>
        )}
        {question === undefined && !error && (
          <Loading text="Buscando a próxima pergunta…" />
        )}
        {question === null && (
          <section className="panel empty done">
            <span className="success-icon">
              <CheckCircle2 size={42} />
            </span>
            <h1>
              {limitReached
                ? "Limite diário atingido"
                : skipped.length
                  ? "Fim da rodada"
                  : "Tudo em dia!"}
            </h1>
            <p>
              {count(last.length, "revisão registrada", "revisões registradas")}
              {skipped.length
                ? " · " +
                  count(skipped.length, "cartão pulado", "cartões pulados")
                : ""}
            </p>
            <div className="actions">
              {skipped.length > 0 && !limitReached && (
                <button
                  className="secondary"
                  onClick={() =>
                    void perform(() => {
                      setSkipped([]);
                      return next([]);
                    })
                  }
                >
                  Rever pulados
                </button>
              )}
              <button className="primary" onClick={exit}>
                Voltar para hoje <ArrowRight size={17} />
              </button>
            </div>
          </section>
        )}
        {question && (
          <section className={result ? "flash revealed" : "flash"}>
            {!result && (
              <div className="between question-type">
                <span className="eyebrow">
                  {question.fresh ? "Novo" : "Revisão"}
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
                      <span className="answer-label">Sua resposta</span>
                      <button
                        disabled={busy}
                        className="link"
                        onClick={() => {
                          setResult(undefined);
                          setReviewAgain(true);
                          setTimeout(() => textarea.current?.focus(), 0);
                        }}
                      >
                        <Pencil size={14} /> Corrigir texto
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
                        onClick={() => setResult({ ...result, verdict: null })}
                      >
                        Discordo da avaliação
                      </button>
                    </div>
                    <p>
                      <MathText text={result.verdict.feedback} />
                    </p>
                    {["incorrect", "partial"].includes(
                      result.verdict.verdict,
                    ) && (
                      <p>
                        Se faltou um ponto essencial, use <b>De novo</b>.
                      </p>
                    )}
                  </div>
                )}
                <div>
                  <span className="answer-label">Resposta de referência</span>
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
                    A resposta de referência já foi exibida. Avalie sua
                    lembrança inicial.
                  </div>
                )}
                <label htmlFor="answer" className="answer-label">
                  Sua resposta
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
                        ? "Digite ou dite sua resposta…"
                        : "Digite sua resposta ou pense nela antes de revelar…"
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
                      <>Mostrar resposta{!answer.trim() && <kbd>Espaço</kbd>}</>
                    )}
                  </button>
                  {canEvaluate && (
                    <button
                      className="primary"
                      disabled={busy || reload}
                      onClick={() => check(true)}
                    >
                      {busy ? <Spinner /> : <Sparkles size={16} />}Avaliar com
                      IA
                    </button>
                  )}
                </div>
                {canEvaluate && (
                  <p className="note center-text">
                    Ao avaliar, a OpenAI recebe o cartão e sua resposta. Há
                    cobrança de API.
                  </p>
                )}
              </div>
            )}
          </section>
        )}
        {question && result && (
          <div className="rate-block">
            <div className="between">
              <div className="inline">
                <h2>Como foi lembrar?</h2>
                {helpButton}
              </div>
              <small>Próxima revisão</small>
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
                  Processando…
                </>
              ) : result ? (
                <>
                  <Keyboard size={15} />
                  Teclas 1 a 4
                </>
              ) : (
                <>
                  <CornerDownLeft size={15} />
                  Ctrl ou ⌘ + Enter
                </>
              )}
            </span>
            <button className="plain" disabled={busy} onClick={skip}>
              Pular cartão
              <SkipForward size={17} />
            </button>
          </div>
        )}
      </main>
      {paused && (
        <Modal title="Revisão pausada" close={() => setPaused(false)}>
          <div className="stack">
            <p>Suas avaliações anteriores foram salvas.</p>
            <button className="primary" onClick={() => setPaused(false)}>
              <Play size={17} />
              Retomar
            </button>
            <button className="secondary" onClick={exit}>
              Encerrar revisão
            </button>
          </div>
        </Modal>
      )}
      {help && (
        <Modal title="Como revisar" close={() => setHelp(false)}>
          <div className="stack">
            <p>
              Tente responder antes de olhar o verso. Se esqueceu ou precisou de
              uma pista, escolha De novo. Se lembrou corretamente, escolha
              Difícil, Bom ou Fácil conforme o esforço.
            </p>
            {user.has_key && (
              <p>
                Use o microfone para ditar sua resposta e toque em Transcrever.
                Revise o texto antes de pedir a avaliação da IA.
              </p>
            )}
            <p>
              Use Espaço para revelar, 1 a 4 para avaliar e Esc para pausar.
            </p>
            <button className="primary" onClick={() => setHelp(false)}>
              Entendi
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
