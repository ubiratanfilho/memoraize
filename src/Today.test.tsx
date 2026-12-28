// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Today } from "./Today";
import type { Home, User } from "./data";

const user: User = {
  name: "Marina Alves",
  email: "marina@example.org",
  timezone: "America/Sao_Paulo",
  study_language: "pt-BR",
  daily_limit: 10,
  retention: 90,
  sync_days: 0,
  has_key: false,
  custom_key: false,
  enrolled: true,
};
const home: Home = {
  date: "2026-12-27",
  now: "2026-12-27T14:30:00Z",
  days: [],
  today: 6,
  review_limit: 24,
  remaining: 18,
  available: 10,
  streak: 12,
  proposals: 0,
  sources: 0,
  decks: [
    {
      id: 5,
      title: "Estatística",
      color: "sky",
      total: 38,
      learned: 18,
      fresh: 20,
      due: 12,
      late: 0,
      upcoming: null,
    },
  ],
};

let host: HTMLDivElement;
let root: Root;
const start = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  start.mockClear();
  vi.unstubAllGlobals();
});

function render(data: Home) {
  act(() =>
    root.render(
      <Today
        home={data}
        user={user}
        start={start}
        refresh={vi.fn()}
        editDeck={vi.fn()}
        addCard={vi.fn()}
      />,
    ),
  );
  return host.querySelector<HTMLElement>('[aria-label="Today’s review"]')!;
}

test("the interface stays in English while studying a Portuguese deck", () => {
  render(home);
  expect(host.querySelector("h1")!.textContent).toBe("Good morning, Marina");
  expect(host.textContent).toContain("Sunday, December 27");
  expect(host.querySelector(".bars .present")?.getAttribute("title")).toBe(
    "Dec 27, 2026",
  );
  expect(host.querySelector(".deck-info h3")!.textContent).toBe("Estatística");
});

test("the review card prioritizes due cards within the daily budget and keeps both start actions", () => {
  const card = render(home);
  expect(card.textContent).toContain("18 to review");
  expect(card.textContent).toContain("12 reviews");
  expect(card.textContent).toContain("6 new");
  expect(card.textContent).toContain("6 of 24 answered");
  card.querySelector("button")!.click();
  host
    .querySelector<HTMLButtonElement>(
      '[aria-label="Review 18 cards from Estatística"]',
    )!
    .click();
  expect(start.mock.calls).toEqual([[null], [5]]);
});

test("lowering the limit below today's work separates the count from the new cap", () => {
  const card = render({ ...home, review_limit: 5, remaining: 0 });
  expect(card.textContent).toContain("Daily limit reached");
  expect(card.textContent).toContain("5 questions");
  expect(card.textContent).toContain("6 answered today");
  expect(card.textContent).toContain("Edit limit");
  expect(card.textContent).not.toContain("Start review");
  expect(host.querySelector('button[aria-label^="Review "]')).toBeNull();
});

test("an empty library offers card creation and note import", () => {
  const card = render({
    ...home,
    decks: [{ ...home.decks[0], total: 0, learned: 0, fresh: 0, due: 0 }],
    today: 0,
    remaining: 24,
  });
  expect(card.textContent).toContain("New card");
  expect(card.querySelector("a")!.hash).toBe("#/sources");
  expect(card.textContent).not.toContain("Start review");
});
