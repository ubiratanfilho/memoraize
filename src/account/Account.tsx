import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Layers3,
  NotebookText,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { api, type User, useAction } from "../data";
import { Brand, SourceLinks, Spinner, Warning } from "../components/ui";
import { ThemeToggle } from "../components/ThemeToggle";

export function Account({
  first,
  invite,
  enter,
}: {
  first: boolean;
  invite: string;
  enter: (u: User) => void;
}) {
  const [signup, setSignup] = useState(first);
  const [visible, setVisible] = useState(false);
  const { run, busy, error, setError } = useAction();
  return (
    <main className="account">
      <aside className="welcome">
        <Brand />
        <div className="welcome-title">
          <h1>
            Learn today.
            <br />
            <em>Remember tomorrow.</em>
          </h1>
          <p>
            Turn your notes into flashcards and review them at the right time.
            Type or dictate your answers.
          </p>
        </div>
      </aside>
      <section className="auth-body">
        <ThemeToggle />
        <div className="auth-fields">
          <span className="eyebrow">
            <ShieldCheck size={16} /> Private access
          </span>
          <h1>{signup ? "Create your account" : "Welcome back"}</h1>
          <p>
            {signup
              ? "Use your invitation code to set up your study space."
              : "Sign in to pick up where you left off."}
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const body = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () =>
                enter(
                  await api<User>(
                    signup ? "/register" : "/login",
                    "POST",
                    body,
                  ),
                ),
              );
            }}
          >
            {signup && (
              <label>
                What should we call you?
                <input
                  name="name"
                  placeholder="Your name"
                  autoComplete="given-name"
                  required
                  maxLength={80}
                />
              </label>
            )}
            <label>
              Email
              <input
                name="email"
                type="email"
                placeholder="you@example.com"
                required
                autoComplete="email"
                maxLength={254}
              />
            </label>
            <label>
              Password
              <span className="with-icon">
                <input
                  name="password"
                  type={visible ? "text" : "password"}
                  autoComplete={signup ? "new-password" : "current-password"}
                  placeholder={
                    signup ? "At least 10 characters" : "Your password"
                  }
                  minLength={signup ? 10 : 1}
                  maxLength={200}
                  required
                />
                <button
                  type="button"
                  className="plain icon"
                  aria-label={visible ? "Hide password" : "Show password"}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </label>
            {signup &&
              (invite ? (
                <div className="valid">
                  <input type="hidden" name="invitation" value={invite} />
                  <Check size={16} />
                  Invitation code filled in
                </div>
              ) : (
                <label>
                  Invitation code
                  <input
                    name="invitation"
                    required
                    autoComplete="off"
                    placeholder="Paste the code from your invitation file"
                    maxLength={200}
                  />
                </label>
              ))}
            <Warning message={error} />
            <button className="primary big" type="submit" disabled={busy}>
              {signup ? "Create account" : "Sign in"}
              {busy ? <Spinner /> : <ArrowRight size={19} />}
            </button>
            {first && (
              <button
                type="button"
                className="link center"
                onClick={() => {
                  setError("");
                  setSignup(!signup);
                }}
              >
                {signup ? "I already have an account" : "I have an invitation"}
              </button>
            )}
          </form>
        </div>
        <small className="auth-note">
          Memoraize · <SourceLinks />
        </small>
      </section>
    </main>
  );
}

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
