import { useState } from "react";
import {
  ArrowRight,
  ExternalLink,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  api,
  ApiError,
  count,
  formatTime,
  type Deck,
  type Refresh,
  type User,
  useAction,
} from "../data";
import { FormButtons, Modal, Spinner, Warning } from "../components/ui";
import { type Source, type Overlay, formats, endpoint } from "./source";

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
    <Modal title="Generate with AI" close={close}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          confirm(images);
        }}
      >
        <div className="generation-summary">
          <Sparkles size={18} />
          <strong>{source.title}</strong>
        </div>
        {source.images > 0 &&
          (source.images > 12 ? (
            <p className="note">
              This page has {source.images} images. To include them, split the
              note into pages with up to 12 images each. This request will use
              only the text.
            </p>
          ) : (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={images}
                onChange={(event) => setImages(event.target.checked)}
              />
              Include {count(source.images, "Notion image", "Notion images")}
            </label>
          ))}
        <p className="note">
          Track progress in My sources. Suggestions become cards only after you
          approve them.
        </p>
        <FormButtons close={close} busy={false} label="Confirm generation" />
      </form>
    </Modal>
  );
}

export function SourceRow({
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
  const { icon: SourceIcon, name, color } = formats[source.provider];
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
            ? count(added, "suggestion created.", "suggestions created.")
            : "No new suggestions for this note.",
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
        <span className={"deck-icon " + color}>
          <SourceIcon />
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
          {source.path && <small>{source.path}</small>}
          <small>
            {name} · {deck?.title} · {count(source.cards, "card", "cards")} ·{" "}
            {count(source.pending, "suggestion", "suggestions")}
            {source.images > 0 &&
              " · " + count(source.images, "image", "images")}
          </small>
        </div>
        <button
          className="plain icon"
          disabled={busy}
          aria-label="Remove source"
          onClick={() => open({ remove: source })}
        >
          <Trash2 />
        </button>
      </div>
      <div className="source-sub">
        <div className="meta" role="status">
          {generating
            ? "Generating suggestions…"
            : source.status === "revoked"
              ? "Access lost. Linked cards are paused."
              : source.changed
                ? "Changes detected. Sync this page."
                : source.status === "empty"
                  ? "No study material on this page. Import its subpages."
                  : failure
                    ? "Generation interrupted"
                    : pending
                      ? "Ready to generate"
                      : source.pending
                        ? "Suggestions available"
                        : "No pending suggestions"}{" "}
          · {notion ? "Synced" : "Imported"} on{" "}
          {formatTime(source.checked_at, user.timezone)}
        </div>
        <div className="actions">
          {source.provider === "web" && source.url && (
            <button
              className="secondary compact"
              disabled={busy}
              onClick={() => open({ web: source.url! })}
            >
              <RefreshCw size={15} /> Reimport
            </button>
          )}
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
                      ? "This page has no study material of its own. Import its subpages."
                      : result.changed
                        ? "Content updated. Generate suggestions for the new version."
                        : "Page synced.",
                  );
                })
              }
            >
              <RefreshCw size={15} />
              Sync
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
                Generate with AI
              </button>
            ) : (
              <a className="link" href="#/settings">
                Set up OpenAI API key <ArrowRight size={15} />
              </a>
            ))}
          {!generating && pending && (
            <button
              className="secondary compact"
              disabled={busy}
              onClick={() => generate()}
            >
              Read :: pairs
            </button>
          )}
          {source.status !== "revoked" && source.status !== "empty" && (
            <button
              className="plain compact"
              onClick={() => open({ passages: source })}
            >
              View passages
            </button>
          )}
          {source.pending > 0 &&
            !source.changed &&
            source.status !== "revoked" && (
              <a
                className="link"
                href={"#/sources?tab=drafts&source=" + source.id}
              >
                Review <ArrowRight size={15} />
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
