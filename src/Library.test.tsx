// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { Library } from "./Library";
import type { Home, User } from "./data";

const card = {
  id: 21,
  deck_id: 3,
  status: "active",
  question: "Qual é o espaço amostral?",
  last_rating: 2,
  last_reviewed_at: "2026-12-28T10:30:00Z",
  due_at: "2026-12-29T10:30:00Z",
  total: 45,
};

async function renderLibrary(request: (url: URL) => unknown) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const host = document.createElement("div");
  const root = createRoot(host);
  const edit = vi.fn();
  const paths: URL[] = [];
  vi.stubGlobal("fetch", async (path: string) => {
    const url = new URL(path, "http://localhost");
    paths.push(url);
    if (url.pathname === "/api/cards/summary")
      return Response.json({ remembered: 3, forgotten: 2, unseen: 40 });
    return Response.json(request(url));
  });
  onTestFinished(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });
  const home = {
    decks: [
      {
        id: 3,
        title: "Probabilidade",
        color: "lilac",
        total: 45,
        due: 0,
        fresh: 40,
      },
    ],
    now: "2026-12-28T12:00:00Z",
    remaining: 5,
    available: 5,
  } as Home;
  await act(async () =>
    root.render(
      <Library
        initial={0}
        home={home}
        user={{ timezone: "America/Sao_Paulo" } as User}
        edit={edit}
        start={vi.fn()}
        revision={0}
        refreshHome={vi.fn()}
      />,
    ),
  );
  const click = async (selector: string) => {
    const button = host.querySelector<HTMLButtonElement>(selector)!;
    await act(async () => button.click());
  };
  return { host, paths, click, edit };
}

test("recall filters restart at the first page and keep the full deck counts", async () => {
  const { host, paths, click } = await renderLibrary(({ searchParams }) =>
    searchParams.get("recall") === "forgotten" ? [] : [card],
  );
  const summary = host.querySelector(".recall-summary")!;
  expect(summary.textContent).toContain("5 de 45 cartões vistos");
  expect(paths.every((url) => url.searchParams.get("deck_id") === "3")).toBe(
    true,
  );
  await click('[aria-label="Próxima página"]');
  expect(paths.at(-1)!.searchParams.get("offset")).toBe("40");
  await click(".recall-filters .peach");
  expect(paths.at(-1)!.searchParams.get("offset")).toBe("0");
  expect(paths.at(-1)!.searchParams.get("recall")).toBe("forgotten");
  expect(summary.querySelector('[aria-pressed="true"]')!.textContent).toContain(
    "Não lembrei",
  );
  expect(host.textContent).toContain("Nenhum cartão corresponde ao filtro.");
  expect(summary.textContent).toContain("5 de 45 cartões vistos");
  await click(".card-selection .link");
  expect(paths.at(-1)!.searchParams.get("recall")).toBe("");
  await click(".recall-filters .gray");
  expect(paths.at(-1)!.searchParams.get("recall")).toBe("unseen");
  await click(".recall-filters .gray");
  expect(summary.querySelector('[aria-pressed="true"]')).toBeNull();
  expect(
    paths.filter((url) => url.pathname === "/api/cards/summary"),
  ).toHaveLength(1);
});

test("card history loads on demand in the learner's timezone and keeps editing accessible", async () => {
  const { host, paths, click, edit } = await renderLibrary(({ pathname }) =>
    pathname === "/api/cards/21/reviews"
      ? [
          { id: 2, rating: 2, reviewed_at: card.last_reviewed_at, total: 2 },
          { id: 1, rating: 1, reviewed_at: "2026-12-28T10:28:00Z", total: 2 },
        ]
      : [card],
  );
  expect(host.querySelector(".last-review")!.textContent).toContain("Difícil");
  expect(host.querySelector(".last-review time")!.textContent).toContain(
    "07:30",
  );
  expect(paths.some((url) => url.pathname.endsWith("/reviews"))).toBe(false);
  await click(".recall-filters .mint");
  await click(".card-row");
  const dialog = host.querySelector("dialog")!;
  expect(dialog.textContent).toContain("2 avaliações");
  expect(dialog.querySelector("li:last-child")!.textContent).toContain("07:28");
  expect(dialog.querySelector("li:last-child")!.textContent).toContain(
    "De novo",
  );
  expect(dialog.textContent).toContain("Revisão marcada para");
  await click('dialog [aria-label="Fechar"]');
  expect(host.querySelector("dialog")).toBeNull();
  expect(host.querySelector('.mint[aria-pressed="true"]')).not.toBeNull();
  await click(".card-row");
  await click("dialog .secondary");
  expect(edit).toHaveBeenCalledWith({ type: "card", deck: 3, card });
});
