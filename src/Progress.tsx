import {
  CalendarCheck2,
  CheckCheck,
  Flame,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import {
  api,
  count,
  formatTime,
  ratings,
  type Home,
  type Rating,
  type Refresh,
  type User,
  useAction,
  useResource,
} from "./data";
import { Loading, Warning } from "./ui";
import { MathText } from "./MathText";

type Log = {
  ratings: { rating: Rating; n: number }[];
  upcoming: { day: string; n: number }[];
  recent: {
    id: number;
    title: string | null;
    question: string;
    rating: Rating;
    reviewed_at: string;
    can_undo: boolean;
  }[];
};
function dateRange(date: string, offset: number) {
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(date + "T12:00:00Z");
    day.setUTCDate(day.getUTCDate() + offset + i);
    return {
      date: day.toISOString().slice(0, 10),
      name: day
        .toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" })
        .replace(".", ""),
    };
  });
}
function Bars({
  items,
  today,
}: {
  items: { date: string; name: string; n: number }[];
  today: string;
}) {
  const highest = Math.max(1, ...items.map((item) => item.n));
  return (
    <div className="bars">
      {items.map(({ date, name, n }) => (
        <div
          className={date === today ? "present" : ""}
          key={date}
          title={date.split("-").reverse().join("/")}
        >
          <b>{n}</b>
          <div className="bar">
            <i style={{ height: (n / highest) * 100 + "%" }} />
          </div>
          <span>{date === today ? "Hoje" : name}</span>
        </div>
      ))}
    </div>
  );
}
export function Week({ home }: { home: Home }) {
  const items = dateRange(home.date, -6).map((day) => ({
    ...day,
    n: home.days.find((d) => d.day === day.date)?.total || 0,
  }));
  const total = items.reduce((n, d) => n + d.n, 0);
  const active = items.filter((d) => d.n).length;
  return (
    <section className="panel week">
      <div>
        <h3>{count(total, "revisão", "revisões")}</h3>
        <p>
          {active
            ? count(active, "dia de estudo", "dias de estudo")
            : "Sua atividade vai aparecer aqui."}
        </p>
      </div>
      <Bars items={items} today={home.date} />
    </section>
  );
}
export function Progress({
  home,
  user,
  refresh,
  revision,
}: {
  home: Home;
  user: User;
  refresh: Refresh;
  revision: number;
}) {
  const {
    data,
    error,
    refresh: retry,
  } = useResource<Log>("/progress", revision);
  const undo = useAction();
  const total = home.days.reduce((n, d) => n + d.total, 0);
  const correct = home.days.reduce((n, d) => n + d.correct, 0);
  const attempts = data?.ratings.reduce((n, d) => n + d.n, 0) || 0;
  const info = [
    {
      label: "Revisões hoje",
      value: home.today,
      icon: CalendarCheck2,
      color: "mint",
    },
    { label: "Dias seguidos", value: home.streak, icon: Flame, color: "peach" },
    {
      label: "Revisões em 30 dias",
      value: total,
      icon: TrendingUp,
      color: "lilac",
    },
    {
      label: "Lembrei em 30 dias",
      value: total ? Math.round((100 * correct) / total) + "%" : "—",
      icon: CheckCheck,
      color: "sky",
    },
  ];
  return (
    <>
      <div className="page-title">
        <h1>Progresso</h1>
        <p>Acompanhe seu ritmo e planeje as próximas revisões.</p>
      </div>
      <div className="stats">
        {info.map(({ label, value, icon: Icon, color }) => (
          <article key={label} className="panel">
            <span className={"deck-icon " + color}>
              <Icon size={20} />
            </span>
            <strong>{value}</strong>
            <p>{label}</p>
          </article>
        ))}
      </div>
      <p className="note">
        “Lembrei” inclui Difícil, Bom e Fácil. O cálculo considera suas
        avaliações, inclusive as repetições.
      </p>
      <div className="section-head">
        <h2>Últimos 7 dias</h2>
      </div>
      <Week home={home} />
      <Warning message={error} retry={retry} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="split-section">
            <div>
              <div className="section-head">
                <h2>Próximas revisões</h2>
              </div>
              <section className="panel chart">
                <Bars
                  today={home.date}
                  items={dateRange(home.date, 0).map((day) => ({
                    ...day,
                    n: data.upcoming.find((d) => d.day === day.date)?.n || 0,
                  }))}
                />
                <p className="note">
                  Cartões com horário futuro, sem contar os novos.
                </p>
              </section>
            </div>
            <div>
              <div className="section-head">
                <h2>Suas avaliações</h2>
              </div>
              <section className="panel chart">
                {ratings.map(({ id, name }) => {
                  const n = data.ratings.find((r) => r.rating === id)?.n || 0;
                  return (
                    <div className={"rating-stat rate-" + id} key={id}>
                      <span>{name}</span>
                      <div>
                        <i
                          style={{
                            width: (attempts ? (100 * n) / attempts : 0) + "%",
                          }}
                        />
                      </div>
                      <b>{n}</b>
                    </div>
                  );
                })}
                <p className="note">Total desde a primeira revisão.</p>
              </section>
            </div>
          </div>
          <div className="section-head">
            <h2>Histórico recente</h2>
          </div>
          <Warning message={undo.error} />
          <div className="panel rows">
            {data.recent.length ? (
              data.recent.map((item, i) => (
                <article className="row history" key={item.id}>
                  <div className="grow">
                    <strong>
                      <MathText text={item.question} />
                    </strong>
                    <small>
                      {item.title ?? "Cartão removido"} ·{" "}
                      {formatTime(item.reviewed_at, user.timezone)}
                    </small>
                  </div>
                  <span className={"tag rate-" + item.rating}>
                    {ratings[item.rating - 1].name}
                  </span>
                  {i === 0 && item.can_undo && (
                    <button
                      className="plain"
                      disabled={undo.busy}
                      onClick={() =>
                        void undo.run(async () => {
                          await api("/review/undo", "POST", {
                            review_id: item.id,
                          });
                          refresh("Última revisão desfeita.");
                        })
                      }
                    >
                      <RotateCcw size={16} />
                      Desfazer
                    </button>
                  )}
                </article>
              ))
            ) : (
              <p className="empty">
                Avalie um cartão para ver a primeira revisão aqui.
              </p>
            )}
          </div>
        </>
      )}
    </>
  );
}
