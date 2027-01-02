// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { Study } from "./Study";
import type { SessionPlan, User } from "../data";

const profile: User = {
  email: "learner@example.org",
  name: "Example",
  timezone: "America/Sao_Paulo",
  study_language: "pt-BR",
  daily_limit: 20,
  retention: 90,
  sync_days: 0,
  has_key: true,
  custom_key: false,
  enrolled: true,
};

HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};

async function enterText(input: HTMLTextAreaElement, text: string) {
  await act(async () => {
    const value = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    );
    value!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function renderStudy(user: User, plan: SessionPlan) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () =>
    root.render(<Study user={user} plan={plan} exit={vi.fn()} />),
  );
  const click = async (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  return { host, click };
}

const first = {
  id: 1,
  attempt: "first",
  title: "Examples",
  color: "mint",
  question: "First question?",
};
const second = {
  ...first,
  id: 2,
  attempt: "second",
  question: "Next question?",
};
const manualAnswer = {
  answer: "Yes",
  criteria: [],
  intervals: { 1: 60, 2: 330, 3: 600, 4: 691200 },
};
const oneCardLeft = {
  today: 0,
  review_limit: 5,
  remaining: 5,
  available: 1,
  decks: [{ id: 3, fresh: 1, due: 0 }],
};

test("the answer field is ready to type on each card in a keyboard review", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(first))
    .mockResolvedValueOnce(
      Response.json({
        answer: "42",
        criteria: [],
        verdict: { verdict: "correct", feedback: "Correct." },
        intervals: { 1: 60, 2: 330, 3: 600, 4: 691200 },
      }),
    )
    .mockResolvedValueOnce(Response.json({ review_id: 1 }))
    .mockResolvedValueOnce(Response.json(second));
  vi.stubGlobal("fetch", fetch);
  const press = (key: string, metaKey = false) =>
    act(async () =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key, metaKey, bubbles: true }),
      ),
    );

  const { host } = await renderStudy(profile, { size: 2, deck: null });
  const input = host.querySelector("textarea")!;
  expect(document.activeElement).toBe(input);
  await enterText(input, "42");
  await press("Enter", true);
  expect(fetch.mock.calls[1][0]).toBe("/api/review/first/check");
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    answer: "42",
    evaluate: true,
  });
  await press("3");
  expect(fetch.mock.calls[2][0]).toBe("/api/review/rate");
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
    attempt: "first",
    rating: 3,
  });
  expect(host.textContent).toContain("Next question?");
  const nextInput = host.querySelector("textarea")!;
  expect(document.activeElement).toBe(nextInput);
  expect(nextInput.value).toBe("");
});

