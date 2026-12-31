// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { Sources } from "./Sources";
import type { Home, User } from "./data";

async function renderSources(
  hasKey: boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
  connectionKind: string | null = "mcp",
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const source = {
    id: 22,
    title: "Probability",
    deck_id: 1,
    provider: "notion",
    status: "pending",
    cards: 0,
    images: 9,
    pending: 0,
    generating: false,
    revision: "rev1",
    generation_id: null,
    checked_at: "2026-12-26T14:15:00Z",
  };
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/api/sources" && init.method === "GET") {
      return Response.json({
        sources: [source],
        proposals: [],
        connection: connectionKind && {
          kind: connectionKind,
          workspace: "Demo",
        },
      });
    }
    return request(path, init);
  });
  const click = async (name: string) => {
    const button = [...host.querySelectorAll("button")].find(
      (b) => b.textContent.trim() === name,
    );
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  const refresh = vi.fn();
  await act(async () =>
    root.render(
      <Sources
        home={{ decks: [{ id: 1, title: "Statistics" }] } as Home}
        user={{ has_key: hasKey, timezone: "UTC", sync_days: 0 } as User}
        refresh={refresh}
        revision={0}
        params={new URLSearchParams()}
        callback={null}
      />,
    ),
  );
  return { host, click, refresh };
}

test("AI drafting requires confirmation and sends only the selection and version", async () => {
  const requests: unknown[] = [];
  let complete!: (value: Response) => void;
  const result = new Promise<Response>((resolve) => {
    complete = resolve;
  });
  const { host, click, refresh } = await renderSources(
    true,
    async (path, init) => {
      expect(path).toBe("/api/sources/22/generate?method=ai");
      expect(init.method).toBe("POST");
      requests.push(JSON.parse(String(init.body)));
      return result;
    },
  );
  expect(host.textContent).toContain("Ready to generate");
  await click("Generate with AI");
  expect(host.textContent).toContain("GPT-6.1 Terra");
  expect(host.textContent).toContain("will be charged");
  expect(host.textContent).toContain("Include 9 Notion images");
  const imageChoice = () =>
    host.querySelector<HTMLInputElement>('dialog input[type="checkbox"]')!;
  expect(imageChoice().checked).toBe(true);
  await click("Cancel");
  expect(requests).toHaveLength(0);
  await click("Generate with AI");
  await act(async () => imageChoice().click());
  await click("Confirm generation");
  expect(requests).toEqual([
    { revision: "rev1", previous_generation: null, include_images: false },
  ]);
  expect(host.textContent).toContain("Generating suggestions…");
  expect(host.querySelector("dialog")).toBeNull();
  expect(host.textContent).not.toContain("Generate with AI");
  await act(async () => complete(Response.json({ added: 2 })));
  expect(refresh).toHaveBeenCalledWith("2 suggestions created.");
  expect(requests).toHaveLength(1);
});

test("Notion appears alongside the other four sources before authorization", async () => {
  const request = vi.fn();
  const { host, click } = await renderSources(false, request, null);
  const options = host.querySelector('[aria-label="Import sources"]')!;
  expect(
    [...options.querySelectorAll("button.panel")].map((b) => b.textContent),
  ).toEqual(["Paste text", "PDF", "Web page", "Obsidian", "Notion"]);
  expect(options.querySelector(".primary")).toBeNull();
  expect(host.textContent).not.toContain("Connect Notion");
  await click("Notion");
  expect(host.querySelector("dialog")?.getAttribute("aria-label")).toBe(
    "Connect to Notion",
  );
  expect(host.textContent).toContain("Continue to Notion");
  expect(request).not.toHaveBeenCalled();
});

test("Notion connection controls stay in the picker and canceling keeps the selection", async () => {
  const request = vi.fn(async () =>
    Response.json({
      pages: [{ id: "one", title: "Algebra", kind: "page" }],
      next_cursor: null,
    }),
  );
  const { host, click, refresh } = await renderSources(
    false,
    request,
    "internal",
  );
  expect(host.textContent).not.toContain("Connected · Demo");
  expect(host.textContent).not.toContain("Webhook");
  await click("Notion");
  const picker = host.querySelector("dialog")!;
  expect(picker.textContent).toContain("Connected · Demo");
  expect(picker.querySelector('a[href="#/settings"]')?.textContent).toContain(
    "Manual sync",
  );
  const checkbox = picker.querySelector<HTMLInputElement>(
    '[aria-label="Select Algebra"]',
  )!;
  await act(async () => checkbox.click());
  await click("Webhook");
  const webhook = host.querySelector(
    'dialog[aria-label="Change notifications"]',
  )!;
  await act(async () =>
    webhook.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click(),
  );
  const unlink = picker.querySelector<HTMLButtonElement>(
    '[aria-label="Disconnect Notion"]',
  )!;
  await act(async () => unlink.click());
  const disconnect = host.querySelector(
    'dialog[aria-label="Disconnect Notion?"]',
  )!;
  await act(async () =>
    disconnect
      .querySelector<HTMLButtonElement>('[aria-label="Close"]')!
      .click(),
  );
  expect(host.querySelector("dialog")).toBe(picker);
  expect(checkbox.checked).toBe(true);
  expect(request).toHaveBeenCalledOnce();
  await act(async () => unlink.click());
  await click("Disconnect");
  expect(request).toHaveBeenLastCalledWith(
    "/api/notion/connection",
    expect.objectContaining({ method: "DELETE" }),
  );
  expect(refresh).toHaveBeenCalledWith("Notion disconnected.");
  expect(host.querySelector("dialog")).toBeNull();
  expect(document.body.style.overflow).toBe("");
});

