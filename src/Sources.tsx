import { type ReactNode, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronRight,
  ExternalLink,
  FileText,
  Link2,
  NotebookText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Unlink2,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  count,
  formatTime,
  type Deck,
  type Draft,
  type Home,
  type Refresh,
  type User,
  useAction,
  useResource,
} from "./data";
import {
  NotionPageList,
  type NotionPage,
  type PageResults,
} from "./NotionPageList";
import {
  DeckSelect,
  DraftFields,
  draftValues,
  Evidence,
  FormButtons,
  Loading,
  Modal,
  Spinner,
  Warning,
} from "./ui";
import { MathText } from "./MathText";
import { CardChart } from "./CardChart";

type Source = {
  id: number;
  deck_id: number;
  title: string;
  url: string | null;
  provider: "text" | "notion";
  status: "ready" | "pending" | "revoked" | "empty";
  changed: boolean;
  checked_at: string;
  cards: number;
  images: number;
  revision: string;
  generating: boolean;
  generation_id: string | null;
  generation_error: string | null;
  pending: number;
};
type Proposal = Draft & {
  id: number;
  source_id: number;
  title: string;
  url: string | null;
  deck_id: number;
  reason: string;
  excerpt: string;
  action: "create" | "revise" | "replace" | "flag";
  previous: string | null;
};
type Index = {
  sources: Source[];
  proposals: Proposal[];
  connection: { workspace: string; kind: string } | null;
};
type Overlay =
  | "text"
  | "connect"
  | "pick"
  | "disconnect"
  | "webhook"
  | { passages: Source }
  | { remove: Source }
  | { edit: Proposal };
type Shared = { close: () => void; refresh: Refresh };
type NewProps = Shared & { decks: Deck[] };
const labels = {
  create: "Novo",
  revise: "Ajuste",
  replace: "Substituição",
  flag: "Conflito",
};
const endpoint = (s: Source) => "/sources/" + s.id;
const browseSections = {
  private: "Privadas",
  shared: "Compartilhadas",
  favorites: "Favoritas",
  recent: "Recentes",
};
type BrowseSection = keyof typeof browseSections;
type PageLocation = { section: BrowseSection } | { query: string };

function Connect({ close, refresh }: Shared) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Conectar ao Notion" close={close}>
      <div className="stack">
        <p>
          Autorize o acesso no Notion. Depois, selecione as páginas de estudo. O
          Memoraize só usa operações de leitura.
        </p>
        <p className="note">
          A autorização do Notion pode abranger outras páginas do workspace. O
          app salva apenas as que você escolher importar.
        </p>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const { url } = await api<{ url: string }>(
                "/notion/connect",
                "POST",
              );
              window.location.assign(url);
            })
          }
        >
          {busy ? <Spinner /> : <Link2 size={18} />}Continuar no Notion
          <ArrowRight size={17} />
        </button>
        <details>
          <summary>Usar uma integração interna</summary>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const value = new FormData(e.currentTarget).get("token");
              void run(async () => {
                await api("/notion/token", "PUT", { value });
                refresh("Notion conectado. Escolha as páginas para importar.");
                close();
              });
            }}
          >
            <p className="note">
              Compartilhe as páginas com uma{" "}
              <a
                className="link"
                href="https://www.notion.so/my-integrations"
                target="_blank"
                rel="noreferrer"
              >
                integração interna
              </a>{" "}
              de leitura e cole o token. O servidor o guarda criptografado.
            </p>
            <label>
              Token de integração
              <input
                name="token"
                type="password"
                required
                autoComplete="off"
                maxLength={600}
              />
            </label>
            <button disabled={busy} className="secondary">
              Conectar com token
            </button>
          </form>
        </details>
        <Warning message={error} />
      </div>
    </Modal>
  );
}
function WebhookSetup({ close }: { close: () => void }) {
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [configured, setConfigured] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <Modal title="Avisos de alterações" close={close}>
      <div className="stack">
        <p>
          Opcional para quem administra uma integração no Notion. O aviso marca
          uma página para atualização no próximo ciclo da sincronização. Você
          também pode sincronizar manualmente.
        </p>
        {!url && !configured && (
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await api<{ url: string; configured?: boolean }>(
                  "/notion/webhook/setup",
                  "POST",
                );
                if (result.configured) setConfigured(true);
                else setUrl(result.url);
              })
            }
          >
            Preparar verificação
          </button>
        )}
        {configured && !code && (
          <p className="valid">
            O servidor já tem uma chave de verificação configurada.
          </p>
        )}
        {url && !code && (
          <>
            <p className="note">
              Em até 15 minutos, crie uma assinatura de eventos de páginas em
              Webhooks na sua{" "}
              <a
                className="link"
                href="https://www.notion.so/my-integrations"
                target="_blank"
                rel="noreferrer"
              >
                integração do Notion
              </a>
              . Use este endereço e mantenha esta janela aberta.
            </p>
            <label>
              Endereço do webhook
              <textarea
                readOnly
                value={url}
                rows={3}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await api<{ code: string }>(
                    "/notion/webhook/verify",
                    "POST",
                  );
                  setCode(result.code);
                })
              }
            >
              Consultar código de verificação
            </button>
          </>
        )}
        {code && (
          <>
            <p>
              Copie o código no campo de verificação do Notion antes de fechar.
              Ele só aparece uma vez. Mantenha-o privado.
            </p>
            <label>
              Código de verificação
              <input
                type="password"
                readOnly
                value={code}
                autoComplete="off"
                onFocus={(e) => e.target.select()}
              />
            </label>
            <button
              className="secondary"
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(code);
                  setConfigured(true);
                })
              }
            >
              {configured ? "Copiado" : "Copiar código"}
            </button>
          </>
        )}
        <Warning message={error} />
      </div>
    </Modal>
  );
}

