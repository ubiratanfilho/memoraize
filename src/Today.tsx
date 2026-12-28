import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Ellipsis,
  Flame,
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
import { DeckIcon, FormButtons, Modal, Warning } from "./ui";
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
    ? "Boa noite"
    : hour < 12
      ? "Bom dia"
      : "Boa tarde";
}
function currentDate(date: string) {
  const value = new Date(date + "T12:00:00Z").toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return value[0].toUpperCase() + value.slice(1);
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
  const { total, fresh, due } = totalDue(home.decks, home);
  const limitReached = home.remaining === 0;
  const hasCards = home.decks.some((d) => d.total > 0);
  const next = home.decks
    .map((d) => d.upcoming)
    .filter((s): s is string => Boolean(s))
    .sort()[0];
  const waiting = home.decks.some((d) => d.fresh > 0) && home.available === 0;
  const tomorrow = Math.min(
    home.review_limit,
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
            count(home.streak, "dia", "dias") + " de sequência. Ver progresso"
          }
        >
          <Flame size={17} />
          {count(home.streak, "dia", "dias")}
        </a>
      </div>
      <div className="today-layout">
        <div className="today-review">
          <section className="review-card panel" aria-label="Revisão de hoje">
            {total > 0 ? (
              <>
                <h2 className="review-total">
                  <strong>{total}</strong> para revisar
                </h2>
                <p className="review-counts">
                  <span>{count(due, "revisão", "revisões")}</span>
                  <span>{count(fresh, "novo", "novos")}</span>
                </p>
                {late > 0 && (
                  <p className="overdue">
                    {count(late, "cartão", "cartões")} em atraso na fila
                  </p>
                )}
                <button
                  className="primary big start-review"
                  onClick={() => start(null)}
                >
                  Começar revisão <ArrowRight size={20} />
                </button>
              </>
            ) : (
              <>
                <h2>
                  {limitReached
                    ? "Limite diário atingido"
                    : hasCards
                      ? "Tudo em dia!"
                      : "Seu primeiro cartão"}
                </h2>
                <p className="review-empty">
                  {limitReached
                    ? "O limite de " +
                      count(home.review_limit, "pergunta", "perguntas") +
                      " se renova à meia-noite."
                    : !hasCards
                      ? "Crie uma pergunta ou transforme suas notas em cartões."
                      : waiting
                        ? tomorrow
                          ? "Amanhã você poderá estudar até " +
                            count(tomorrow, "cartão novo.", "cartões novos.")
                          : "Cartões novos estão desativados nas configurações."
                        : !next
                          ? "Você já revisou tudo que estava disponível."
                          : null}
                  {next && !limitReached && (
                    <span className="next-review">
                      Próxima revisão{" "}
                      {formatNext(next, home.now, user.timezone)}.
                    </span>
                  )}
                </p>
                <div className="actions">
                  <button className="primary" onClick={addCard}>
                    <Plus size={18} />
                    Novo cartão
                  </button>
                  <a
                    className="btn secondary"
                    href={hasCards ? "#/progress" : "#/sources"}
                  >
                    {hasCards ? "Ver progresso" : "Trazer notas"}
                  </a>
                </div>
              </>
            )}
            <div className="between review-budget">
              <span>
                {limitReached
                  ? count(home.today, "respondida hoje", "respondidas hoje")
                  : `${home.today} de ${home.review_limit} ${home.today === 1 ? "respondida" : "respondidas"}`}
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
                Editar limite
              </button>
            </div>
          </section>
          {home.proposals > 0 && (
            <a className="suggestions" href="#/sources?tab=drafts">
              <Sparkles size={20} />
              <span>
                {count(
                  home.proposals,
                  "sugestão para analisar",
                  "sugestões para analisar",
                )}
              </span>
              <ChevronRight size={19} />
            </a>
          )}
        </div>
        <section className="today-decks">
          <div className="section-head">
            <h2>Seus baralhos</h2>
            <a className="link" href="#/library">
              Ver todos <ChevronRight size={15} />
            </a>
          </div>
          {home.decks.slice(0, 6).map((d) => {
            const available = totalDue([d], home).total;
            const href = "#/library?deck=" + d.id;
            const capped = limitReached && (d.due > 0 || d.fresh > 0);
            return (
              <article className="today-deck" key={d.id}>
                <a className="deck-info" href={href}>
                  <DeckIcon color={d.color} />
                  <div>
                    <h3>{d.title}</h3>
                    <div className="meta">
                      {count(d.total, "cartão", "cartões")} <span>·</span>{" "}
                      {count(d.learned, "visto", "vistos")}
                    </div>
                  </div>
                </a>
                {available > 0 ? (
                  <button
                    className="link deck-action"
                    aria-label={
                      "Revisar " +
                      count(available, "cartão", "cartões") +
                      " de " +
                      d.title
                    }
                    onClick={() => start(d.id)}
                  >
                    {available} <ArrowRight size={16} />
                  </button>
                ) : d.total ? (
                  <a
                    className="deck-action"
                    href={href}
                    title={capped ? "Limite diário atingido" : undefined}
                  >
                    {capped ? (
                      "Limite atingido"
                    ) : (
                      <>
                        <Check size={16} /> Em dia
                      </>
                    )}
                  </a>
                ) : (
                  <a
                    className="link deck-action"
                    href={href + "&create=1"}
                    aria-label={"Criar cartão em " + d.title}
                  >
                    <Plus size={16} /> Criar
                  </a>
                )}
                <button
                  className="plain icon"
                  aria-label={"Editar baralho " + d.title}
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
              Novo baralho
            </button>
          )}
        </section>
        <section className="today-week">
          <div className="section-head">
            <h2>Últimos 7 dias</h2>
            <a href="#/progress" className="link">
              Ver progresso <ChevronRight size={15} />
            </a>
          </div>
          <Week home={home} />
        </section>
      </div>
      {limitOpen && (
        <Modal title="Limite diário de perguntas" close={closeLimit}>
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
                refresh("Limite diário salvo.");
              });
            }}
          >
            <p className="note">
              O limite vale para todos os baralhos e inclui cartões novos e
              revisões de cartões já estudados.
            </p>
            <label>
              Perguntas por dia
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
