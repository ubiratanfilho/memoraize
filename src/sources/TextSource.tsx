import { useState } from "react";
import { Upload } from "lucide-react";
import { api, ApiError, count, useAction } from "../data";
import { DeckSelect, FormButtons, Modal, Warning } from "../components/ui";
import { readNote } from "./reading";
import type { ImportProps } from "./source";

export function TextSource({ decks, refresh, close }: ImportProps) {
  const [deck, setDeck] = useState(decks[0].id);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [method, setMethod] = useState("later");
  const { busy, run, error, setError } = useAction();
  const firstLine = text.trim().split("\n", 1)[0].slice(0, 80);
  return (
    <Modal
      title="Paste text"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) {
            setError("Paste some text or choose a file to import.");
            return;
          }
          if (text.length > 60000) {
            setError(new ApiError("source_large").message);
            return;
          }
          if (
            method === "manual" &&
            !text.split("\n").some((line) => /\S.*::.*\S/.test(line))
          ) {
            setError("Use the format question :: answer on each line.");
            return;
          }
          void run(async () => {
            const { id } = await api<{ id: number }>("/sources", "POST", {
              provider: "text",
              deck_id: deck,
              title: title.trim() || firstLine,
              text,
            });
            if (method === "later") {
              refresh(
                "Note saved. Generate suggestions whenever you’re ready.",
              );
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
                  ? count(added, "suggestion created.", "suggestions created.")
                  : "No new suggestions. Check your existing cards.",
              );
            } catch (e) {
              refresh("Note saved. " + (e as Error).message);
            }
            close();
          });
        }}
      >
        <label>
          Note text
          <textarea
            data-initial-focus
            rows={7}
            required
            value={text}
            placeholder={
              method === "manual"
                ? "What is the capital of Peru? :: Lima"
                : "Paste the passage you want to study…"
            }
            onChange={(e) => setText(e.target.value)}
          />
          <small>
            {text.length.toLocaleString("en-US")} / 60,000 characters
          </small>
        </label>
        <label className="file">
          <Upload size={16} />
          Open .txt or .md
          <input
            type="file"
            accept=".md,.txt,text/plain,text/markdown"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = "";
              void run(async () => {
                setText(await readNote(file));
                if (!title)
                  setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 80));
              });
            }}
          />
        </label>
        <label>
          Note title · optional
          <input
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={firstLine || "Uses the first line of your text"}
          />
        </label>
        <DeckSelect decks={decks} value={deck} change={setDeck} />
        <label>
          Import method
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="later">Save and generate later</option>
            <option value="manual">Q&amp;A pairs (no AI)</option>
          </select>
        </label>
        {method === "manual" && (
          <p className="note">
            Enter one question :: answer pair per line, up to 100 pairs. Lines
            without :: are skipped.
          </p>
        )}
        <Warning message={error} />
        <FormButtons
          busy={busy}
          label={busy ? "Importing…" : "Import"}
          close={close}
        />
      </form>
    </Modal>
  );
}
