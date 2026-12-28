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
    expect(host.textContent).not.toContain("Por voz");
    expect(getUserMedia).not.toHaveBeenCalled();
    await act(async () => click("Ditar resposta"));
    await act(async () => click("Pausar"));
    expect(stop).toHaveBeenCalled();
    expect(uploads).toHaveLength(0);
    await act(async () => click("Retomar"));
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    await act(async () => click("Ditar resposta"));
    await act(async () => click("Transcrever"));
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
    await act(async () => click("Avaliar com IA"));
    expect(checks).toEqual([{ answer: "Resposta editada", evaluate: true }]);
    expect(host.textContent).toContain("Correta");
    expect(host.querySelector(".answer .card-chart")?.textContent).toContain(
      "Normal padrão",
    );
    expect(ratings).toHaveLength(0);
    await act(async () => {
      click("Bom");
      click("Fácil");
    });
    expect(ratings).toEqual([{ attempt: "attempt-1", rating: 3 }]);
    expect(host.textContent).toContain("1 revisão registrada");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
