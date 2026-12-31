import type { PDFDocumentProxy } from "pdfjs-dist";
import { ApiError } from "../data";

export function selectedPages(range: string, total: number) {
  const numbers = new Set<number>();
  for (const part of range.split(",")) {
    const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part.trim());
    const first = Number(match?.[1]);
    const last = Number(match?.[2] ?? first);
    if (!match || first < 1 || last < first || last > total) {
      throw new Error("Enter page numbers within the document, like 1–3, 5.");
    }
    for (let n = first; n <= last; n++) {
      numbers.add(n);
      if (numbers.size > 100)
        throw new Error("Choose up to 100 pages at a time.");
    }
  }
  return [...numbers].sort((a, b) => a - b);
}

export type PdfPage = { number: number; text: string };

export async function readPages(pdf: PDFDocumentProxy, numbers: number[]) {
  const pages: PdfPage[] = [];
  let length = 0;
  for (const number of numbers) {
    const page = await pdf.getPage(number);
    try {
      const { items } = await page.getTextContent();
      // PDF.js may use a separate, empty run for a line break. Measure
      // the first glyph of the line, not the break at the next baseline.
      const lines: { text: string; size: number; y: number }[] = [];
      let line: (typeof lines)[number] | undefined;
      for (const item of items) {
        if (!("str" in item)) continue;
        if (!line && item.str.trim()) {
          line = { text: "", size: item.height, y: item.transform[5] };
          lines.push(line);
        }
        if (line) line.text += item.str;
        if (item.hasEOL) line = undefined;
      }
      const paragraphs: string[] = [];
      for (const [i, current] of lines.entries()) {
        const next = current.text.trim();
        const previous = lines[i - 1];
        const last = paragraphs.at(-1);
        if (
          !last ||
          previous.size !== current.size ||
          previous.y <= current.y ||
          previous.y - current.y > current.size * 1.6 ||
          last.length + next.length > 1200 ||
          /[.!?:]$/.test(last) ||
          last.includes("::") ||
          next.includes("::")
        ) {
          paragraphs.push(next);
        } else {
          paragraphs[paragraphs.length - 1] += " " + next;
        }
      }
      const text = paragraphs.join("\n");
      length += text.length;
      if (length > 60000)
        throw new Error(
          "Choose fewer pages. Each import can contain up to 60,000 characters.",
        );
      pages.push({ number, text });
    } finally {
      page.cleanup();
    }
  }
  if (!pages.some((p) => p.text))
    throw new Error(
      "No selectable text on these pages. Choose other pages or paste a transcript of the scan.",
    );
  return pages;
}

export async function readNote(file: File) {
  if (file.size > 240000) throw new ApiError("source_large");
  const text = await file.text();
  if (text.length > 60000) throw new ApiError("source_large");
  if (text.includes("\0")) throw new Error("Choose a UTF-8 text file.");
  return text;
}

export function obsidianText(markdown: string) {
  // Never resolve embeds or follow links to other notes.
  return markdown
    .replace(/\r\n?/g, "\n")
    .replace(/^\uFEFF?---[ \t]*\n(?:[^\n]*\n)*?---[ \t]*(?:\n|$)/, "")
    .replace(/%%[\s\S]*?(?:%%|$)/g, "")
    .replace(/!\[\[[^\]\n]*\]\]|!\[[^\]\n]*\]\([^)\n]*\)/g, "")
    .replace(
      /\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]+))?\]\]/g,
      (_, target, label) => label || target,
    )
    .trim();
}
