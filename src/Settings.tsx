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
      setMessage(value ? "Chave salva." : "Chave pessoal removida.");
    });
  }
  return (
    <section className="panel settings-section">
      <h2>
        <KeyRound size={21} />
        Inteligência artificial
      </h2>
      <div className="inline">
        <span className={"tag " + (user.has_key ? "mint" : "gray")}>
          {user.custom_key
            ? "Chave pessoal configurada"
            : user.has_key
              ? "Chave do servidor configurada"
              : "Sem chave"}
        </span>
      </div>
      <p>
        A geração de cartões, o ditado e a correção usam a API paga da OpenAI. A
        geração usa o GPT-6.1 Terra com raciocínio alto.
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
            {user.custom_key ? "Substituir chave" : "Chave da API da OpenAI"}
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
            A chave fica criptografada no servidor. Ela não volta para o
            navegador depois de salva.
          </p>
          <div className="actions">
            <button
              className="secondary"
              disabled={busy || !key.trim()}
              type="submit"
            >
              {busy ? <Spinner /> : <KeyRound size={17} />}Salvar chave
            </button>
            {user.custom_key && (
              <button
                type="button"
                disabled={busy}
                className="link red"
                onClick={() => store("")}
              >
                Remover chave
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
        Voltar para hoje
      </a>
      <div className="page-title">
        <h1>Configurações</h1>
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
            Sua conta
          </h2>
          <p>{user.email}</p>
          <div className="field-grid">
            <label>
              Nome
              <input
                value={values.name}
                required
                maxLength={80}
                autoComplete="given-name"
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              Fuso horário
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
            Repetição espaçada
          </h2>
          <div className="field-grid">
            <label>
              Cartões novos por dia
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
              Retenção desejada (%)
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
            O limite vale para todos os baralhos juntos. Use zero para rever
            apenas os cartões já estudados. O FSRS começa em 90% de retenção.
            Aumentar essa meta costuma gerar revisões mais frequentes.
          </p>
        </section>
        <section className="panel settings-section">
          <h2>
            <Languages size={21} />
            Idioma e ditado
          </h2>
          <div className="field-grid">
            <label>
              Idioma de estudo
              <select
                value={values.study_language}
                onChange={(e) =>
                  patch({
                    study_language: e.target
                      .value as Preferences["study_language"],
                  })
                }
              >
                <option value="pt-BR">Português (Brasil)</option>
                <option value="en-US">Inglês (EUA)</option>
              </select>
            </label>
          </div>
          <p className="note">
            O idioma orienta a criação de cartões e a avaliação das respostas.
            Ao concluir o ditado, o áudio é enviado à OpenAI para transcrição. O
            Memoraize não salva gravações nem transcrições.
          </p>
        </section>
        <section className="panel settings-section">
          <h2>
            <CalendarSync size={21} />
            Notion
          </h2>
          <label>
            Sincronizar páginas selecionadas
            <select
              value={values.sync_days}
              onChange={(e) => patch({ sync_days: +e.target.value })}
            >
              <option value={0}>Apenas quando eu pedir</option>
              <option value={1}>Todos os dias</option>
              <option value={7}>A cada 7 dias</option>
              <option value={14}>A cada 14 dias</option>
            </select>
          </label>
          <p className="note">
            A sincronização atualiza as notas e as referências às imagens. Em
            Fontes, você escolhe quando gerar sugestões e quais cartões aprovar.
          </p>
        </section>
      </form>
      <KeySettings user={user} update={update} />
      <Warning message={error} />
      <div className="between bottom-actions">
        <button className="plain red" onClick={logout}>
          <LogOut size={17} />
          Sair da conta
        </button>
        <button
          form="preferences"
          type="submit"
          className="primary"
          disabled={busy}
        >
          {busy ? <Spinner /> : <Check size={17} />}
          {saved ? "Salvo" : "Salvar alterações"}
        </button>
      </div>
    </div>
  );
}
