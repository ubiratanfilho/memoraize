import { useState } from "react";
import { api, ApiError, useAction } from "../data";
import type { ImportProps, Source } from "./source";
import { DeckSelect, FormButtons, Modal, Warning } from "../components/ui";

type Article = { title: string; text: string; url: string };

export function WebSource({
  decks,
  sources,
  initialUrl,
  close,
  refresh,
}: ImportProps & { sources: Source[]; initialUrl: string }) {
  const [link, setLink] = useState(initialUrl);
  const [article, setArticle] = useState<Article>();
  const [existing, setExisting] = useState<Source>();
  const [deck, setDeck] = useState(decks[0].id);
  const { run, error, busy, setError } = useAction();

  async function submit() {
    if (!article) {
      const preview = await api<Article>("/sources/web/preview", "POST", {
        url: link,
      });
      const saved = sources.find(
        (s) => s.provider === "web" && s.url === preview.url,
      );
      setExisting(saved);
      setArticle({ ...preview, title: saved?.title ?? preview.title });
      return;
    }
    if (article.text.length > 60000) throw new ApiError("source_large");
    const result = await api<{ added: boolean; changed: boolean }>(
      "/sources",
      "POST",
      {
        provider: "web",
        title: article.title,
        deck_id: existing?.deck_id ?? deck,
        external_id: article.url,
        previous_revision: existing?.revision,
        text: article.text,
      },
    );
    refresh(
      result.added
        ? "Web page saved."
        : result.changed
          ? "Web page updated."
          : "This page is already up to date.",
    );
    close();
  }

  return (
    <Modal
      title="Import web page"
      close={() => {
        if (!busy || !article) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(submit);
        }}
      >
        {!article ? (
          <>
            <label>
              Public URL
              <input
                type="url"
                value={link}
                data-initial-focus
                required
                maxLength={2048}
                placeholder="https://example.org/article"
                disabled={busy}
                onChange={(e) => setLink(e.target.value)}
              />
            </label>
            <p className="note">
              Your server opens the link without signing in. For pages that
              require a login or JavaScript, use Paste text instead.
            </p>
          </>
        ) : (
          <>
            <div className="between">
              <a
                className="link"
                href={article.url}
                target="_blank"
                rel="noreferrer"
              >
                {new URL(article.url).hostname} ↗
              </a>
              <button
                className="plain compact"
                disabled={busy}
                type="button"
                onClick={() => {
                  setArticle(undefined);
                  setError("");
                }}
              >
                Change URL
              </button>
            </div>
            <label>
              Source title
              <input
                required
                value={article.title}
                maxLength={80}
                onChange={(e) =>
                  setArticle({ ...article, title: e.target.value })
                }
              />
            </label>
            <label>
              Text to import
              <textarea
                required
                rows={9}
                value={article.text}
                onChange={(e) =>
                  setArticle({ ...article, text: e.target.value })
                }
              />
              <small>
                {article.text.length.toLocaleString("en-US")} / 60,000
                characters · Keep the parts you want to study.
              </small>
            </label>
            {existing ? (
              <p className="note">
                This URL is already in{" "}
                {decks.find((d) => d.id === existing.deck_id)?.title}. Changed
                text replaces the saved passages and pending suggestions.
                Approved cards stay intact.
              </p>
            ) : (
              <DeckSelect decks={decks} value={deck} change={setDeck} />
            )}
          </>
        )}
        <Warning message={error} />
        <FormButtons
          busy={busy}
          close={close}
          label={
            article
              ? existing
                ? "Update source"
                : "Import page"
              : busy
                ? "Reading page…"
                : "Preview text"
          }
        />
      </form>
    </Modal>
  );
}
