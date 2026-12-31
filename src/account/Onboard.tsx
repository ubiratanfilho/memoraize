import { ChevronRight, Layers3, NotebookText, Plus } from "lucide-react";
import { api, type User, useAction } from "../data";
import { Brand, Warning } from "../components/ui";
import { ThemeToggle } from "../components/ThemeToggle";

export function Onboard({
  user,
  enter,
}: {
  user: User;
  enter: (user: User) => void;
}) {
  const { run, busy, error } = useAction();
  function start(samples: boolean, path: string) {
    void run(async () => {
      const next = await api<User>("/setup", "POST", { samples });
      window.location.hash = path;
      enter(next);
    });
  }
  return (
    <main className="onboarding">
      <div className="between">
        <Brand />
        <ThemeToggle />
      </div>
      <section className="onboard-card">
        <div className="intro">
          <h1>Hi, {user.name.split(" ")[0]}!</h1>
          <p>How would you like to start?</p>
          <Warning message={error} />
          <div className="options">
            <button
              className="option"
              disabled={busy}
              onClick={() => start(true, "/")}
            >
              <span className="deck-icon mint">
                <Layers3 />
              </span>
              <span>
                <strong>Try 12 sample cards</strong>
                <small>Machine learning, English and memory science</small>
              </span>
              <ChevronRight />
            </button>
            <button
              className="option"
              disabled={busy}
              onClick={() => start(false, "/sources")}
            >
              <span className="deck-icon lilac">
                <NotebookText />
              </span>
              <span>
                <strong>Import study material</strong>
                <small>
                  Paste text or use a PDF, web page, Obsidian or Notion.
                </small>
              </span>
              <ChevronRight />
            </button>
            <button
              className="option"
              disabled={busy}
              onClick={() => start(false, "/library?create=1")}
            >
              <span className="deck-icon peach">
                <Plus />
              </span>
              <span>
                <strong>Create my first card</strong>
                <small>Start from scratch with an empty deck.</small>
              </span>
              <ChevronRight />
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
