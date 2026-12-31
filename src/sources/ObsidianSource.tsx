import { useState } from "react";
import { FileText, FolderOpen } from "lucide-react";
import { api, count, useAction } from "../data";
import { obsidianText, readNote } from "./reading";
import type { ImportProps, Source } from "./source";
import { DeckSelect, Modal, Spinner, Warning } from "../components/ui";

type Note = { file: File; path: string; existing?: Source };

export function ObsidianSource({
  decks,
  sources,
  refresh,
  close,
}: ImportProps & { sources: Source[] }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Note[]>([]);
  const [deck, setDeck] = useState(decks[0].id);
  const [step, setStep] = useState("");
  const { run, busy, error, setError } = useAction();
  const filtered = notes.filter((n) =>
    n.path.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const shown = filtered.slice(0, 100);
  const all = shown.length > 0 && shown.every((n) => picked.includes(n));
  const updating = picked.filter((n) => n.existing).length;

  function choose(input: HTMLInputElement, folder: boolean) {
    if (!input.files?.length) return;
    const existing = new Map(
      sources.filter((s) => s.provider === "obsidian").map((s) => [s.path, s]),
    );
    const files = Array.from(input.files)
      .map((file) => ({ file, path: file.webkitRelativePath || file.name }))
      .filter(
        (n) =>
          /\.md$/i.test(n.path) &&
          !n.path.split("/").some((part) => part.startsWith(".")),
      )
      .map((n) => ({ ...n, existing: existing.get(n.path) }))
      .sort((a, b) => a.path.localeCompare(b.path));
    input.value = "";
    setQuery("");
    if (new Set(files.map((n) => n.path)).size !== files.length) {
      setError(
        "Some notes share a filename. Choose their parent folder to keep the paths distinct.",
      );
      setNotes([]);
      setPicked([]);
      return;
    }
    setError(
      files.length
        ? ""
        : "No Markdown notes found. Choose .md files or a folder containing them.",
    );
    setNotes(files);
    setPicked(folder || files.length > 100 ? [] : files);
  }

  function dismiss() {
    if (!busy) close();
  }

  async function save() {
    let added = 0,
      changed = 0,
      unchanged = 0;
    const failures = new Map<Note, string>();
    for (const [i, note] of picked.entries()) {
      setStep("Importing " + (i + 1) + " of " + picked.length);
      try {
        const text = obsidianText(await readNote(note.file));
        if (!text) throw new Error("No study text found.");
        const result = await api<{ added: boolean; changed: boolean }>(
          "/sources",
          "POST",
          {
            provider: "obsidian",
            deck_id: note.existing?.deck_id ?? deck,
            title: note.file.name.slice(0, -3).slice(0, 80),
            external_id: note.path,
            previous_revision: note.existing?.revision,
            text,
          },
        );
        if (result.added) added++;
        else if (result.changed) changed++;
        else unchanged++;
      } catch (err) {
        failures.set(note, (err as Error).message);
      }
    }
    setStep("");
    if (added + changed + unchanged) {
      refresh(
        "Obsidian · " +
          [added + " new", changed + " updated", unchanged + " unchanged"].join(
            ", ",
          ) +
          ".",
      );
    }
    if (failures.size) {
      const failed = [...failures.keys()];
      setPicked(failed);
      setNotes(failed);
      setQuery("");
      throw new Error(
        [...failures]
          .map(([note, message]) => note.path + " · " + message)
          .join("\n"),
      );
    }
    close();
  }

  return (
    <Modal title="Import from Obsidian" close={dismiss}>
      <p>
        Pick Markdown notes or a vault folder. Only the selected notes and their
        relative paths are saved. Select the same files again to update them.
      </p>
      <div className="actions">
        <label className="file">
          <FileText size={16} /> Choose notes
          <input
            type="file"
            multiple
            accept=".md,text/markdown"
            disabled={busy}
            onChange={(e) => choose(e.target, false)}
          />
        </label>
        <label className="file">
          <FolderOpen size={16} /> Choose folder
          <input
            type="file"
            multiple
            webkitdirectory=""
            disabled={busy}
            onChange={(e) => choose(e.target, true)}
          />
        </label>
      </div>
      {!!notes.length && (
        <>
          <div className="stack note-picker">
            {notes.length > 1 && (
              <input
                type="search"
                aria-label="Filter notes"
                placeholder="Find by name or folder"
                value={query}
                disabled={busy}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
            <div className="between">
              <label className="checkbox">
                <input
                  type="checkbox"
                  disabled={!shown.length || busy}
                  checked={all}
                  onChange={() => {
                    const others = picked.filter((n) => !shown.includes(n));
                    setPicked(all ? others : [...others, ...shown]);
                  }}
                />
                Select shown ({shown.length})
              </label>
              <small>{picked.length} selected</small>
            </div>
            {filtered.length > shown.length && (
              <small>
                Showing the first 100 matches. Filter to find other notes.
              </small>
            )}
            <div className="picker">
              {!shown.length && <p className="empty">No matching notes.</p>}
              {shown.map((note) => (
                <label className="checkbox" key={note.path}>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={picked.includes(note)}
                    onChange={(e) =>
                      setPicked(
                        e.target.checked
                          ? [...picked, note]
                          : picked.filter((n) => n !== note),
                      )
                    }
                  />
                  <span>
                    {note.path}
                    {note.existing && (
                      <small>
                        Already imported ·{" "}
                        {
                          decks.find((d) => d.id === note.existing!.deck_id)
                            ?.title
                        }
                      </small>
                    )}
                  </span>
                </label>
              ))}
            </div>
          </div>
          {updating > 0 && (
            <p className="note">
              Changed notes replace their saved text and pending suggestions.
              Approved cards and deck assignments stay intact.
            </p>
          )}
          {(!picked.length || picked.length > updating) && (
            <DeckSelect decks={decks} value={deck} change={setDeck} />
          )}
        </>
      )}
      <Warning
        message={
          picked.length > 100 ? "Choose up to 100 notes at a time." : error
        }
      />
      {!!notes.length && (
        <div className="actions right">
          <button
            className="plain"
            type="button"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button
            className="primary"
            type="button"
            disabled={busy || !picked.length || picked.length > 100}
            onClick={() => void run(save)}
          >
            {busy ? (
              <>
                <Spinner />
                {step}
              </>
            ) : (
              "Import " + count(picked.length, "note", "notes")
            )}
          </button>
        </div>
      )}
    </Modal>
  );
}
