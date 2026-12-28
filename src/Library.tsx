import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  FolderPlus,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  SquareCheck,
  Trash2,
} from "lucide-react";
import {
  api,
  count,
  formatTime,
  type Card,
  type Color,
  type Deck,
  type Home,
  type Refresh,
  type Start,
  type User,
  totalDue,
  useAction,
  useResource,
} from "./data";
import {
  colorLabels,
  DeckIcon,
  DeckSelect,
  DraftFields,
  draftValues,
  Evidence,
  FormButtons,
  Loading,
  Modal,
  Warning,
} from "./ui";
import { MathText } from "./MathText";

export type Editor =
  { type: "deck"; deck?: Deck } | { type: "card"; card?: Card; deck: number };
export function DeckForm({
  deck,
  canDelete,
  close,
  refresh,
  onDeleted,
}: {
  deck?: Deck;
  canDelete: boolean;
  close: () => void;
  refresh: Refresh;
  onDeleted: (deckId: number) => void;
}) {
  const [color, setColor] = useState<Color>(deck?.color || "mint");
  const [deleting, setDeleting] = useState(false);
  const { run, error, busy } = useAction();
  return (
    <Modal
      title={
        deleting ? "Excluir baralho?" : deck ? "Editar baralho" : "Novo baralho"
      }
      close={close}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const title = new FormData(e.currentTarget).get("title");
          void run(async () => {
            if (deleting && deck) {
              await api("/decks/" + deck.id + "?contents=true", "DELETE");
              onDeleted(deck.id);
            } else {
              const result = await api<{ id: number }>(
                deck ? "/decks/" + deck.id : "/decks",
                deck ? "PUT" : "POST",
                { title, color },
              );
              if (!deck) window.location.hash = "/library?deck=" + result.id;
            }
            refresh(
              deleting
                ? "Baralho excluído."
                : deck
                  ? "Baralho atualizado."
                  : "Baralho criado.",
            );
            close();
          });
        }}
      >
        {deleting && deck ? (
          <>
            <p>
              “{deck.title}” e {count(deck.total, "cartão", "cartões")} sairão
              da biblioteca. Fontes e sugestões vinculadas ao baralho serão
              removidas do Memoraize.
            </p>
            <p className="note">
              Seu histórico de revisões e as páginas originais do Notion serão
              preservados.
            </p>
          </>
        ) : (
          <>
            <label>
              Nome do baralho
              <input
                defaultValue={deck?.title}
                name="title"
                maxLength={80}
                required
                placeholder="Ex. Estatística"
              />
            </label>
            <fieldset>
              <legend>Cor e ícone</legend>
              <div className="colors">
                {(Object.keys(colorLabels) as Color[]).map((c) => (
                  <button
                    key={c}
                    aria-label={colorLabels[c]}
                    type="button"
                    aria-pressed={c === color}
                    onClick={() => setColor(c)}
                  >
                    <DeckIcon color={c} />
                    {c === color && <Check size={14} />}
                  </button>
                ))}
              </div>
            </fieldset>
            {deck && canDelete && (
              <button
                className="link red"
                type="button"
                onClick={() => setDeleting(true)}
              >
                <Trash2 size={17} />
                Excluir baralho
              </button>
            )}
            {deck && !canDelete && (
              <p className="note">
                Crie outro baralho para poder excluir este.
              </p>
            )}
          </>
        )}
        <Warning message={error} />
        <FormButtons
          close={close}
          danger={deleting}
          label={
            deleting ? "Excluir com cartões" : deck ? "Salvar" : "Criar baralho"
          }
          busy={busy}
        />
      </form>
    </Modal>
  );
}

export function CardForm({
  editor,
  decks,
  close,
  refresh,
}: {
  editor: Extract<Editor, { type: "card" }>;
  decks: Deck[];
  close: () => void;
  refresh: Refresh;
}) {
  const { card } = editor;
  const [deck, setDeck] = useState(editor.deck);
  const [deleting, setDeleting] = useState(false);
  const { run, error, busy } = useAction();
  function change(status: "removed" | "active" | "paused") {
    if (!card) return;
    void run(async () => {
      await api("/cards/" + card.id, "PATCH", {
        version: card.version,
        status,
      });
      refresh(
        status === "removed"
          ? "Cartão removido."
          : status === "active"
            ? "Cartão reativado."
            : "Cartão pausado.",
      );
      close();
    });
  }
  return (
    <Modal
      title={
        deleting ? "Remover cartão?" : card ? "Editar cartão" : "Novo cartão"
      }
      close={close}
    >
      {deleting && card ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            change("removed");
          }}
        >
          <p>
            “<MathText text={card.question} />” vai sair da biblioteca e da fila
            de revisão. O histórico de estudo será preservado.
          </p>
          <Warning message={error} />
          <FormButtons close={close} label="Remover" danger busy={busy} />
        </form>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const values = {
              ...draftValues(e.currentTarget),
              deck_id: deck,
              version: card?.version,
              reset: new FormData(e.currentTarget).has("reset"),
            };
            void run(async () => {
              await api(
                card ? "/cards/" + card.id : "/cards",
                card ? "PUT" : "POST",
                values,
              );
              refresh(card ? "Cartão atualizado." : "Cartão criado.");
              close();
            });
          }}
        >
          <DeckSelect decks={decks} value={deck} change={setDeck} />
          <DraftFields draft={card} />
          {card && (
            <>
              <Evidence
                title={card.source_title}
                url={card.source_url}
                excerpt={card.excerpt}
              />
              {card.due_at && (
                <label className="checkbox">
                  <input type="checkbox" name="reset" />
                  Reiniciar os intervalos se o conceito mudou
                </label>
              )}
              <div className="between">
                <button
                  className="link"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    change(card.status === "active" ? "paused" : "active")
                  }
                >
                  {card.status === "active" ? (
                    <>
                      <Pause size={16} />
                      Pausar cartão
                    </>
                  ) : (
                    <>
                      <Play size={16} />
                      Reativar cartão
                    </>
                  )}
                </button>
                <button
                  className="link red"
                  type="button"
                  onClick={() => setDeleting(true)}
                >
                  <Trash2 size={16} />
                  Remover
                </button>
              </div>
            </>
          )}
          <Warning message={error} />
          <FormButtons
            close={close}
            label={card ? "Salvar alterações" : "Criar cartão"}
            busy={busy}
          />
        </form>
      )}
    </Modal>
  );
}

