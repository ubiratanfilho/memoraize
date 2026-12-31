import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Upload } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api, ApiError, count, useAction } from "../data";
import { readPages, selectedPages, type PdfPage } from "./reading";
import type { ImportProps } from "./source";
import {
  DeckSelect,
  FormButtons,
  Loading,
  Modal,
  Warning,
} from "../components/ui";

export function PdfSource({ decks, refresh, close }: ImportProps) {
  const [file, setFile] = useState<File>();
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [failure, setFailure] = useState("");
  const [range, setRange] = useState("");
  const [pages, setPages] = useState<PdfPage[]>([]);
  const [index, setIndex] = useState(0);
  const [title, setTitle] = useState("");
  const [deck, setDeck] = useState(decks[0].id);
  const action = useAction();
  const page = pages[index];
  const readable = pages.filter((p) => p.text.trim());
  const empty = pages.filter((p) => !p.text.trim()).map((p) => p.number);

  useEffect(() => {
    if (!file) return;
    let task: PDFDocumentLoadingTask | undefined;
    let cancelled = false;
    async function load(selected: File) {
      if (selected.size > 50 * 1024 * 1024) {
        setFailure("Choose a PDF smaller than 50 MB.");
        return;
      }
      try {
        const [reader, data] = await Promise.all([
          import("pdfjs-dist"),
          selected.arrayBuffer(),
        ]);
        if (cancelled) return;
        reader.GlobalWorkerOptions.workerSrc = worker;
        task = reader.getDocument({
          data,
          useWorkerFetch: false,
          useWasm: false,
        });
        const doc = await task.promise;
        if (cancelled) return;
        setPdf(doc);
        setRange(
          doc.numPages === 1
            ? "1"
            : doc.numPages <= 100
              ? "1–" + doc.numPages
              : "",
        );
      } catch (error) {
        if (!cancelled)
          setFailure(
            (error as Error).name === "PasswordException"
              ? "This PDF needs a password. Choose an unlocked copy."
              : "Couldn’t open this PDF. Check the file and try again.",
          );
      }
    }
    void load(file);
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [file]);

  function dismiss() {
    if (!action.busy || !page) close();
  }

  return (
    <Modal title="Import PDF" close={dismiss}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!pdf) return;
          void action.run(async () => {
            if (!page) {
              const numbers = selectedPages(range, pdf.numPages);
              const result = await readPages(pdf, numbers);
              setIndex(0);
              setPages(result);
              const suffix =
                numbers.length === pdf.numPages ? "" : " · " + range.trim();
              setTitle(
                (file!.name.replace(/\.pdf$/i, "") + suffix).slice(0, 80),
              );
              return;
            }
            if (!readable.length)
              throw new Error("Keep text on at least one page.");
            if (readable.reduce((n, p) => n + p.text.length, 0) > 60000)
              throw new ApiError("source_large");
            const result = await api<{ added: boolean }>("/sources", "POST", {
              provider: "pdf",
              deck_id: deck,
              title,
              pages: readable,
            });
            refresh(
              result.added
                ? "PDF text saved. Generate suggestions when you’re ready."
                : "These pages are already in your sources.",
            );
            close();
          });
        }}
      >
        {!page && (
          <>
            <p>
              Choose a PDF with selectable text. The file stays on this device.
              Only the text you import is saved.
            </p>
            <label className="file">
              <Upload size={16} />
              {file ? "Choose another PDF" : "Choose PDF"}
              <input
                type="file"
                accept="application/pdf,.pdf"
                disabled={action.busy}
                onChange={(e) => {
                  const selected = e.target.files?.[0];
                  if (!selected) return;
                  e.target.value = "";
                  setPdf(undefined);
                  setFailure("");
                  action.setError("");
                  setFile(selected);
                }}
              />
            </label>
            {file && !pdf && !failure && <Loading text="Opening PDF…" />}
            {pdf && (
              <>
                <strong>
                  {file!.name} · {count(pdf.numPages, "page", "pages")}
                </strong>
                <label>
                  Pages
                  <input
                    required
                    value={range}
                    disabled={action.busy}
                    placeholder="e.g. 1–3, 5"
                    onChange={(e) => setRange(e.target.value)}
                  />
                  <small>
                    Use commas and ranges, up to 100 pages at a time.
                  </small>
                </label>
              </>
            )}
          </>
        )}
        {page && (
          <>
            <div className="between">
              <strong>
                {count(readable.length, "page", "pages")} selected
              </strong>
              <button
                className="link"
                type="button"
                disabled={action.busy}
                onClick={() => {
                  setPages([]);
                  action.setError("");
                }}
              >
                Change pages
              </button>
            </div>
            <div>
              <div className="between page-preview">
                <button
                  type="button"
                  className="plain icon"
                  aria-label="Previous page"
                  disabled={index === 0}
                  onClick={() => setIndex(index - 1)}
                >
                  <ArrowLeft />
                </button>
                <strong aria-live="polite">Page {page.number}</strong>
                <button
                  type="button"
                  className="plain icon"
                  aria-label="Next page"
                  disabled={index === pages.length - 1}
                  onClick={() => setIndex(index + 1)}
                >
                  <ArrowRight />
                </button>
              </div>
              <textarea
                key={page.number}
                rows={7}
                aria-label={"Text on page " + page.number}
                value={page.text}
                placeholder="No text found. Add text or leave this page blank to skip it."
                onChange={(e) => {
                  const text = e.target.value;
                  setPages(pages.map((p) => (p === page ? { ...p, text } : p)));
                }}
              />
              <small>
                Check equations, columns and line breaks before saving. Images
                are skipped.
              </small>
              {!!empty.length && (
                <small role="status">
                  Skipping blank pages · {empty.join(", ")}
                </small>
              )}
            </div>
            <label>
              Source title
              <input
                value={title}
                required
                maxLength={80}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <DeckSelect decks={decks} value={deck} change={setDeck} />
          </>
        )}
        <Warning message={failure || action.error} />
        {pdf && (
          <FormButtons
            close={dismiss}
            busy={action.busy}
            label={
              page
                ? "Import PDF"
                : action.busy
                  ? "Reading pages…"
                  : "Preview text"
            }
          />
        )}
      </form>
    </Modal>
  );
}
