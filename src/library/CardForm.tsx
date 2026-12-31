import { useState } from "react";
import { Pause, Play, Trash2 } from "lucide-react";
import { api, type Deck, type Refresh, useAction } from "../data";
import {
  DeckSelect,
  DraftFields,
  draftValues,
  Evidence,
  FormButtons,
  Modal,
  Warning,
} from "../components/ui";
import { MathText } from "../components/MathText";
import type { Editor } from "./Library";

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
          ? "Card removed."
          : status === "active"
            ? "Card resumed."
            : "Card paused.",
      );
      close();
    });
  }
  return (
    <Modal
      title={deleting ? "Remove card?" : card ? "Edit card" : "New card"}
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
            “<MathText text={card.question} />” will be removed from your
            library and review queue. Your review history will stay intact.
          </p>
          <Warning message={error} />
          <FormButtons close={close} label="Remove" danger busy={busy} />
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
              refresh(card ? "Card updated." : "Card created.");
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
                  Reset intervals if the concept has changed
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
                      Pause card
                    </>
                  ) : (
                    <>
                      <Play size={16} />
                      Resume card
                    </>
                  )}
                </button>
                <button
                  className="link red"
                  type="button"
                  onClick={() => setDeleting(true)}
                >
                  <Trash2 size={16} />
                  Remove
                </button>
              </div>
            </>
          )}
          <Warning message={error} />
          <FormButtons
            close={close}
            label={card ? "Save changes" : "Create card"}
            busy={busy}
          />
        </form>
      )}
    </Modal>
  );
}