test("infinite mode requires a click and undo restores the mode of each rating", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  const host = document.createElement("div");
  const root = createRoot(host);
  const date = "2026-12-27";
  const requests: [string, unknown][] = [];
  const daily = {
    id: 5,
    attempt: "daily",
    title: "Examples",
    color: "mint",
    question: "Last daily question?",
  };
  const extra = {
    ...daily,
    id: 6,
    attempt: "extra",
    question: "Another question?",
  };
  const responses = [
    Response.json(daily),
    Response.json(manualAnswer),
    Response.json({ review_id: 5 }),
    Response.json({ detail: "review_limit" }, { status: 409 }),
    Response.json({
      date,
      today: 5,
      remaining: 0,
      available: 1,
      decks: [{ id: 3, fresh: 2, due: 0 }],
    }),
    Response.json(extra),
    Response.json(manualAnswer),
    Response.json({ review_id: 6 }),
    Response.json(null),
    Response.json({ card_id: 6 }),
    Response.json(extra),
    Response.json({ card_id: 5 }),
    Response.json(daily),
  ];
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    requests.push([path, options.body && JSON.parse(String(options.body))]);
    return responses.shift();
  });
  const click = async (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  const normalQueue = { deck_id: 3, skip: [] };
  const infiniteQueue = { ...normalQueue, infinite_on: date };
  try {
    await act(async () =>
      root.render(
        <Study user={profile} plan={{ size: 1, deck: 3 }} exit={vi.fn()} />,
      ),
    );
    await click(".answer-actions button");
    expect(host.textContent).not.toContain("Ask AI");
    await click(".rate-3");
    expect(host.textContent).toContain("Daily limit reached");
    expect(host.textContent).toContain("5 answered today");
    expect(requests.slice(-2)).toEqual([
      ["/api/review/next", normalQueue],
      ["/api/home", undefined],
    ]);
    expect(host.textContent).toContain("Infinite mode");
    await click(".done .secondary");
    expect(host.textContent).toContain("Another question?");
    expect(host.querySelector("progress")).toBeNull();
    expect(host.querySelector(".session-progress")!.textContent).toContain(
      "Infinite mode",
    );
    await click(".answer-actions button");
    await click(".rate-3");
    expect(requests.slice(-4)).toEqual([
      ["/api/review/next", infiniteQueue],
      ["/api/review/extra/check", { answer: "", evaluate: false }],
      ["/api/review/rate", { attempt: "extra", rating: 3, infinite_on: date }],
      ["/api/review/next", infiniteQueue],
    ]);
    expect(host.textContent).toContain("All caught up!");
    expect(host.textContent).not.toContain("Infinite mode");
    await click('[aria-label="Undo last review"]');
    expect(requests.at(-1)).toEqual(["/api/review/next", infiniteQueue]);
    expect(host.textContent).toContain("Infinite mode");
    await click('[aria-label="Undo last review"]');
    expect(requests.at(-1)).toEqual(["/api/review/next", normalQueue]);
    expect(host.textContent).toContain("Last daily question?");
    expect(host.querySelector("progress")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test("dictation fills an editable draft and only an explicit rating saves a review", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const stop = vi.fn();
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  class Recorder {
    static isTypeSupported = (type: string) => type === "audio/webm";
    stream: MediaStream;
    mimeType = "audio/webm";
    state = "inactive";
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    constructor(stream: MediaStream) {
      this.stream = stream;
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["answer"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  const uploads: Blob[] = [];
  const checks: unknown[] = [];
  const ratings: unknown[] = [];
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    if (path === "/api/review/next") {
      return Response.json(
        ratings.length
          ? null
          : {
              id: 1,
              title: "Examples",
              question: "First question",
              color: "mint",
              fresh: true,
              attempt: "attempt-1",
            },
      );
    }
    if (path === "/api/transcribe") {
      uploads.push(options.body as Blob);
      return Response.json({ text: "Foi difícil" });
    }
    const body = JSON.parse(String(options.body));
    if (path === "/api/review/attempt-1/check") {
      checks.push(body);
      return Response.json({
        answer: "A reference",
        visual: {
          side: "answer",
          chart: { kind: "normal", tail: "both" },
          language: "pt-BR",
        },
        criteria: [],
        verdict: { verdict: "correct", feedback: "Correct." },
        intervals: { "1": 60, "2": 330, "3": 600, "4": 691200 },
      });
    }
    if (path === "/api/review/rate") {
      ratings.push(body);
      return Response.json({ review_id: 1 });
    }
    throw new Error("Unexpected request to " + path);
  });
  const click = (name: string) => {
    const button = Array.from(host.querySelectorAll("button")).find((b) =>
      (b.getAttribute("aria-label") || b.textContent).includes(name),
    );
    expect(button, host.textContent).toBeTruthy();
    button!.click();
  };
  try {
    await act(async () =>
      root.render(
        <Study user={profile} plan={{ size: 1, deck: null }} exit={vi.fn()} />,
      ),
    );
    expect(host.textContent).toContain("First question");
    expect(host.querySelector(".card-chart")).toBeNull();
    expect(host.textContent).not.toContain("By voice");
    expect(getUserMedia).not.toHaveBeenCalled();
    await act(async () => click("Dictate answer"));
    await act(async () => click("Pause"));
    expect(stop).toHaveBeenCalled();
    expect(uploads).toHaveLength(0);
    await act(async () => click("Resume"));
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await act(async () => click("Dictate answer"));
    await act(async () => click("Transcribe"));
    expect(uploads).toHaveLength(1);
    expect(uploads[0].type).toBe("audio/webm");
    const input = host.querySelector("textarea")!;
    expect(input.value).toBe("Foi difícil");
    expect(checks).toHaveLength(0);
    await enterText(input, "Resposta editada");
    await act(async () => click("Grade with AI"));
    expect(checks).toEqual([{ answer: "Resposta editada", evaluate: true }]);
    expect(host.textContent).toContain("Correct");
    expect(host.textContent).not.toContain("Ask AI");
    expect(host.querySelector(".answer .card-chart")?.textContent).toContain(
      "Normal padrão",
    );
    expect(ratings).toHaveLength(0);
    await act(async () => {
      click("Good");
      click("Easy");
    });
    expect(ratings).toEqual([{ attempt: "attempt-1", rating: 3 }]);
    expect(host.textContent).toContain("1 review recorded");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

function chatResponse(...events: object[]) {
  return new Response(
    events.map((event) => JSON.stringify(event) + "\n").join(""),
    {
      headers: { "Content-Type": "application/x-ndjson" },
    },
  );
}

async function renderMissedCard(verdict: "incorrect" | "partial") {
  HTMLTextAreaElement.prototype.scrollIntoView = vi.fn();
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLTextAreaElement.prototype, "scrollIntoView");
  });
  const requests: [string, unknown][] = [];
  const chat = vi.fn<(signal: AbortSignal) => Promise<Response>>();
  const remove = vi.fn<() => Promise<Response>>();
  function delayReply(request: typeof chat | typeof remove) {
    let finish!: (response: Response) => void;
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    return finish;
  }
  let attempt = 0;
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    requests.push([path, options.body && JSON.parse(String(options.body))]);
    if (options.method === "DELETE") return remove();
    if (path === "/api/home") return Response.json(oneCardLeft);
    if (path === "/api/review/next") {
      return Response.json({
        id: ++attempt,
        title: "Examples",
        question: "Question " + attempt,
        color: "mint",
        attempt: "attempt-" + attempt,
      });
    }
    if (path.endsWith("/check")) {
      return Response.json({
        answer: "80%",
        criteria: ["Use actual positives."],
        verdict: { verdict, feedback: "Check the denominator." },
        chat_token: "grade-" + attempt,
        intervals: { 1: 60, 2: 330, 3: 600, 4: 691200 },
      });
    }
    if (path.endsWith("/chat")) return chat(options.signal!);
    if (path === "/api/review/rate") return Response.json({ review_id: 1 });
    throw new Error("Unexpected request to " + path);
  });
  const { host, click } = await renderStudy(profile, { size: 2, deck: null });
  const type = (text: string) =>
    enterText(host.querySelector("textarea")!, text);
  await type("40%");
  await click(".answer-actions .primary");
  expect(host.textContent).toContain("Ask AI");
  await click(".verdict [aria-expanded]");
  expect(requests).toHaveLength(2);
  return { host, requests, chat, click, type, delayReply, remove };
}

test("canceling deletion preserves the revealed answer and chat without rating or pausing", async () => {
  const { host, click, requests, type } = await renderMissedCard("partial");
  await type("Why?");
  await click(".answer .red");
  const dialog = host.querySelector("dialog")!;
  expect(dialog.textContent).toContain("Question 1");
  expect(dialog.textContent).toContain("all decks");
  expect(dialog.textContent).toContain("review history");
  for (const key of ["3", "Escape"]) {
    await act(async () =>
      dialog.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      ),
    );
  }
  await click('dialog form [type="button"]');
  expect(host.querySelector("dialog")).toBeNull();
  expect(host.querySelector(".your-answer")!.textContent).toContain("40%");
  expect(host.querySelector("textarea")!.value).toBe("Why?");
  expect(requests).toHaveLength(2);
});