function TextSource({ decks, refresh, close }: NewProps) {
  const [deck, setDeck] = useState(decks[0].id);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [method, setMethod] = useState("later");
  const { busy, run, error, setError } = useAction();
  return (
    <Modal title="Importar texto" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (
            method === "manual" &&
            !text.split("\n").some((line) => /\S.*::.*\S/.test(line))
          ) {
            setError("Use o formato pergunta :: resposta em cada linha.");
            return;
          }
          void run(async () => {
            const { id } = await api<{ id: number }>("/sources", "POST", {
              provider: "text",
              deck_id: deck,
              title,
              text,
            });
            if (method === "later") {
              refresh("Nota salva. Você pode gerar sugestões quando quiser.");
              close();
              return;
            }
            try {
              const { added } = await api<{ added: number }>(
                "/sources/" + id + "/generate?method=manual",
                "POST",
              );
              if (added) window.location.hash = "/sources?tab=drafts";
              refresh(
                added
                  ? count(added, "sugestão criada.", "sugestões criadas.")
                  : "Nenhuma sugestão nova. Confira os cartões existentes.",
              );
            } catch (e) {
              refresh("Nota salva. " + (e as Error).message);
            }
            close();
          });
        }}
      >
        <label>
          Título da nota
          <input
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder="Ex. Métricas de classificação"
          />
        </label>
        <DeckSelect decks={decks} value={deck} change={setDeck} />
        <label>
          Como importar
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="later">Salvar para gerar depois</option>
            <option value="manual">Pergunta :: resposta, sem IA</option>
          </select>
        </label>
        <label>
          Texto da nota
          <textarea
            maxLength={60000}
            rows={6}
            required
            value={text}
            placeholder={
              method === "manual"
                ? "Qual é a capital do Peru? :: Lima"
                : "Cole aqui o trecho que quer estudar…"
            }
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className="file">
          <Upload size={16} />
          Abrir .txt ou .md
          <input
            type="file"
            accept=".md,.txt,text/plain,text/markdown"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 240000) {
                setError("A nota é grande demais. Divida o arquivo.");
                return;
              }
              const value = await file.text();
              if (value.length > 60000) {
                setError("Divida a nota em partes de até 60 mil caracteres.");
                return;
              }
              setError("");
              setText(value);
              if (!title)
                setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 80));
            }}
          />
        </label>
        {method === "manual" && (
          <p className="note">
            Um par por linha, até 100 pares. Linhas sem :: serão ignoradas.
          </p>
        )}
        <Warning message={error} />
        <FormButtons
          busy={busy}
          label={busy ? "Importando…" : "Importar"}
          close={close}
        />
      </form>
    </Modal>
  );
}
function Pick({ decks, refresh, close, mcp }: NewProps & { mcp: boolean }) {
  const [location, setLocation] = useState<PageLocation>({
    section: "private",
  });
  const [request, setRequest] = useState<{ cursor?: string }>({});
  const [section, setSection] = useState<BrowseSection>("private");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PageResults>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deck, setDeck] = useState(decks[0].id);
  const [createdDecks, setCreatedDecks] = useState<
    Pick<Deck, "id" | "title">[]
  >([]);
  const [addingDeck, setAddingDeck] = useState(false);
  const [picked, setPicked] = useState<NotionPage[]>([]);
  const [includeChildren, setIncludeChildren] = useState(true);
  const [step, setStep] = useState("");
  const create = useAction();
  const action = useAction();
  useEffect(() => {
    const controller = new AbortController();
    const { cursor } = request;
    const getPages =
      "section" in location
        ? api<PageResults>(
            "/notion/browse?" +
              new URLSearchParams(
                cursor
                  ? { section: location.section, cursor }
                  : { section: location.section },
              ),
            "GET",
            undefined,
            controller.signal,
          )
        : api<PageResults>(
            "/notion/search",
            "POST",
            { query: location.query, cursor },
            controller.signal,
          );
    void getPages
      .then((response) => {
        if (controller.signal.aborted) return;
        setResults((previous) => {
          const pages =
            cursor && previous
              ? [
                  ...new Map(
                    [...previous.pages, ...response.pages].map((p) => [
                      p.id,
                      p,
                    ]),
                  ).values(),
                ]
              : response.pages;
          return { ...response, pages };
        });
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [location, request]);

  function load(next: PageLocation, cursor?: string) {
    if (!cursor) setResults(undefined);
    setError("");
    setLoading(true);
    setLocation(next);
    setRequest({ cursor });
  }
  function browse(next: BrowseSection) {
    setSection(next);
    setQuery("");
    load({ section: next });
  }
  const busy = action.busy || create.busy;
  const destinations = [
    ...decks,
    ...createdDecks.filter(
      (created) => !decks.some((d) => d.id === created.id),
    ),
  ];
  return (
    <Modal
      title="Escolher páginas"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="search-line"
        onSubmit={(e) => {
          e.preventDefault();
          const next = query.trim();
          if (next) load({ query: next });
          else browse(section);
        }}
      >
        <input
          placeholder="Título ou link de página ou base"
          aria-label="Buscar página"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={650}
        />
        <button
          className="secondary icon"
          aria-label="Pesquisar no Notion"
          disabled={busy}
        >
          <Search />
        </button>
      </form>
      {"section" in location ? (
        mcp && (
          <div
            className="filters horizontal notion-sections"
            role="group"
            aria-label="Seções do Notion"
          >
            {(Object.entries(browseSections) as [BrowseSection, string][]).map(
              ([value, text]) => (
                <button
                  key={value}
                  className={"pill" + (section === value ? " selected" : "")}
                  aria-pressed={section === value}
                  disabled={busy}
                  onClick={() => browse(value)}
                >
                  {text}
                </button>
              ),
            )}
          </div>
        )
      ) : (
        <div className="inline notion-location">
          <button
            className="plain icon"
            aria-label="Voltar à lista do Notion"
            disabled={busy}
            onClick={() => browse(section)}
          >
            <ArrowLeft size={17} />
          </button>
          <strong>Resultados da busca</strong>
        </div>
      )}
      <Warning message={error} retry={() => load(location, request.cursor)} />
      {loading && !results && <Loading text="Buscando páginas…" />}
      {results && (
        <div className="picker">
          {!results.pages.length && (
            <p className="empty">
              Nenhuma página encontrada. Tente colar o link.
            </p>
          )}
          {!!results.pages.length && (
            <NotionPageList
              pages={results.pages}
              picked={picked}
              disabled={busy}
              toggle={(page, checked) =>
                setPicked((previous) =>
                  checked
                    ? [...previous, page]
                    : previous.filter((p) => p.id !== page.id),
                )
              }
            />
          )}
          {results.next_cursor && (
            <button
              type="button"
              className="plain"
              disabled={loading || busy}
              onClick={() => load(location, results.next_cursor!)}
            >
              {loading ? "Buscando…" : "Carregar mais páginas"}
            </button>
          )}
        </div>
      )}
      <div className="picker-destination">
        <DeckSelect decks={destinations} value={deck} change={setDeck} />
        {!addingDeck && (
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => {
              create.setError("");
              setAddingDeck(true);
            }}
          >
            <Plus size={17} /> Novo baralho
          </button>
        )}
      </div>
      {addingDeck && (
        <form
          className="stack picker-create"
          onSubmit={(e) => {
            e.preventDefault();
            const title = String(
              new FormData(e.currentTarget).get("title"),
            ).trim();
            if (!title) {
              create.setError("Digite o nome do baralho.");
              return;
            }
            void create.run(async () => {
              const created = await api<Pick<Deck, "id" | "title">>(
                "/decks",
                "POST",
                { title, color: "mint" },
              );
              setCreatedDecks((previous) => [...previous, created]);
              setDeck(created.id);
              setAddingDeck(false);
              refresh();
            });
          }}
        >
          <label>
            Nome do novo baralho
            <input
              name="title"
              autoFocus
              required
              maxLength={80}
              placeholder="Ex. Estatística"
              disabled={create.busy}
            />
          </label>
          <Warning message={create.error} />
          <div className="actions right">
            <button
              className="plain compact"
              type="button"
              disabled={create.busy}
              onClick={() => setAddingDeck(false)}
            >
              Cancelar criação
            </button>
            <button className="primary compact" disabled={create.busy}>
              {create.busy && <Spinner />} Criar baralho
            </button>
          </div>
        </form>
      )}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            let saved = 0;
            let existing = 0;
            const failures: string[] = [];
            const queue = [...picked];
            const seen = new Set(queue.map((page) => page.id));
            for (const [index, page] of queue.entries()) {
              setStep("Importando " + (index + 1) + " de " + queue.length);
              try {
                const result = await api<{
                  id: number | null;
                  children?: NotionPage[];
                  added?: boolean;
                }>("/sources", "POST", {
                  provider: "notion",
                  external_id: page.id,
                  title: page.title.slice(0, 80),
                  deck_id: deck,
                  include_children: includeChildren,
                });
                for (const child of result.children ?? []) {
                  if (!seen.has(child.id)) {
                    queue.push(child);
                    seen.add(child.id);
                  }
                }
                if (result.id !== null) {
                  if (result.added === false) existing++;
                  else saved++;
                }
              } catch (e) {
                failures.push(page.title + " · " + (e as Error).message);
              }
            }
            setStep("");
            if (!saved && !existing) {
              refresh();
              throw new Error(
                failures.join(" ") ||
                  "Nenhuma página selecionada contém material de estudo.",
              );
            }
            refresh(
              count(saved, "página salva", "páginas salvas") +
                ". " +
                (existing
                  ? count(
                      existing,
                      "página já importada",
                      "páginas já importadas",
                    ) + ". "
                  : "") +
                (failures.join(" ") ||
                  "Escolha a página em que quer gerar sugestões."),
            );
            close();
          });
        }}
      >
        <label className="checkbox">
          <input
            type="checkbox"
            checked={includeChildren}
            onChange={(e) => setIncludeChildren(e.target.checked)}
            disabled={busy}
          />
          Incluir subpáginas
        </label>
        <p className="note">
          Depois de importar, escolha Gerar com IA na página desejada.
          {mcp && " Você poderá incluir as imagens anexadas à página."}
        </p>
        <Warning message={action.error} />
        <div className="actions right">
          <button
            type="button"
            className="plain"
            onClick={close}
            disabled={busy}
          >
            Cancelar
          </button>
          <button
            className="primary"
            disabled={!picked.length || busy || addingDeck}
          >
            {action.busy ? (
              <>
                <Spinner />
                {step}
              </>
            ) : (
              "Importar " + count(picked.length, "página", "páginas")
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function Generate({
  source,
  close,
  confirm,
}: {
  source: Source;
  close: () => void;
  confirm: (includeImages: boolean) => void;
}) {
  const [images, setImages] = useState(
    source.images > 0 && source.images <= 12,
  );
  return (
    <Modal title="Gerar com IA" close={close}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          confirm(images);
        }}
      >
        <div className="generation-summary">
          <Sparkles size={18} />
          <div>
            <strong>{source.title}</strong>
            <p className="note">GPT-6.1 Terra · Raciocínio alto</p>
          </div>
        </div>
        <p>
          A OpenAI receberá esta nota e até 45 cartões ou sugestões
          relacionados. A geração será cobrada na sua conta da API.
        </p>
        {source.images > 0 &&
          (source.images > 12 ? (
            <p className="note">
              Esta página tem {source.images} imagens. Para incluí-las, divida a
              nota em páginas de até 12 imagens. Agora será usado apenas o
              texto.
            </p>
          ) : (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={images}
                onChange={(event) => setImages(event.target.checked)}
              />
              Incluir{" "}
              {count(source.images, "imagem do Notion", "imagens do Notion")}
            </label>
          ))}
        <p className="note">
          Você pode acompanhar a geração em Minhas fontes. As sugestões só viram
          cartões depois da sua aprovação.
        </p>
        <FormButtons close={close} busy={false} label="Confirmar geração" />
      </form>
    </Modal>
  );
}

