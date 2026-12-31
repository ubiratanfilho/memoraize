import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BarChart3,
  Check,
  ChevronDown,
  House,
  LibraryBig,
  LogOut,
  NotebookText,
  Plus,
  RefreshCw,
  Settings2,
  X,
} from "lucide-react";
import {
  type User,
  type Session,
  type SessionPlan,
  type Home,
  api,
  totalDue,
  useAction,
  useResource,
} from "./data";
import { Account } from "./account/Account";
import { Onboard } from "./account/Onboard";
import { Today } from "./Today";
import { Progress } from "./Progress";
import { Library, type Editor } from "./library/Library";
import { CardForm } from "./library/CardForm";
import { DeckForm } from "./library/DeckForm";
import { Settings } from "./Settings";
import { Sources } from "./sources/Sources";
import { Study } from "./study/Study";
import { Brand, Loading, SourceLinks, Warning } from "./components/ui";
import { initializeTheme, ThemeToggle } from "./components/ThemeToggle";
import "./styles/index.css";

let invitation =
  new URLSearchParams(location.hash.slice(1)).get("activate") || "";
if (invitation) history.replaceState(null, "", location.pathname);
let callback = new URLSearchParams(location.search).get("notion");
if (callback) history.replaceState(null, "", location.pathname + "#/sources");
const nav = [
  { path: "/", name: "Today", icon: House },
  { path: "/library", name: "Library", icon: LibraryBig },
  { path: "/sources", name: "Sources", icon: NotebookText },
  { path: "/progress", name: "Progress", icon: BarChart3 },
];

