import { useState } from "react";
import {
  ArrowLeft,
  CalendarSync,
  Check,
  KeyRound,
  LogOut,
  Languages,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { api, type Preferences, type User, useAction } from "./data";
import { Spinner, Warning } from "./ui";

function preferences(user: User): Preferences {
  const { name, retention, daily_limit, timezone, study_language, sync_days } =
    user;
  return {
    name,
    retention,
    daily_limit,
    timezone,
    study_language,
    sync_days,
  };
}

function KeySettings({
  user,
  update,
}: {
  user: User;
  update: (u: User) => void;
}) {
  const [key, setKey] = useState("");
  const [message, setMessage] = useState("");
  const { run, busy, error } = useAction();
  function store(value: string) {
    void run(async () => {
      const next = await api<User>("/settings/openai", "PUT", { value });
      update(next);
      setKey("");
      setMessage(value ? "API key saved." : "Personal API key removed.");
    });
  }
  return (
    <section className="panel settings-section">
      <h2>
        <KeyRound size={21} />
        AI features
      </h2>
      <div className="inline">
        <span className={"tag " + (user.has_key ? "mint" : "gray")}>
          {user.custom_key
            ? "Using your personal API key"
            : user.has_key
              ? "Using the server API key"
              : "No API key"}
        </span>
      </div>
      <p>
        Card generation, dictation, grading and review chats use the paid OpenAI
        API. Memoraize uses GPT-6.1 Terra with high reasoning effort for card
        generation and review chats.
      </p>
      {(!user.has_key || user.custom_key) && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            store(key.trim());
          }}
        >
          <label>
            {user.custom_key ? "Replace API key" : "OpenAI API key"}
            <input
              autoComplete="off"
              type="password"
              maxLength={600}
              placeholder="sk-…"
              value={key}
              required
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <p className="note">
            The server encrypts your key. Once saved, the key is never sent back
            to your browser.
          </p>
          <div className="actions">
            <button
              className="secondary"
              disabled={busy || !key.trim()}
              type="submit"
            >
              {busy ? <Spinner /> : <KeyRound size={17} />}Save key
            </button>
            {user.custom_key && (
              <button
                type="button"
                disabled={busy}
                className="link red"
                onClick={() => store("")}
              >
                Remove key
              </button>
            )}
          </div>
        </form>
      )}
      {message && (
        <p role="status" className="valid">
          {message}
        </p>
      )}
      <Warning message={error} />
    </section>
  );
}

export function Settings({
  user,
  update,
  logout,
}: {
  user: User;
  update: (u: User) => void;
  logout: () => void;
}) {
  const [values, setValues] = useState(preferences(user));
  const [saved, setSaved] = useState(false);
  const { run, error, busy } = useAction();
  const patch = (change: Partial<Preferences>) => {
    setSaved(false);
    setValues((v) => ({ ...v, ...change }));
  };
  const zones = Array.from(
    new Set([
      user.timezone,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      "UTC",
      ...Intl.supportedValuesOf("timeZone"),
    ]),
  );
  return (
    <div className="settings">
      <a className="link" href="#/">
        <ArrowLeft size={16} />
        Back to Today
      </a>
      <div className="page-title">
        <h1>Settings</h1>
      </div>
      <form
        id="preferences"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const next = await api<User>("/preferences", "PUT", values);
            setSaved(true);
            update(next);
          });
        }}
      >
        <section className="panel settings-section">
          <h2>
            <UserRound size={21} />
            Your account
          </h2>
          <p>{user.email}</p>
          <div className="field-grid">
            <label>
              Name
              <input
                value={values.name}
                required
                maxLength={80}
                autoComplete="given-name"
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              Time zone
              <select
                value={values.timezone}
                onChange={(e) => patch({ timezone: e.target.value })}
              >
                {zones.map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </select>
            </label>
          </div>
        </section>
        <section className="panel settings-section">
          <h2>
            <SlidersHorizontal size={21} />
            Spaced repetition
          </h2>
          <div className="field-grid">
            <label>
              New cards per day
              <input
                type="number"
                min="0"
                max="200"
                name="daily_limit"
                defaultValue={values.daily_limit}
                required
                onChange={(e) => patch({ daily_limit: +e.target.value })}
              />
            </label>
            <label>
              Desired retention (%)
              <input
                type="number"
                min="70"
                max="97"
                defaultValue={values.retention}
                required
                onChange={(e) => patch({ retention: +e.target.value })}
              />
            </label>
          </div>
          <p className="note">
            This limit applies across all decks. Set it to zero to review only
            cards you’ve already studied. FSRS starts at 90% retention. A higher
            target usually means more frequent reviews.
          </p>
        </section>
        <section className="panel settings-section">
          <h2>
            <Languages size={21} />
            Language and dictation
          </h2>
          <div className="field-grid">
            <label>
              Study language
              <select
                value={values.study_language}
                onChange={(e) =>
                  patch({
                    study_language: e.target
                      .value as Preferences["study_language"],
                  })
                }
              >
                <option value="pt-BR">Portuguese (Brazil)</option>
                <option value="en-US">English (US)</option>
              </select>
            </label>
          </div>
          <p className="note">
            This language guides card generation, grading and chat replies. When
            you finish dictating, OpenAI receives your audio for transcription.
            Memoraize saves neither recordings nor transcripts.
          </p>
        </section>
        <section className="panel settings-section">
          <h2>
            <CalendarSync size={21} />
            Notion
          </h2>
          <label>
            Sync selected pages
            <select
              value={values.sync_days}
              onChange={(e) => patch({ sync_days: +e.target.value })}
            >
              <option value={0}>Manually</option>
              <option value={1}>Every day</option>
              <option value={7}>Every 7 days</option>
              <option value={14}>Every 14 days</option>
            </select>
          </label>
          <p className="note">
            Syncing updates notes and image references. In Sources, you decide
            when to generate suggestions and which cards to approve.
          </p>
        </section>
      </form>
      <KeySettings user={user} update={update} />
      <Warning message={error} />
      <div className="between bottom-actions">
        <button className="plain red" onClick={logout}>
          <LogOut size={17} />
          Sign out
        </button>
        <button
          form="preferences"
          type="submit"
          className="primary"
          disabled={busy}
        >
          {busy ? <Spinner /> : <Check size={17} />}
          {saved ? "Saved" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