type Passage = { text: string; cards: string[]; suggestions: string[] };
function Material({ source, close }: { source: Source; close: () => void }) {
  const { data, error, refresh } = useResource<Passage[]>(
    endpoint(source) + "/passages",
  );
  const [unlinked, filter] = useState(false);
  const missing = (p: Passage) => !p.cards.length && !p.suggestions.length;
  return (
    <Modal title="Trechos da fonte" close={close}>
      <div>
        <h3>{source.title}</h3>
        <p className="note">
          O vínculo indica qual trecho foi usado em cada cartão. Uma ideia pode
          aparecer em outros trechos também.
        </p>
      </div>
      {source.changed && (
        <p className="warning">
          A página mudou. Sincronize para ver a versão mais recente.
        </p>
      )}
      <Warning message={error} retry={refresh} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={unlinked}
              onChange={(e) => filter(e.target.checked)}
            />
            Só trechos sem vínculo ({data.filter(missing).length} de{" "}
            {data.length})
          </label>
          <div className="passages">
            {data
              .filter((p) => !unlinked || missing(p))
              .map((p, i) => (
                <article key={i}>
                  <p>{p.text}</p>
                  {p.cards.map((card, j) => (
                    <small key={j}>
                      <b>Cartão</b> · {card}
                    </small>
                  ))}
                  {p.suggestions.map((card, j) => (
                    <small key={j}>
                      <b>Sugestão</b> · {card}
                    </small>
                  ))}
                  {missing(p) && <small>Sem vínculo</small>}
                </article>
              ))}
            {unlinked && !data.some(missing) && (
              <p>Todos os trechos têm vínculos.</p>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}

function SourceRow({
  source,
  deck,
  user,
  open,
  refresh,
}: {
  source: Source;
  deck?: Deck;
  user: User;
  open: (value: Overlay) => void;
  refresh: Refresh;
}) {
  const sync = useAction();
  const generation = useAction();
  const [ask, setAsk] = useState<Source | null>(null);
  const notion = source.provider === "notion";
  const pending = source.status === "pending" && !source.changed;
  const generating = source.generating || generation.busy;
  const busy = generating || sync.busy;
  const failure =
    source.generation_error && !source.changed && source.status !== "revoked"
      ? new ApiError(source.generation_error).message
      : "";
  const path = endpoint(source);
  function generate(confirmation?: {
    revision: string;
    previous_generation: string | null;
    include_images: boolean;
  }) {
    const method = confirmation ? "ai" : "manual";
    setAsk(null);
    void generation.run(async () => {
      try {
        const { added } = await api<{ added: number }>(
          path + "/generate?method=" + method,
          "POST",
          confirmation,
        );
        refresh(
          added
            ? count(added, "sugestão criada.", "sugestões criadas.")
            : "Nenhuma sugestão nova para esta nota.",
        );
      } catch (err) {
        refresh();
        throw err;
      }
    });
  }
  return (
    <article className="source">
      <div className="row">
        <span className={"deck-icon " + (notion ? "lilac" : "mint")}>
          {notion ? <NotebookText /> : <FileText />}
        </span>
        <div className="grow">
          <strong>
            {source.url ? (
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.title} <ExternalLink size={14} />
              </a>
            ) : (
              source.title
            )}
          </strong>
          <small>
            {deck?.title} · {count(source.cards, "cartão", "cartões")} ·{" "}
            {count(source.pending, "sugestão", "sugestões")}
            {source.images > 0 &&
              " · " + count(source.images, "imagem", "imagens")}
          </small>
        </div>
        <button
          className="plain icon"
          disabled={busy}
          aria-label="Remover fonte"
          onClick={() => open({ remove: source })}
        >
          <Trash2 />
        </button>
      </div>
      <div className="source-sub">
        <div className="meta" role="status">
          {generating
            ? "Gerando sugestões…"
            : source.status === "revoked"
              ? "Sem acesso. Cartões suspensos."
              : source.changed
                ? "Alteração detectada. Sincronize esta página."
                : source.status === "empty"
                  ? "Sem conteúdo de estudo próprio. Importe as subpáginas."
                  : failure
                    ? "Geração interrompida"
                    : pending
                      ? "Pronta para gerar"
                      : source.pending
                        ? "Sugestões disponíveis"
                        : "Sem sugestões pendentes"}{" "}
          · {notion ? "Sincronizada" : "Importada"} em{" "}
          {formatTime(source.checked_at, user.timezone)}
        </div>
        <div className="actions">
          {notion && (
            <button
              className="secondary compact"
              disabled={busy}
              onClick={() =>
                void sync.run(async () => {
                  const result = await api<{ changed: boolean; empty?: true }>(
                    path + "/sync",
                    "POST",
                  );
                  refresh(
                    result.empty
                      ? "A página não tem conteúdo de estudo próprio. Importe as subpáginas."
                      : result.changed
                        ? "Conteúdo atualizado. Gere sugestões para a nova versão."
                        : "Página sincronizada.",
                  );
                })
              }
            >
              <RefreshCw size={15} />
              Sincronizar
            </button>
          )}
          {!generating &&
            !source.changed &&
            (source.status === "pending" || source.status === "ready") &&
            (user.has_key ? (
              <button
                className={pending ? "primary compact" : "secondary compact"}
                disabled={busy}
                onClick={() => setAsk(source)}
              >
                <Sparkles size={15} />
                Gerar com IA
              </button>
            ) : (
              <a className="link" href="#/settings">
                Configurar a chave da OpenAI <ArrowRight size={15} />
              </a>
            ))}
          {!generating && pending && (
            <button
              className="secondary compact"
              disabled={busy}
              onClick={() => generate()}
            >
              Ler pares ::
            </button>
          )}
          {source.status !== "revoked" && source.status !== "empty" && (
            <button
              className="plain compact"
              onClick={() => open({ passages: source })}
            >
              Ver trechos
            </button>
          )}
          {source.pending > 0 &&
            !source.changed &&
            source.status !== "revoked" && (
              <a
                className="link"
                href={"#/sources?tab=drafts&source=" + source.id}
              >
                Analisar <ArrowRight size={15} />
              </a>
            )}
          {busy && <Spinner />}
        </div>
        {ask && (
          <Generate
            source={ask}
            close={() => setAsk(null)}
            confirm={(images) =>
              generate({
                revision: ask.revision,
                previous_generation: ask.generation_id,
                include_images: images,
              })
            }
          />
        )}
        <Warning
          message={
            sync.error || (!generating && (generation.error || failure)) || ""
          }
        />
      </div>
    </article>
  );
}
function Suggestion({
  proposal,
  open,
  checked,
  select,
  resolve,
  busy,
}: {
  proposal: Proposal;
  open: (o: Overlay) => void;
  checked: boolean;
  select: () => void;
  resolve: (ids: number[], accept: boolean) => void;
  busy: boolean;
}) {
  const p = proposal;
  const conflict = p.action === "flag" || p.action === "replace";
  return (
    <article className="panel proposal stack">
      <div className="between">
        <div className="inline">
          {p.action === "create" && (
            <input
              type="checkbox"
              aria-label={"Selecionar " + p.question}
              checked={checked}
              onChange={select}
            />
          )}
          <span
            className={
              "tag " +
              (conflict ? "peach" : p.action === "revise" ? "lilac" : "mint")
            }
          >
            {labels[p.action]}
          </span>
          <small>{p.title}</small>
        </div>
      </div>
      {conflict && (
        <p className="warning">
          O cartão anterior está suspenso. A substituição começará com
          intervalos novos. Descartar mantém o anterior.
        </p>
      )}
      {p.previous && (
        <p className="note">
          Anterior · <MathText text={p.previous} />
        </p>
      )}
      <h3>
        <MathText text={p.question} />
      </h3>
      {p.visual?.side === "question" && <CardChart visual={p.visual} />}
      <p className="prose">
        <MathText text={p.answer} />
      </p>
      {p.visual?.side === "answer" && <CardChart visual={p.visual} revealed />}
      {p.criteria.length > 0 && (
        <ul className="criteria">
          {p.criteria.map((c, i) => (
            <li key={i}>
              <MathText text={c} />
            </li>
          ))}
        </ul>
      )}
      <p className="note">{p.reason}</p>
      <Evidence title={p.title} url={p.url} excerpt={p.excerpt} />
      <div className="actions">
        {p.action !== "flag" && (
          <button
            disabled={busy}
            className="primary compact"
            onClick={() => resolve([p.id], true)}
          >
            <Check size={16} />
            Aprovar
          </button>
        )}
        <button
          className="secondary compact"
          disabled={busy}
          onClick={() => open({ edit: p })}
        >
          <Pencil size={15} />
          Editar
        </button>
        <button
          className="plain compact"
          disabled={busy}
          onClick={() => resolve([p.id], false)}
        >
          <X size={15} />
          Descartar
        </button>
      </div>
    </article>
  );
}

export function Sources({
  home,
  user,
  refresh,
  revision,
  params,
  callback,
}: {
  home: Home;
  user: User;
  refresh: Refresh;
  revision: number;
  params: URLSearchParams;
  callback: string | null;
}) {
  const {
    data,
    error,
    refresh: retry,
  } = useResource<Index>("/sources", revision);
  const generating = data?.sources.some((s) => s.generating);
  useEffect(() => {
    if (!generating) return;
    const timer = window.setTimeout(() => {
      if (!document.hidden) retry();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [data, generating, retry]);
  const [overlay, open] = useState<Overlay | null>(
    params.get("setup") === "notion"
      ? "connect"
      : callback === "ok"
        ? "pick"
        : null,
  );
  const [checked, check] = useState<number[]>([]);
  const [keep, setKeep] = useState(true);
  const [authorizing, showNotice] = useState(callback === "error");
  const action = useAction();
  const tab = params.get("tab") === "drafts";
  const filter = Number(params.get("source"));
  function close() {
    if (action.busy) return;
    open(null);
    action.setError("");
    setKeep(true);
    if (params.has("setup")) window.history.replaceState(null, "", "#/sources");
  }
  function resolve(ids: number[], accept: boolean, edit?: Draft) {
    void action.run(async () => {
      await api("/proposals/resolve", "POST", { ids, accept, edit });
      check((c) => c.filter((id) => !ids.includes(id)));
      refresh(
        accept
          ? count(ids.length, "cartão aprovado.", "cartões aprovados.")
          : count(ids.length, "sugestão descartada.", "sugestões descartadas."),
      );
      open(null);
    });
  }
  if (error) return <Warning message={error} retry={retry} />;
  if (!data) return <Loading />;
  const shared = { close, refresh };
  const config = { ...shared, decks: home.decks };
  const drafts = data.proposals.filter(
    (p) => !filter || p.source_id === filter,
  );
  const selectable = drafts
    .filter((p) => p.action === "create")
    .map((p) => p.id);
  const selected = selectable.filter((id) => checked.includes(id));
  const dialogError = <Warning message={action.error} />;
  let modal: ReactNode;
  if (overlay === "connect") modal = <Connect {...shared} />;
  else if (overlay === "webhook") modal = <WebhookSetup close={close} />;
  else if (overlay === "text") modal = <TextSource {...config} />;
  else if (overlay === "pick")
    modal = data.connection && (
      <Pick {...config} mcp={data.connection.kind === "mcp"} />
    );
  else if (overlay === "disconnect")
    modal = (
      <Modal title="Desconectar o Notion?" close={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api("/notion/connection", "DELETE");
              refresh("Notion desconectado.");
              close();
            });
          }}
        >
          <p>
            As credenciais salvas serão removidas e os cartões vinculados
            ficarão suspensos. Você pode reconectar ou remover a fonte mantendo
            os cartões.
          </p>
          {dialogError}
          <FormButtons
            close={close}
            danger
            busy={action.busy}
            label="Desconectar"
          />
        </form>
      </Modal>
    );
  else if (overlay && "passages" in overlay)
    modal = <Material source={overlay.passages} close={close} />;
  else if (overlay && "edit" in overlay)
    modal = (
      <Modal title="Editar sugestão" close={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            resolve([overlay.edit.id], true, draftValues(e.currentTarget));
          }}
        >
          <DraftFields draft={overlay.edit} />
          <Evidence
            excerpt={overlay.edit.excerpt}
            title={overlay.edit.title}
            url={overlay.edit.url}
          />
          {dialogError}
          <FormButtons
            close={close}
            busy={action.busy}
            label="Salvar e aprovar"
          />
        </form>
      </Modal>
    );
  else if (overlay && "remove" in overlay)
    modal = (
      <Modal title="Remover fonte?" close={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api(endpoint(overlay.remove) + "?keep=" + keep, "DELETE");
              refresh("Fonte removida.");
              close();
            });
          }}
        >
          <p>
            Os trechos e as sugestões de “{overlay.remove.title}” serão
            removidos do Memoraize. A página original ficará intacta.
          </p>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={keep}
              onChange={(e) => setKeep(e.target.checked)}
            />
            Manter os cartões aprovados na biblioteca
          </label>
          {dialogError}
          <FormButtons
            close={close}
            danger
            busy={action.busy}
            label={keep ? "Remover fonte" : "Remover fonte e cartões"}
          />
        </form>
      </Modal>
    );
  return (
    <>
      <div className="page-title between">
        <div>
          <h1>Fontes</h1>
          <p>Escolha as notas que vão virar cartões.</p>
        </div>
        <button className="secondary" onClick={() => open("text")}>
          <FileText size={18} />
          Importar texto
        </button>
      </div>
      {authorizing && (
        <div className="warning">
          A conexão não foi concluída. Tente novamente.
          <button
            className="icon plain"
            aria-label="Fechar aviso"
            onClick={() => showNotice(false)}
          >
            <X />
          </button>
        </div>
      )}
      {!tab && (
        <section className="panel connection">
          <span className="deck-icon lilac">
            <NotebookText size={22} />
          </span>
          <div className="grow">
            <h3>Notion</h3>
            <p>
              {data.connection
                ? "Conectado · " + data.connection.workspace
                : "Importe páginas e acompanhe mudanças nas suas notas."}
            </p>
            {data.connection && (
              <a className="link" href="#/settings">
                {user.sync_days
                  ? "Sincronização a cada " +
                    count(user.sync_days, "dia", "dias")
                  : "Sincronização manual"}{" "}
                <ChevronRight size={15} />
              </a>
            )}
          </div>
          {data.connection ? (
            <div className="actions">
              {data.connection.kind !== "mcp" && (
                <button
                  className="plain compact"
                  onClick={() => open("webhook")}
                >
                  Webhook
                </button>
              )}
              <button className="primary" onClick={() => open("pick")}>
                <Plus size={17} />
                Escolher páginas
              </button>
              <button
                className="plain icon"
                aria-label="Desconectar Notion"
                title="Desconectar Notion"
                onClick={() => open("disconnect")}
              >
                <Unlink2 />
              </button>
            </div>
          ) : (
            <button className="primary" onClick={() => open("connect")}>
              <Link2 size={18} />
              Conectar Notion
            </button>
          )}
        </section>
      )}
      <div className="source-tabs">
        <a href="#/sources" aria-current={!tab ? "page" : undefined}>
          Minhas fontes <b>{data.sources.length}</b>
        </a>
        <a href="#/sources?tab=drafts" aria-current={tab ? "page" : undefined}>
          Sugestões <b>{data.proposals.length}</b>
        </a>
      </div>
      {!overlay && dialogError}
      {tab ? (
        <div className="stack">
          {filter > 0 && (
            <a className="link" href="#/sources?tab=drafts">
              Ver todas as fontes
            </a>
          )}
          {selectable.length > 0 && (
            <div className="between select-line">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={selected.length === Math.min(selectable.length, 100)}
                  onChange={() =>
                    check(
                      selected.length === Math.min(selectable.length, 100)
                        ? []
                        : selectable.slice(0, 100),
                    )
                  }
                />
                Selecionar novos
              </label>
              <button
                className="secondary compact"
                disabled={!selected.length || action.busy}
                onClick={() => resolve(selected, true)}
              >
                <CheckCheck size={17} />
                Aprovar ({selected.length})
              </button>
            </div>
          )}
          {drafts.length ? (
            drafts.map((p) => (
              <Suggestion
                key={p.id}
                busy={action.busy}
                proposal={p}
                checked={checked.includes(p.id)}
                open={open}
                resolve={resolve}
                select={() =>
                  check(
                    checked.includes(p.id)
                      ? checked.filter((id) => id !== p.id)
                      : [...checked, p.id].slice(0, 100),
                  )
                }
              />
            ))
          ) : (
            <div className="panel empty">
              <Sparkles size={28} />
              <h3>{generating ? "Geração em andamento" : "Tudo analisado"}</h3>
              <p>Novas sugestões vão aparecer aqui.</p>
              <a className="link" href="#/sources">
                Ver minhas fontes <ArrowRight size={15} />
              </a>
            </div>
          )}
        </div>
      ) : data.sources.length ? (
        <section className="panel rows">
          {data.sources.map((s) => (
            <SourceRow
              key={s.id}
              source={s}
              deck={home.decks.find((d) => d.id === s.deck_id)}
              open={open}
              user={user}
              refresh={refresh}
            />
          ))}
        </section>
      ) : (
        <section className="panel empty">
          <span className="deck-icon mint">
            <NotebookText />
          </span>
          <h3>Suas notas de estudo</h3>
          <p>
            Conecte o Notion ou importe um texto. Você escolhe o que entra na
            revisão.
          </p>
          <button className="link" onClick={() => open("text")}>
            Importar primeira nota <ArrowRight size={16} />
          </button>
        </section>
      )}
      {modal}
    </>
  );
}
