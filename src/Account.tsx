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
import { api, type User, useAction } from "./data";
import { Brand, SourceLinks, Spinner, Warning } from "./ui";
import { ThemeToggle } from "./ThemeToggle";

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
            Aprenda hoje.
            <br />
            <em>Lembre amanhã.</em>
          </h1>
          <p>
            Transforme suas notas em cartões e revise no momento certo. Digite
            ou dite suas respostas.
          </p>
        </div>
      </aside>
      <section className="auth-body">
        <ThemeToggle />
        <div className="auth-fields">
          <span className="eyebrow">
            <ShieldCheck size={16} /> Acesso privado
          </span>
          <h1>{signup ? "Crie sua conta" : "Boas-vindas de volta"}</h1>
          <p>
            {signup
              ? "Use o convite para ativar seu espaço de estudos."
              : "Entre para continuar de onde parou."}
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
                Como quer ser chamado?
                <input
                  name="name"
                  placeholder="Seu nome"
                  autoComplete="given-name"
                  required
                  maxLength={80}
                />
              </label>
            )}
            <label>
              E-mail
              <input
                name="email"
                type="email"
                placeholder="voce@exemplo.com"
                required
                autoComplete="email"
                maxLength={254}
              />
            </label>
            <label>
              Senha
              <span className="with-icon">
                <input
                  name="password"
                  type={visible ? "text" : "password"}
                  autoComplete={signup ? "new-password" : "current-password"}
                  placeholder={
                    signup ? "Pelo menos 10 caracteres" : "Sua senha"
                  }
                  minLength={signup ? 10 : 1}
                  maxLength={200}
                  required
                />
                <button
                  type="button"
                  className="plain icon"
                  aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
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
                  Convite preenchido
                </div>
              ) : (
                <label>
                  Código de convite
                  <input
                    name="invitation"
                    required
                    autoComplete="off"
                    placeholder="Cole o código do arquivo de ativação"
                    maxLength={200}
                  />
                </label>
              ))}
            <Warning message={error} />
            <button className="primary big" type="submit" disabled={busy}>
              {signup ? "Criar conta" : "Entrar"}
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
                {signup ? "Já tenho uma conta" : "Tenho um convite"}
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
          <h1>Olá, {user.name.split(" ")[0]}!</h1>
          <p>Por onde você quer começar?</p>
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
                <strong>Experimentar com 12 cartões</strong>
                <small>Machine Learning, inglês e ciência da memória</small>
              </span>
              <ChevronRight />
            </button>
            <button
              className="option"
              disabled={busy}
              onClick={() => start(false, "/sources?setup=notion")}
            >
              <span className="deck-icon lilac">
                <NotebookText />
              </span>
              <span>
                <strong>Trazer notas do Notion</strong>
                <small>
                  Conecte sua conta e escolha quais páginas estudar.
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
                <strong>Criar meu primeiro cartão</strong>
                <small>Comece do zero com um baralho vazio.</small>
              </span>
              <ChevronRight />
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