export function Library({
  home,
  user,
  initial,
  edit,
  start,
  revision,
  refreshHome,
}: {
  home: Home;
  user: User;
  initial: number;
  edit: (editor: Editor) => void;
  start: Start;
  revision: number;
  refreshHome: Refresh;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<Map<number, Card> | null>(null);
  const [confirm, setConfirm] = useState(false);
  const removal = useAction();
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [search]);
  const deck = home.decks.find((d) => d.id === initial);
  const selected = deck?.id || 0;
  const total = totalDue(deck ? [deck] : home.decks, home).total;
  const params = new URLSearchParams({
    offset: String(page * 40),
    search: query,
    status,
  });
  if (selected) params.set("deck_id", String(selected));
  const { data, loading, error, refresh } = useResource<Card[]>(
    "/cards?" + params,
    revision,
  );
  const n = data?.[0]?.total || 0;
  const visibleSelected =
    !!data?.length && data.every((c) => selection?.has(c.id));
  const selectedCount = selection?.size ?? 0;
  function choose(cards: Card[], checked: boolean) {
    setSelection((previous) => {
      if (!previous) return previous;
      const next = new Map(previous);
      for (const card of cards) {
        if (!checked) next.delete(card.id);
        else if (next.size < 1000) next.set(card.id, card);
      }
      return next;
    });
  }
  function removeSelected() {
    if (!selection?.size) return;
    void removal.run(async () => {
      const result = await api<{ removed: number }>("/cards/remove", "POST", {
        cards: Array.from(selection.values(), ({ id, version }) => ({
          id,
          version,
        })),
      });
      setConfirm(false);
      setSelection(null);
      refreshHome(
        count(result.removed, "cartão removido.", "cartões removidos."),
      );
    });
  }
  useEffect(() => {
    if (page && !loading && data?.length === 0) setPage((p) => p - 1);
  }, [data, loading, page]);
  return (
    <>
      <div className="page-title between">
        <div>
          <h1>Biblioteca</h1>
          <p>
            {count(home.decks.length, "baralho", "baralhos")} ·{" "}
            {count(
              home.decks.reduce((n, d) => n + d.total, 0),
              "cartão",
              "cartões",
            )}
          </p>
        </div>
        <button className="secondary" onClick={() => edit({ type: "deck" })}>
          <FolderPlus size={18} />
          Novo baralho
        </button>
      </div>
      <div className="filters horizontal">
        <a className={!selected ? "pill selected" : "pill"} href="#/library">
          Todos
        </a>
        {home.decks.map((d) => (
          <a
            href={"#/library?deck=" + d.id}
            className={selected === d.id ? "pill selected" : "pill"}
            key={d.id}
          >
            <i className={"dot " + d.color} />
            {d.title}
          </a>
        ))}
      </div>
      {deck && (
        <div className="between deck-heading">
          <div className="inline">
            <DeckIcon color={deck.color} />
            <h2>{deck.title}</h2>
            <button
              className="icon plain"
              aria-label="Editar baralho"
              onClick={() => edit({ type: "deck", deck })}
            >
              <Pencil />
            </button>
          </div>
          {total > 0 && (
            <button className="primary" onClick={() => start(selected)}>
              <Play size={16} fill="currentColor" />
              Revisar {total}
            </button>
          )}
        </div>
      )}
      <div className="library-filters">
        <label className="search">
          <Search size={19} />
          <input
            aria-label="Pesquisar cartões"
            type="search"
            placeholder="Buscar pergunta ou resposta"
            value={search}
            maxLength={180}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Filtrar por estado"
          value={status}
          onChange={(e) => {
            setPage(0);
            setStatus(e.target.value);
          }}
        >
          <option value="">Todos os estados</option>
          <option value="due">Para revisar</option>
          <option value="new">Novos</option>
          <option value="active">Ativos</option>
          <option value="paused">Pausados</option>
        </select>
      </div>
      <Warning message={error} retry={refresh} />
      {(selection || !!data?.length) && (
        <div className="between card-selection">
          {selection ? (
            <>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={visibleSelected}
                  disabled={
                    loading ||
                    !data?.length ||
                    (selectedCount === 1000 && !visibleSelected)
                  }
                  onChange={(e) => choose(data!, e.target.checked)}
                />
                Selecionar nesta página
              </label>
              <div className="actions">
                <button
                  className="plain compact"
                  onClick={() => setSelection(null)}
                >
                  Cancelar seleção
                </button>
                <button
                  className="secondary red compact"
                  disabled={!selectedCount}
                  onClick={() => {
                    removal.setError("");
                    setConfirm(true);
                  }}
                >
                  <Trash2 size={16} />
                  Remover ({selectedCount})
                </button>
              </div>
            </>
          ) : (
            <button
              className="plain compact"
              onClick={() => setSelection(new Map())}
            >
              <SquareCheck size={17} />
              Selecionar cartões
            </button>
          )}
        </div>
      )}
      {!error && (
        <div className="panel rows">
          {!data ? (
            <Loading />
          ) : !data.length ? (
            <div className="empty">
              <p>
                {query || status
                  ? "Nenhum cartão corresponde ao filtro."
                  : "Este espaço ainda está vazio."}
              </p>
              {!query && !status && (
                <button
                  className="link"
                  onClick={() =>
                    edit({ type: "card", deck: selected || home.decks[0].id })
                  }
                >
                  <Plus />
                  Criar um cartão
                </button>
              )}
            </div>
          ) : (
            data.map((card) => {
              const owner = home.decks.find((d) => d.id === card.deck_id);
              const paused = card.revoked || card.status !== "active";
              const due =
                card.due_at && Date.parse(card.due_at) <= Date.parse(home.now);
              const label = card.revoked
                ? "Sem acesso"
                : card.status === "conflict"
                  ? "Conflito"
                  : paused
                    ? "Pausado"
                    : !card.due_at
                      ? "Novo"
                      : due
                        ? "Revisar"
                        : "Agendado";
              const details = (
                <>
                  <span className="grow">
                    <strong>
                      <MathText text={card.question} />
                    </strong>
                    <small>
                      {owner?.title}
                      {!paused &&
                        card.due_at &&
                        " · " + formatTime(card.due_at, user.timezone)}
                    </small>
                  </span>
                  <span
                    className={
                      "tag " +
                      (paused
                        ? "gray"
                        : !card.due_at
                          ? "lilac"
                          : due
                            ? "peach"
                            : "mint")
                    }
                  >
                    {label}
                  </span>
                </>
              );
              return selection ? (
                <label className="row card-row checkbox" key={card.id}>
                  <input
                    type="checkbox"
                    checked={selection.has(card.id)}
                    disabled={
                      loading ||
                      (selectedCount === 1000 && !selection.has(card.id))
                    }
                    onChange={(e) => choose([card], e.target.checked)}
                  />
                  {details}
                </label>
              ) : (
                <button
                  key={card.id}
                  className="row card-row"
                  onClick={() => {
                    if (card.status === "conflict" || card.revoked)
                      window.location.hash =
                        "/sources?tab=" + (card.revoked ? "sources" : "drafts");
                    else edit({ type: "card", card, deck: card.deck_id });
                  }}
                >
                  {owner && <DeckIcon color={owner.color} />}
                  {details}
                  <ChevronRight size={17} />
                </button>
              );
            })
          )}
        </div>
      )}
      {confirm && selection && (
        <Modal
          title={"Remover " + count(selectedCount, "cartão?", "cartões?")}
          close={() => {
            if (!removal.busy) setConfirm(false);
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              removeSelected();
            }}
          >
            <p>
              Estes cartões sairão da biblioteca e da fila de revisão. Seu
              histórico será preservado.
            </p>
            <ul className="selected-cards">
              {Array.from(selection.values(), (card) => (
                <li key={card.id}>
                  <MathText text={card.question} />
                </li>
              ))}
            </ul>
            <Warning
              message={removal.error}
              retry={() => {
                setConfirm(false);
                setSelection(new Map());
                refresh();
              }}
            />
            <FormButtons
              close={() => setConfirm(false)}
              label="Remover selecionados"
              busy={removal.busy}
              danger
            />
          </form>
        </Modal>
      )}
      {n > 0 && (
        <div className="between pagination">
          <small>
            {page * 40 + 1}–{Math.min(n, page * 40 + 40)} de {n}
          </small>
          {n > 40 && (
            <div className="actions">
              <button
                className="secondary icon"
                aria-label="Página anterior"
                disabled={!page || loading}
                onClick={() => setPage(page - 1)}
              >
                <ArrowLeft />
              </button>
              <button
                className="secondary icon"
                aria-label="Próxima página"
                disabled={(page + 1) * 40 >= n || loading}
                onClick={() => setPage(page + 1)}
              >
                <ArrowRight />
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
