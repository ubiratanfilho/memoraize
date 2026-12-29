// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { Study } from "./Study";
import type { User } from "./data";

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
  const answer = {
    answer: "Yes",
    criteria: [],
    intervals: { 1: 60, 2: 330, 3: 600, 4: 691200 },
  };
  const responses = [
    Response.json(daily),
    Response.json(answer),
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
    Response.json(answer),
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
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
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
    await act(async () => {
      const value = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      );
      value!.set!.call(input, "Resposta editada");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => click("Grade with AI"));
    expect(checks).toEqual([{ answer: "Resposta editada", evaluate: true }]);
    expect(host.textContent).toContain("Correct");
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