test("confirmed deletion advances once without rating or skipping the card", async () => {
  const { host, click, requests, remove, delayReply } =
    await renderMissedCard("incorrect");
  const finish = delayReply(remove);
  await click(".answer .red");
  const confirm = host.querySelector<HTMLButtonElement>("dialog .danger")!;
  await act(async () => {
    confirm.click();
    confirm.click();
  });
  expect(confirm.disabled).toBe(true);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(requests.at(-1)?.[0]).toBe("/api/review/attempt-1/card");
  await act(async () => finish(Response.json(oneCardLeft)));
  expect(requests.slice(2)).toEqual([
    ["/api/review/attempt-1/card", undefined],
    ["/api/review/next", { deck_id: null, skip: [] }],
  ]);
  expect(host.textContent).toContain("Question 2");
  expect(host.textContent).toContain("1 of 1");
  expect(host.textContent).not.toContain("Delete card");
  expect(host.querySelector(".review-chat")).toBeNull();
  expect(document.activeElement).toBe(host.querySelector("#answer"));
});

test("a stale deletion keeps the card until the learner reloads the queue", async () => {
  const { host, click, remove, requests } = await renderMissedCard("partial");
  remove.mockResolvedValueOnce(
    Response.json({ detail: "stale_card" }, { status: 409 }),
  );
  await click(".answer .red");
  await click("dialog .danger");
  expect(host.querySelector('dialog [role="alert"]')!.textContent).toContain(
    "This card changed elsewhere.",
  );
  expect(host.querySelector("dialog .danger")).toBeNull();
  expect(requests).toHaveLength(3);
  await click("dialog .secondary");
  expect(host.querySelector("dialog")).toBeNull();
  expect(host.textContent).toContain("Question 2");
  expect(host.textContent).toContain("1 of 1");
});

