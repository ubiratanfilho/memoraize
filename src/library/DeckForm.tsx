import { useState } from "react";
import { Check, Trash2 } from "lucide-react";
import {
  api,
  count,
  type Color,
  type Deck,
  type Refresh,
  useAction,
} from "../data";
import {
  colorLabels,
  DeckIcon,
  FormButtons,
  Modal,
  Warning,
} from "../components/ui";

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
      title={deleting ? "Delete deck?" : deck ? "Edit deck" : "New deck"}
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
                ? "Deck deleted."
                : deck
                  ? "Deck updated."
                  : "Deck created.",
            );
            close();
          });
        }}
      >
        {deleting && deck ? (
          <>
            <p>
              “{deck.title}” and {count(deck.total, "card", "cards")} will leave
              your library. Memoraize will also remove the sources and
              suggestions linked to this deck.
            </p>
            <p className="note">
              Your review history and original materials will stay intact.
            </p>
          </>
        ) : (
          <>
            <label>
              Deck name
              <input
                defaultValue={deck?.title}
                name="title"
                maxLength={80}
                required
                placeholder="e.g. Statistics"
              />
            </label>
            <fieldset>
              <legend>Color and icon</legend>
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
                Delete deck
              </button>
            )}
            {deck && !canDelete && (
              <p className="note">
                Create another deck before deleting this one.
              </p>
            )}
          </>
        )}
        <Warning message={error} />
        <FormButtons
          close={close}
          danger={deleting}
          label={
            deleting ? "Delete deck and cards" : deck ? "Save" : "Create deck"
          }
          busy={busy}
        />
      </form>
    </Modal>
  );
}