function Application({
  user,
  enter,
  leave,
}: {
  user: User;
  enter: (u: User) => void;
  leave: () => void;
}) {
  const [hash, setHash] = useState(location.hash);
  const [editor, edit] = useState<Editor>();
  const [revision, bump] = useState(0);
  const [session, study] = useState<SessionPlan>();
  const [notice, setNotice] = useState("");
  const [outdated, setOutdated] = useState(false);
  const [menu, setMenu] = useState(false);
  const profile = useRef<HTMLDivElement>(null);
  const [path, query] = (hash.slice(1) || "/").split("?");
  const params = new URLSearchParams(query);
  const deck = Number(params.get("deck"));
  const {
    data: home,
    error,
    refresh: retry,
  } = useResource<Home>("/home", revision);
  const { error: logoutError, run } = useAction();
  const refresh = useCallback((message?: string) => {
    if (message) setNotice(message);
    bump((n) => n + 1);
  }, []);
  function logout() {
    void run(async () => {
      await api("/logout", "POST");
      leave();
    });
  }
  function update(next: User) {
    enter(next);
    refresh();
  }
  useEffect(() => {
    const route = () => {
      setHash(location.hash);
      edit(undefined);
      setMenu(false);
      study(undefined);
      callback = null;
      window.scrollTo(0, 0);
      refresh();
    };
    const outside = (e: PointerEvent) => {
      if (!profile.current?.contains(e.target as Node)) setMenu(false);
    };
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    const notifyUpdate = () => setOutdated(true);
    window.addEventListener("memoraize:update", notifyUpdate);
    window.addEventListener("hashchange", route);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("memoraize:update", notifyUpdate);
      window.removeEventListener("hashchange", route);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", close);
    };
  }, [refresh]);
  useEffect(() => {
    if (!home || session) return;
    const focus = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", focus);
    const upcoming = home.decks
      .map((d) => d.upcoming)
      .filter((s): s is string => !!s)
      .sort()[0];
    const timestamp = Date.parse(home.now);
    const wait = upcoming
      ? Math.min(60000, Math.max(500, Date.parse(upcoming) - timestamp + 300))
      : 60000;
    const timer = window.setTimeout(focus, wait);
    return () => {
      document.removeEventListener("visibilitychange", focus);
      window.clearTimeout(timer);
    };
  }, [home, refresh, session]);
  useEffect(() => {
    if (!home || !params.has("create")) return;
    edit({ type: "card", deck: deck || home.decks[0].id });
    const dest = "#/library" + (deck ? "?deck=" + deck : "");
    history.replaceState(null, "", dest);
    setHash(dest);
  }, [hash, home]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const title = session
      ? "Review"
      : path === "/settings"
        ? "Settings"
        : nav.find((n) => n.path === path)?.name;
    document.title = (title ? title + " · " : "") + "Memoraize";
  }, [path, session]);
  function addCard() {
    if (home)
      edit({
        type: "card",
        deck: home.decks.find((d) => d.id === deck)?.id || home.decks[0].id,
      });
  }
  function clearDeletedDeck(deckId: number) {
    const [currentPath, search] = location.hash.slice(1).split("?");
    const currentParams = new URLSearchParams(search);
    if (
      currentPath !== "/library" ||
      Number(currentParams.get("deck")) !== deckId
    )
      return;
    currentParams.delete("deck");
    const next = "#/library" + (currentParams.size ? "?" + currentParams : "");
    history.replaceState(null, "", next);
    setHash(next);
  }
  function start(id: number | null) {
    if (!home) return;
    const { total, canContinue } = totalDue(home, id);
    if (!total && !canContinue) return;
    setNotice("");
    setMenu(false);
    study({
      deck: id,
      size: total,
      infiniteOn: canContinue ? home.date : undefined,
    });
    window.scrollTo(0, 0);
  }
  if (session)
    return (
      <Study
        plan={session}
        user={user}
        exit={() => {
          study(undefined);
          refresh();
          window.scrollTo(0, 0);
        }}
      />
    );
  return (
    <>
      <header className="app-nav">
        <div className="nav-inner">
          <a href="#/" aria-label="Memoraize home">
            <Brand />
          </a>
          <nav aria-label="Main navigation">
            {nav.map(({ path: target, name, icon: Icon }) => (
              <a
                href={"#" + target}
                key={target}
                aria-current={path === target ? "page" : undefined}
              >
                <Icon size={18} />
                <span>{name}</span>
                {target === "/sources" && !!home?.proposals && (
                  <i className="badge" />
                )}
              </a>
            ))}
          </nav>
          <div className="profile-actions">
            <ThemeToggle />
            <button
              className="primary new-card"
              aria-label="New card"
              disabled={!home}
              onClick={addCard}
            >
              <Plus size={24} />
              <span>New card</span>
            </button>
            <div className="profile" ref={profile}>
              <button
                className="avatar"
                aria-label="Account menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <span>{user.name[0].toUpperCase()}</span>
                <ChevronDown size={15} />
              </button>
              {menu && (
                <div className="dropdown">
                  <div>
                    <strong>{user.name}</strong>
                    <small>{user.email}</small>
                  </div>
                  <a href="#/settings" onClick={() => setMenu(false)}>
                    <Settings2 size={17} />
                    Settings
                  </a>
                  <button className="plain" onClick={logout}>
                    <LogOut size={17} />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <main className="page">
        {outdated && (
          <aside className="update-notice" role="status">
            <span>
              A new version of Memoraize is available. Save your changes before
              refreshing.
            </span>
            <button
              type="button"
              className="secondary compact"
              onClick={() => location.reload()}
            >
              <RefreshCw size={15} /> Refresh page
            </button>
          </aside>
        )}
        {logoutError && <Warning message={logoutError} />}
        {error && <Warning message={error} retry={retry} />}
        {!home && !error && <Loading text="Preparing your cards…" />}
        {home &&
          (path === "/library" ? (
            <Library
              key={deck}
              initial={deck}
              home={home}
              user={user}
              edit={edit}
              start={start}
              revision={revision}
              refreshHome={refresh}
            />
          ) : path === "/progress" ? (
            <Progress
              user={user}
              home={home}
              refresh={refresh}
              revision={revision}
            />
          ) : path === "/settings" ? (
            <Settings user={user} update={update} logout={logout} />
          ) : path === "/sources" ? (
            <Sources
              home={home}
              user={user}
              revision={revision}
              refresh={refresh}
              params={params}
              callback={callback}
            />
          ) : (
            <Today
              home={home}
              user={user}
              start={start}
              addCard={addCard}
              refresh={refresh}
              editDeck={(d) => edit({ type: "deck", deck: d })}
            />
          ))}
        {home && (
          <footer>
            <a href="#/settings">Settings</a> <span>·</span>
            <SourceLinks />
          </footer>
        )}
      </main>
      {home &&
        editor &&
        (editor.type === "deck" ? (
          <DeckForm
            deck={editor.deck}
            canDelete={home.decks.length > 1}
            close={() => edit(undefined)}
            refresh={refresh}
            onDeleted={clearDeletedDeck}
          />
        ) : (
          <CardForm
            editor={editor}
            decks={home.decks}
            close={() => edit(undefined)}
            refresh={refresh}
          />
        ))}
      {notice && (
        <aside className="toast" role="status">
          <Check size={18} />
          <span>{notice}</span>
          <button
            className="plain icon"
            aria-label="Dismiss"
            onClick={() => setNotice("")}
          >
            <X />
          </button>
        </aside>
      )}
    </>
  );
}

function App() {
  const [state, setSession] = useState<Session>();
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    api<Session>("/session")
      .then(setSession)
      .catch((e) => setError(e.message));
  }, []);
  const leave = useCallback(() => {
    setSession({ user: null, first: false });
    history.replaceState(null, "", "/");
    document.title = "Memoraize";
  }, []);
  useEffect(() => {
    load();
    window.addEventListener("expired", leave);
    return () => window.removeEventListener("expired", leave);
  }, [leave, load]);
  const enter = (user: User) => {
    invitation = "";
    setSession({ user, first: false });
  };
  if (!state)
    return (
      <main className="boot">
        <Brand />
        {error ? (
          <Warning message={error} retry={load} />
        ) : (
          <Loading text="Opening your study space…" />
        )}
      </main>
    );
  if (!state.user)
    return <Account first={state.first} invite={invitation} enter={enter} />;
  if (!state.user.enrolled) return <Onboard user={state.user} enter={enter} />;
  return <Application user={state.user} enter={enter} leave={leave} />;
}

initializeTheme();
createRoot(document.getElementById("root")!).render(<App />);
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener(
    "load",
    () => void navigator.serviceWorker.register("/sw.js").catch(() => {}),
  );
}