test.each([4, 5, 6])(
  "deleting a repeat leaves %i daily ratings and only the surviving card to undo",
  async (today) => {
    const date = "2027-01-02";
    const replies = [
      first,
      manualAnswer,
      { review_id: 7 },
      second,
      manualAnswer,
      { review_id: 8 },
      { ...first, attempt: "repeat" },
      manualAnswer,
      {
        date,
        today,
        review_limit: 5,
        remaining: Math.max(0, 5 - today),
        available: 10,
        decks: [{ id: 3, due: 0, fresh: 0 }],
      },
      null,
      { card_id: 2 },
      { ...second, attempt: "after-undo" },
    ];
    const requests: [string, unknown][] = [];
    vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
      requests.push([path, options.body && JSON.parse(String(options.body))]);
      return Response.json(replies.shift());
    });
    const { host, click } = await renderStudy(
      { ...profile, has_key: false },
      { size: 0, deck: 3, infiniteOn: date },
    );
    for (const rating of [1, 3]) {
      await click(".answer-actions button");
      await click(".rate-" + rating);
    }
    await click(".answer-actions button");
    await click(".answer .red");
    await click("dialog .danger");
    const queue = { deck_id: 3, skip: [] };
    const infinite = { ...queue, infinite_on: date };
    expect(requests.at(-1)).toEqual([
      "/api/review/next",
      today >= 5 ? infinite : queue,
    ]);
    expect(host.textContent).toContain("1 review recorded");
    await click('[aria-label="Undo last review"]');
    expect(requests.slice(-2)).toEqual([
      ["/api/review/undo", { review_id: 8 }],
      ["/api/review/next", today > 5 ? infinite : queue],
    ]);
    expect(
      host.querySelector<HTMLButtonElement>('[aria-label="Undo last review"]')!
        .disabled,
    ).toBe(true);
  },
);