test("importing a Notion index saves its child without starting a paid request", async () => {
  const page = { id: "index", title: "Statistics", kind: "page" };
  const child = { id: "note", title: "Regression", kind: "page" };
  const requests: string[] = [];
  const { host, click, refresh } = await renderSources(
    true,
    async (path, init) => {
      requests.push(path);
      if (path === "/api/notion/browse?section=private") {
        return Response.json({ pages: [page], next_cursor: null });
      }
      const body = JSON.parse(String(init.body));
      expect(body.include_children).toBe(true);
      return Response.json(
        body.external_id === "index"
          ? { id: null, children: [child], added: false }
          : { id: 23, children: [], added: true },
      );
    },
  );
  await click("Notion");
  expect(host.querySelector("dialog")?.textContent).not.toContain("Webhook");
  const checkbox = host.querySelector<HTMLInputElement>(
    '[aria-label="Select Statistics"]',
  )!;
  await act(async () => checkbox.click());
  await click("Import 1 page");
  expect(requests).toEqual([
    "/api/notion/browse?section=private",
    "/api/sources",
    "/api/sources",
  ]);
  expect(refresh).toHaveBeenCalledWith(
    "1 page saved. Choose a page to generate suggestions.",
  );
});

test("manual pairs still work without an API key", async () => {
  const request = vi.fn(async () => Response.json({ added: 1 }));
  const { host, click, refresh } = await renderSources(false, request);
  expect(host.textContent).toContain("Set up OpenAI API key");
  expect(host.textContent).not.toContain("Generate with AI");
  await click("Read :: pairs");
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/api/sources/22/generate?method=manual",
    expect.objectContaining({ method: "POST", body: undefined }),
  );
  expect(refresh).toHaveBeenCalledWith("1 suggestion created.");
});

