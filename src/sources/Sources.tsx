import { type ReactNode, useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCheck,
  ChevronRight,
  Files,
  Sparkles,
  X,
} from "lucide-react";
import {
  api,
  count,
  type Draft,
  type Home,
  type Refresh,
  type User,
  useAction,
  useResource,
} from "../data";
import {
  DraftFields,
  draftValues,
  Evidence,
  FormButtons,
  Loading,
  Modal,
  Warning,
} from "../components/ui";
import { ObsidianSource } from "./ObsidianSource";
import { PdfSource } from "./PdfSource";
import { WebSource } from "./WebSource";
import { type SourceIndex, type Overlay, formats, endpoint } from "./source";
import { TextSource } from "./TextSource";
import { ConnectNotion } from "./notion/ConnectNotion";
import { NotionPicker } from "./notion/NotionPicker";
import { WebhookSetup } from "./notion/WebhookSetup";
import { SourceRow } from "./SourceRow";
import { SourcePassages } from "./SourcePassages";
import { Suggestion } from "./Suggestion";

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
  } = useResource<SourceIndex>("/sources", revision);
  const generating = data?.sources.some((s) => s.generating);
  useEffect(() => {
    if (!generating) return;
    const timer = window.setTimeout(() => {
      if (!document.hidden) retry();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [data, generating, retry]);
  const [overlay, open] = useState<Overlay | null>(
    callback === "ok" ? "notion" : null,
  );
  const [checked, check] = useState<number[]>([]);
  const [keep, setKeep] = useState(true);
  const [authorizing, showNotice] = useState(callback === "error");
  const action = useAction();
  const tab = params.get("tab") === "drafts";
  const filter = Number(params.get("source"));
  const managingNotion = overlay === "disconnect" || overlay === "webhook";
  function close() {
    if (action.busy) return;
    open(managingNotion ? "notion" : null);
    action.setError("");
    setKeep(true);
  }
  function resolve(ids: number[], accept: boolean, edit?: Draft) {
    void action.run(async () => {
      await api("/proposals/resolve", "POST", { ids, accept, edit });
      check((c) => c.filter((id) => !ids.includes(id)));
      refresh(
        accept
          ? count(ids.length, "card approved.", "cards approved.")
          : count(
              ids.length,
              "suggestion discarded.",
              "suggestions discarded.",
            ),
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
  if (overlay === "notion")
    modal = !data.connection && <ConnectNotion {...shared} />;
  else if (overlay === "webhook") modal = <WebhookSetup close={close} />;
  else if (overlay === "text") modal = <TextSource {...config} />;
  else if (overlay === "pdf") modal = <PdfSource {...config} />;
  else if (overlay === "obsidian")
    modal = <ObsidianSource {...config} sources={data.sources} />;
  else if (overlay === "disconnect")
    modal = (
      <Modal title="Disconnect Notion?" close={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api("/notion/connection", "DELETE");
              refresh("Notion disconnected.");
              open(null);
            });
          }}
        >
          <p>
            Memoraize will remove your saved credentials and pause linked cards.
            You can reconnect or remove the source and keep the cards.
          </p>
          {dialogError}
          <FormButtons
            close={close}
            danger
            busy={action.busy}
            label="Disconnect"
          />
        </form>
      </Modal>
    );
  else if (overlay && "web" in overlay)
    modal = (
      <WebSource {...config} sources={data.sources} initialUrl={overlay.web} />
    );
  else if (overlay && "passages" in overlay)
    modal = <SourcePassages source={overlay.passages} close={close} />;
  else if (overlay && "edit" in overlay)
    modal = (
      <Modal title="Edit suggestion" close={close}>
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
            label="Save and approve"
          />
        </form>
      </Modal>
    );
  else if (overlay && "remove" in overlay)
    modal = (
      <Modal title="Remove source?" close={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api(endpoint(overlay.remove) + "?keep=" + keep, "DELETE");
              refresh("Source removed.");
              close();
            });
          }}
        >
          <p>
            Memoraize will remove passages and suggestions from “
            {overlay.remove.title}”. The original material will stay intact.
          </p>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={keep}
              onChange={(e) => setKeep(e.target.checked)}
            />
            Keep approved cards in the library
          </label>
          {dialogError}
          <FormButtons
            close={close}
            danger
            busy={action.busy}
            label={keep ? "Remove source" : "Remove source and cards"}
          />
        </form>
      </Modal>
    );
  return (
    <>
      <div className="page-title">
        <h1>Sources</h1>
        <p>Choose what you’d like to turn into cards.</p>
      </div>
      {!tab && (
        <div
          className="import-options"
          role="group"
          aria-label="Import sources"
        >
          {(["text", "pdf", "web", "obsidian", "notion"] as const).map(
            (provider) => {
              const { icon: Icon, name, color } = formats[provider];
              return (
                <button
                  className="panel"
                  key={provider}
                  onClick={() =>
                    open(provider === "web" ? { web: "" } : provider)
                  }
                >
                  <span className={"deck-icon " + color}>
                    <Icon size={21} />
                  </span>
                  {provider === "text" ? "Paste text" : name}
                  <ChevronRight size={16} />
                </button>
              );
            },
          )}
        </div>
      )}
      {authorizing && (
        <div className="warning">
          Couldn’t connect to Notion. Try again.
          <button
            className="icon plain"
            aria-label="Dismiss notice"
            onClick={() => showNotice(false)}
          >
            <X />
          </button>
        </div>
      )}
      <div className="source-tabs">
        <a href="#/sources" aria-current={!tab ? "page" : undefined}>
          My sources <b>{data.sources.length}</b>
        </a>
        <a href="#/sources?tab=drafts" aria-current={tab ? "page" : undefined}>
          Suggestions <b>{data.proposals.length}</b>
        </a>
      </div>
      {!overlay && dialogError}
      {tab ? (
        <div className="stack">
          {filter > 0 && (
            <a className="link" href="#/sources?tab=drafts">
              View all sources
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
                Select new
              </label>
              <button
                className="secondary compact"
                disabled={!selected.length || action.busy}
                onClick={() => resolve(selected, true)}
              >
                <CheckCheck size={17} />
                Approve ({selected.length})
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
              <h3>{generating ? "Generating suggestions" : "All caught up"}</h3>
              <p>New suggestions will appear here.</p>
              <a className="link" href="#/sources">
                View my sources <ArrowRight size={15} />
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
            <Files />
          </span>
          <h3>Your study notes</h3>
          <p>Add a source above. You decide which suggestions become cards.</p>
        </section>
      )}
      {data.connection && (overlay === "notion" || managingNotion) && (
        <NotionPicker
          {...config}
          connection={data.connection}
          syncDays={user.sync_days}
          manage={open}
        />
      )}
      {modal}
    </>
  );
}
