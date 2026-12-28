// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { Sources } from "./Sources";
import type { Home, User } from "./data";

async function renderSources(
  hasKey: boolean,
  request: (path: string, init: RequestInit) => Promise<Response>,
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
        connection: { kind: "mcp", workspace: "Demo" },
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
  await click("Choose pages");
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