async function enter(
  field: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  await act(async () => {
    const prototype = Object.getPrototypeOf(field);
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      field,
      value,
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function chooseFiles(input: HTMLInputElement, files: File[]) {
  await act(async () => {
    Object.defineProperty(input, "files", { value: files, configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

test("pasting needs no title, connection or AI request and never silently truncates", async () => {
  const posts: unknown[] = [];
  const { host, click } = await renderSources(false, async (path, init) => {
    posts.push([path, JSON.parse(String(init.body))]);
    return Response.json({ id: 25 });
  });
  await click("Paste text");
  const input = host.querySelector("textarea")!;
  expect(document.activeElement).toBe(input);
  await enter(input, "x".repeat(60001));
  await click("Import");
  expect(host.querySelector("[role=alert]")?.textContent).toContain("60,000");
  expect(posts).toHaveLength(0);
  await enter(input, "Variância\nA medida de dispersão.");
  await click("Import");
  expect(posts).toEqual([
    [
      "/api/sources",
      {
        provider: "text",
        deck_id: 1,
        title: "Variância",
        text: "Variância\nA medida de dispersão.",
      },
    ],
  ]);
});

test("web preview is editable and only the confirmed text and final link are saved", async () => {
  const posts: unknown[] = [];
  const article = {
    title: "Example",
    text: "Keep this\nSkip this",
    url: "https://example.org/article",
  };
  const { host, click } = await renderSources(true, async (path, init) => {
    posts.push([path, JSON.parse(String(init.body))]);
    return Response.json(
      path.endsWith("/preview") ? article : { id: 23, added: true },
    );
  });
  await click("Web page");
  const input = host.querySelector<HTMLInputElement>('input[type="url"]')!;
  expect(document.activeElement).toBe(input);
  await enter(input, "https://example.org/start");
  await click("Preview text");
  expect(posts).toEqual([
    ["/api/sources/web/preview", { url: "https://example.org/start" }],
  ]);
  expect(host.querySelector("textarea")!.value).toBe(article.text);
  await enter(host.querySelector("textarea")!, "Keep this");
  await click("Import page");
  expect(posts[1]).toEqual([
    "/api/sources",
    {
      deck_id: 1,
      provider: "web",
      title: article.title,
      external_id: article.url,
      text: "Keep this",
    },
  ]);
  expect(posts).toHaveLength(2);
});

test("a vault chooser reads only selected Markdown notes and keeps relative paths", async () => {
  const posts: unknown[] = [];
  const { host, click } = await renderSources(true, async (path, init) => {
    posts.push([path, JSON.parse(String(init.body))]);
    return Response.json({ id: 23, added: true });
  });
  await click("Obsidian");
  const files = [
    "Notes/A/Test.md",
    "Notes/B/Test.md",
    "Notes/.trash/Private.md",
    "Notes/image.png",
  ].map((path) => {
    const file = new File(
      ["---\nprivate: 1\n---\n# [[Guide|Example]]"],
      path.split("/").at(-1)!,
    );
    Object.defineProperty(file, "webkitRelativePath", { value: path });
    vi.spyOn(file, "text");
    return file;
  });
  await chooseFiles(
    host.querySelector<HTMLInputElement>("input[webkitdirectory]")!,
    files,
  );
  expect(host.textContent).not.toContain("Private.md");
  expect(host.textContent).not.toContain("image.png");
  expect(host.textContent).toContain("0 selected");
  await enter(
    host.querySelector<HTMLInputElement>('input[type="search"]')!,
    "B/",
  );
  const checkbox = host.querySelector<HTMLInputElement>(".picker input")!;
  await act(async () => checkbox.click());
  expect(posts).toHaveLength(0);
  await click("Import 1 note");
  for (const file of [files[0], files[2], files[3]])
    expect(file.text).not.toHaveBeenCalled();
  expect(posts).toEqual([
    [
      "/api/sources",
      {
        deck_id: 1,
        provider: "obsidian",
        title: "Test",
        external_id: "Notes/B/Test.md",
        text: "# Example",
      },
    ],
  ]);
});

test("a partial Obsidian import only retries the failed notes", async () => {
  const requests: string[] = [];
  const { host, click, refresh } = await renderSources(
    false,
    async (_, init) => {
      const { external_id } = JSON.parse(String(init.body));
      requests.push(external_id);
      if (requests.length === 2)
        return Response.json({ detail: "unavailable" }, { status: 503 });
      return Response.json({ added: true });
    },
  );
  await click("Obsidian");
  await chooseFiles(
    host.querySelector<HTMLInputElement>("input[accept*=markdown]")!,
    [new File(["First"], "A.md"), new File(["Second"], "B.md")],
  );
  await click("Import 2 notes");
  expect(refresh).toHaveBeenCalledOnce();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("B.md");
  expect(host.querySelector("dialog")?.textContent).not.toContain("A.md");
  await click("Import 1 note");
  expect(requests).toEqual(["A.md", "B.md", "B.md"]);
  expect(host.querySelector("dialog")).toBeNull();
});

test("selecting a PDF previews only the requested pages and sends edited text, never file bytes", async () => {
  const destroy = vi.fn();
  const getPage = vi.fn(async (n: number) => ({
    getTextContent: async () => ({
      items:
        n === 2
          ? []
          : [{ str: "Page item", height: 12, transform: [1, 0, 0, 1, 0, 300] }],
    }),
    cleanup: vi.fn(),
  }));
  vi.doMock("pdfjs-dist", () => ({
    GlobalWorkerOptions: {},
    getDocument: () => ({
      promise: Promise.resolve({ numPages: 4, getPage }),
      destroy,
    }),
  }));
  onTestFinished(() => vi.doUnmock("pdfjs-dist"));
  const posts: unknown[] = [];
  const { host, click } = await renderSources(true, async (path, init) => {
    posts.push([path, JSON.parse(String(init.body))]);
    return Response.json({ id: 24, added: true });
  });
  await click("PDF");
  await chooseFiles(
    host.querySelector<HTMLInputElement>('input[type="file"]')!,
    [new File(["bytes"], "Lesson.pdf")],
  );
  await act(async () => await vi.dynamicImportSettled());
  const pages = host.querySelector<HTMLInputElement>(
    "dialog input[placeholder]",
  )!;
  await enter(pages, "2-3");
  await click("Preview text");
  expect(getPage.mock.calls).toEqual([[2], [3]]);
  expect(posts).toHaveLength(0);
  expect(host.textContent).toContain("Skipping blank pages · 2");
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click(),
  );
  await enter(host.querySelector("textarea")!, "Corrected");
  await click("Import PDF");
  expect(posts).toEqual([
    [
      "/api/sources",
      {
        deck_id: 1,
        provider: "pdf",
        title: "Lesson · 2-3",
        pages: [{ number: 3, text: "Corrected" }],
      },
    ],
  ]);
  expect(destroy).toHaveBeenCalledOnce();
});
