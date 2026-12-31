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
import { Loading, Warning } from "./components/ui";
import { MathText } from "./components/MathText";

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
      name: day.toLocaleDateString("en-US", {
        weekday: "short",
        timeZone: "UTC",
      }),
      title: day.toLocaleDateString("en-US", {
        dateStyle: "medium",
        timeZone: "UTC",
      }),
    };
  });
}
function Bars({
  items,
  today,
}: {
  items: { date: string; name: string; title: string; n: number }[];
  today: string;
}) {
  const highest = Math.max(1, ...items.map((item) => item.n));
  return (
    <div className="bars">
      {items.map(({ date, name, title, n }) => (
        <div
          className={date === today ? "present" : ""}
          key={date}
          title={title}
        >
          <b>{n}</b>
          <div className="bar">
            <i style={{ height: (n / highest) * 100 + "%" }} />
          </div>
          <span>{date === today ? "Today" : name}</span>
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
        <h3>{count(total, "review", "reviews")}</h3>
        <p>
          {active
            ? count(active, "study day", "study days")
            : "Your activity will appear here."}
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
      label: "Reviews today",
      value: home.today,
      icon: CalendarCheck2,
      color: "mint",
    },
    { label: "Days in a row", value: home.streak, icon: Flame, color: "peach" },
    {
      label: "Reviews in 30 days",
      value: total,
      icon: TrendingUp,
      color: "lilac",
    },
    {
      label: "Recall in 30 days",
      value: total ? Math.round((100 * correct) / total) + "%" : "—",
      icon: CheckCheck,
      color: "sky",
    },
  ];
  return (
    <>
      <div className="page-title">
        <h1>Progress</h1>
        <p>Track your study habits and plan upcoming reviews.</p>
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
        Hard, Good and Easy count as recalled. The recall rate includes every
        rating, even when you review a card more than once.
      </p>
      <div className="section-head">
        <h2>Last 7 days</h2>
      </div>
      <Week home={home} />
      <Warning message={error} retry={retry} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="split-section">
            <div>
              <div className="section-head">
                <h2>Upcoming reviews</h2>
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
                  Cards scheduled for later. New cards are excluded.
                </p>
              </section>
            </div>
            <div>
              <div className="section-head">
                <h2>Your ratings</h2>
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
                <p className="note">All ratings since your first review.</p>
              </section>
            </div>
          </div>
          <div className="section-head">
            <h2>Recent reviews</h2>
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
                      {item.title ?? "Removed card"} ·{" "}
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
                          refresh("Last review undone.");
                        })
                      }
                    >
                      <RotateCcw size={16} />
                      Undo
                    </button>
                  )}
                </article>
              ))
            ) : (
              <p className="empty">
                Rate a card to see your first review here.
              </p>
            )}
          </div>
        </>
      )}
    </>
  );
}
