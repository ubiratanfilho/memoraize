import type { PDFDocumentProxy } from "pdfjs-dist";
import { expect, test, vi } from "vitest";
import { obsidianText, readPages, selectedPages } from "./reading";

test("page selection accepts ranges, sorts and deduplicates without clamping", () => {
  expect(selectedPages("7, 3–5, 5-6, 2", 7)).toEqual([2, 3, 4, 5, 6, 7]);
  for (const invalid of ["0", "3-2", "1,", "1–8", "1.5", "x", "2-"]) {
    expect(() => selectedPages(invalid, 7)).toThrow("page numbers");
  }
  expect(() => selectedPages("1-101", 1500)).toThrow("100 pages");
});

test("PDF headings, soft line breaks, columns and question pairs stay readable", async () => {
  const cleanup = vi.fn();
  const items = [
    ["Model selection", 18, 750, false],
    ["", 0, 720, true],
    ["Validation uses", 12, 720, false],
    [" a sample", 12, 720, true],
    ["outside training.", 12, 704, true],
    ["Column one", 12, 650, true],
    ["Column two", 12, 720, true],
    ["Term :: First", 12, 705, true],
    ["Term 2 :: Second", 12, 690, false],
  ].map(([str, height, y, hasEOL]) => ({
    str,
    height,
    transform: [1, 0, 0, 1, 0, y],
    hasEOL,
  }));
  const pdf = {
    getPage: async (n: number) => ({
      getTextContent: async () => ({ items: n === 3 ? items : [] }),
      cleanup,
    }),
  } as unknown as PDFDocumentProxy;
  expect(await readPages(pdf, [2, 3])).toEqual([
    { number: 2, text: "" },
    {
      number: 3,
      text: "Model selection\nValidation uses a sample outside training.\nColumn one\nColumn two\nTerm :: First\nTerm 2 :: Second",
    },
  ]);
  await expect(readPages(pdf, [2])).rejects.toThrow("No selectable text");
  expect(cleanup).toHaveBeenCalledTimes(3);
});

test("Obsidian strips metadata and embeds while preserving math, aliases and Q&A", () => {
  const markdown =
    "\uFEFF---\r\nprivate: true\r\n---\r\n# Quiz\r\n" +
    "%% note to self %%What is [[Pi|π]]? :: $\\pi$ and [[Circles]]\r\n" +
    "![[do not load.png]]\r\n![photo](https://example.org/photo)";
  expect(obsidianText(markdown)).toBe(
    "# Quiz\nWhat is π? :: $\\pi$ and Circles",
  );
  expect(obsidianText("---\n---\nIntro\n---\nBody")).toBe("Intro\n---\nBody");
});
