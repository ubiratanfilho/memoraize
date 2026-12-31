import { useState } from "react";
import { ArrowRight, Check, Eye, EyeOff, ShieldCheck } from "lucide-react";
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