test("chat follows the current grade and typing never rates the card", async () => {
  const { host, requests, chat, click, type } =
    await renderMissedCard("incorrect");
  const input = host.querySelector("textarea")!;
  const send = '[aria-label="Send question"]';
  expect(document.activeElement).toBe(input);
  expect(host.querySelector<HTMLButtonElement>(send)!.disabled).toBe(true);
  const question = "Why divide by 100?";
  const reply = "**Recall** is \\(80/100\\).";
  chat.mockResolvedValueOnce(chatResponse({ delta: reply }, { done: true }));
  await type(question);
  await act(async () => {
    for (const key of ["1", "Enter"]) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    }
  });
  expect(requests.slice(2)).toEqual([
    ["/api/review/attempt-1/chat", { token: "grade-1", question, history: [] }],
  ]);
  await act(() => vi.dynamicImportSettled());
  expect(host.querySelector(".chat-log strong")?.textContent).toBe("Recall");
  expect(host.querySelector(".chat-log .katex")).not.toBeNull();
  expect(input.value).toBe("");
  await act(async () => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(host.querySelector("dialog")).toBeNull();
  expect(host.querySelector(".review-chat")).toBeNull();
  await click(".verdict [aria-expanded]");
  expect(host.querySelector(".chat-log")!.textContent).toContain(question);
  await type("And 200?");
  chat.mockResolvedValueOnce(
    chatResponse({ delta: "That gives precision." }, { done: true }),
  );
  await click(send);
  expect(requests.at(-1)).toEqual([
    "/api/review/attempt-1/chat",
    { token: "grade-1", question: "And 200?", history: [{ question, reply }] },
  ]);
  expect(host.textContent).toContain("That gives precision.");
  expect(requests).toHaveLength(4);
  await click(".rate-1");
  expect(requests[4]).toEqual([
    "/api/review/rate",
    { attempt: "attempt-1", rating: 1 },
  ]);
  expect(host.textContent).toContain("Question 2");
  await type("40%");
  await click(".answer-actions .primary");
  await click(".verdict [aria-expanded]");
  expect(host.querySelector(".chat-log")!.textContent).toBe("");
});

test("a failed follow-up keeps the draft and needs an explicit retry", async () => {
  const { host, requests, chat, type, click, delayReply } =
    await renderMissedCard("partial");
  const send = host.querySelector<HTMLButtonElement>(
    '[aria-label="Send question"]',
  )!;
  const finish = delayReply(chat);
  await type("What did I miss?");
  await act(async () => {
    send.click();
    send.click();
  });
  expect(send.disabled).toBe(true);
  expect(chat).toHaveBeenCalledTimes(1);
  await act(async () =>
    finish(chatResponse({ delta: "Partial" }, { detail: "provider_timeout" })),
  );
  expect(host.querySelector('[role="alert"]')!.textContent).toContain(
    "didn’t retry",
  );
  expect(host.querySelector("textarea")!.value).toBe("What did I miss?");
  expect(requests).toHaveLength(3);
  expect(host.querySelector(".chat-log")!.textContent).toBe("");
  chat.mockResolvedValueOnce(
    chatResponse({ delta: "The denominator." }, { done: true }),
  );
  await act(async () => send.click());
  expect(requests[3]).toEqual(requests[2]);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await click(".your-answer button");
  expect(host.querySelector("#review-chat")).toBeNull();
  expect(host.querySelector("textarea")!.value).toBe("40%");
  await click(".answer-actions .primary");
  await click(".verdict [aria-expanded]");
  expect(host.querySelector(".chat-log")!.textContent).toBe("");
  await click(".verdict .link");
  expect(host.querySelector(".verdict")).toBeNull();
  expect(host.textContent).not.toContain("The denominator.");
});

test("a stale chat offers to reload the queue without saving a rating", async () => {
  const { chat, host, click, type, requests } =
    await renderMissedCard("partial");
  chat.mockResolvedValueOnce(
    Response.json({ detail: "stale_card" }, { status: 409 }),
  );
  await type("Why?");
  await click('[aria-label="Send question"]');
  expect(host.textContent).toContain("This card changed elsewhere.");
  expect(host.querySelector<HTMLButtonElement>(".rate-1")!.disabled).toBe(true);
  await click(".study > .secondary");
  expect(host.textContent).toContain("Question 2");
  expect(requests.map(([path]) => path)).not.toContain("/api/review/rate");
});

test("skipping aborts a pending reply and late errors cannot invalidate the next card", async () => {
  const { host, click, type, delayReply, chat } =
    await renderMissedCard("incorrect");
  const finish = delayReply(chat);
  await type("Why?");
  await click('[aria-label="Send question"]');
  await click(".study-footer button");
  expect(chat.mock.calls[0][0].aborted).toBe(true);
  await act(async () =>
    finish(Response.json({ detail: "stale_card" }, { status: 409 })),
  );
  expect(host.textContent).toContain("Question 2");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(
    host.querySelector<HTMLButtonElement>(".answer-actions button")!.disabled,
  ).toBe(false);
});

test("only the last eight exchanges go to AI while earlier replies stay readable", async () => {
  const { chat, click, host, requests, type } =
    await renderMissedCard("incorrect");
  const turns = Array.from({ length: 10 }, (_, i) => ({
    question: "Follow-up " + i,
    reply: "Reply " + i,
  }));
  for (const { question, reply } of turns) {
    chat.mockResolvedValueOnce(chatResponse({ delta: reply }, { done: true }));
    await type(question);
    await click('[aria-label="Send question"]');
  }
  expect(requests.at(-1)?.[1]).toEqual({
    token: "grade-1",
    question: turns[9].question,
    history: turns.slice(1, 9),
  });
  expect(host.querySelector(".chat-log")!.textContent).toContain("Reply 0");
});

test("progress is visible before completion and respects scrolling back", async () => {
  const { chat, click, host, type } = await renderMissedCard("incorrect");
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  chat.mockResolvedValueOnce(
    new Response(stream, {
      headers: { "Content-Type": "application/x-ndjson" },
    }),
  );
  const send = host.querySelector<HTMLButtonElement>(
    '[aria-label="Send question"]',
  )!;
  await type("Como assim?");
  await click('[aria-label="Send question"]');
  const log = host.querySelector<HTMLElement>(".chat-log")!;
  expect(log.querySelector(".spin")).toBeNull();
  expect(log.textContent).toContain("AI is replying");
  Object.defineProperties(log, {
    scrollHeight: { value: 500 },
    clientHeight: { value: 200 },
  });
  const bytes = new TextEncoder().encode(
    '{"delta":"**Precisão"}\n{"delta":"** é"}\n',
  );
  const split = bytes.indexOf(0xc3) + 1;
  await act(async () => controller.enqueue(bytes.slice(0, split)));
  expect(log.textContent).toContain("AI is replying");
  await act(async () => controller.enqueue(bytes.slice(split)));
  await act(() => vi.dynamicImportSettled());
  expect(log.querySelector("strong")?.textContent).toBe("Precisão");
  expect(log.textContent).toContain("Precisão é");
  expect(log.scrollTop).toBeGreaterThan(0);
  expect(send.disabled).toBe(true);
  log.scrollTop = 60;
  log.dispatchEvent(new Event("scroll"));
  await act(async () =>
    controller.enqueue(new TextEncoder().encode('{"delta":" 40%."}\n')),
  );
  expect(log.textContent).toContain("Precisão é 40%.");
  expect(log.scrollTop).toBe(60);
  await act(async () => {
    controller.enqueue(new TextEncoder().encode('{"done":true}\n'));
    controller.close();
  });
  expect(log.scrollTop).toBe(60);
  expect(log.getAttribute("aria-busy")).toBe("false");
  expect(host.querySelector("textarea")!.readOnly).toBe(false);
});

test("a disconnected stream keeps the question and excludes the partial text from history", async () => {
  const { chat, click, host, type, requests } =
    await renderMissedCard("partial");
  chat.mockResolvedValueOnce(chatResponse({ delta: "Incomplete" }));
  await type("Why?");
  await click('[aria-label="Send question"]');
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "incomplete",
  );
  expect(host.querySelector("textarea")!.value).toBe("Why?");
  chat.mockResolvedValueOnce(chatResponse({ delta: "Final" }, { done: true }));
  await click('[aria-label="Send question"]');
  expect(requests[3]).toEqual(requests[2]);
});
