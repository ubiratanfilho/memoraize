import { useCallback, useEffect, useRef, useState } from "react";

export type Color = "mint" | "lilac" | "peach" | "sky" | "lemon" | "rose";
export type Preferences = {
  name: string;
  retention: number;
  daily_limit: number;
  study_language: "pt-BR" | "en-US";
  sync_days: number;
  timezone: string;
};
export type User = Preferences & {
  email: string;
  enrolled: boolean;
  has_key: boolean;
  custom_key: boolean;
};
export type Session = { user: User | null; first: boolean };
export type Deck = {
  id: number;
  title: string;
  color: Color;
  total: number;
  due: number;
  fresh: number;
  late: number;
  learned: number;
  upcoming: string | null;
};
export type Home = {
  decks: Deck[];
  available: number;
  remaining: number;
  review_limit: number;
  proposals: number;
  sources: number;
  streak: number;
  today: number;
  date: string;
  now: string;
  days: { day: string; total: number; correct: number }[];
};
export type Chart =
  | { kind: "regression"; predicted: number; observed: number }
  | { kind: "histogram"; counts: number[] }
  | { kind: "boxplot"; a: number[]; b: number[] }
  | { kind: "normal"; tail: "left" | "right" | "both" }
  | { kind: "roc"; a: number[]; b: number[] };
export type Visual = {
  side: "question" | "answer";
  chart: Chart;
  language: "pt-BR" | "en-US";
};
export type Draft = {
  question: string;
  answer: string;
  criteria: string[];
  visual?: Visual | null;
  remove_visual?: boolean;
};
export type Card = Draft & {
  id: number;
  version: number;
  deck_id: number;
  total: number;
  status: "active" | "paused" | "conflict";
  revoked: boolean | null;
  due_at: string | null;
  last_rating: Rating | null;
  last_reviewed_at: string | null;
  source_url: string | null;
  source_title: string | null;
  excerpt: string | null;
};
export type SessionPlan = {
  deck: number | null;
  size: number;
  infiniteOn?: string;
};
export type Start = (deck: number | null) => void;
export type Refresh = (notice?: string) => void;
export type Feedback = {
  verdict: "correct" | "partial" | "incorrect" | "uncertain";
  feedback: string;
};
export type Prompt = {
  id: number;
  version: number;
  attempt: string;
  deck_id: number;
  title: string;
  color: Color;
  question: string;
  visual?: Visual;
  fresh: boolean;
};
export type Rating = 1 | 2 | 3 | 4;
export type Result = {
  answer: string;
  visual: Visual | null;
  criteria: string[];
  excerpt: string | null;
  source_title: string | null;
  source_url: string | null;
  verdict: Feedback | null;
  chat_token: string | null;
  intervals: Record<Rating, number>;
};
export const ratings = [
  { id: 1, name: "Again", hint: "Forgot" },
  { id: 2, name: "Hard", hint: "With effort" },
  { id: 3, name: "Good", hint: "Recalled it" },
  { id: 4, name: "Easy", hint: "Instantly" },
] as const;

const messages: Record<string, string> = {
  invalid_invite: "Check your private invitation code.",
  invalid_fields: "Check the fields and their length limits.",
  wrong_credentials: "Incorrect email or password.",
  account_exists:
    "An account already exists. Sign in with your email and password.",
  login_required: "Sign in again to continue.",
  too_many_attempts: "Too many attempts. Wait ten minutes before trying again.",
  already_exists:
    "This name, question or page already exists. Choose a different one or edit the existing item.",
  database_unavailable: "The database is unavailable. Try again in a moment.",
  invalid_origin: "Open Memoraize at its original address and try again.",
  deck_missing: "Deck not found. Refresh the page.",
  last_deck: "Keep at least one deck in your library.",
  deck_used:
    "Reopen the confirmation dialog to delete this deck along with its cards and sources.",
  stale_card: "This card changed elsewhere. Reload the queue to continue.",
  stale_selection:
    "A selected card has changed. Refresh the list and check your selection.",
  audio_format:
    "This browser doesn’t support a compatible audio format for dictation.",
  audio_empty: "No speech was transcribed. Try recording again.",
  audio_large: "This recording is too large. Try a shorter answer.",
  daily_limit: "You’ve reached today’s limit for new cards.",
  review_limit: "You’ve reached your daily question limit.",
  infinite_unavailable:
    "Infinite mode has ended. Reload the queue to continue.",
  cannot_undo:
    "You can only undo the most recent review if the card hasn’t been edited since.",
  source_changed:
    "The source or its cards have changed. Check the latest version and generate suggestions again.",
  source_empty:
    "No study material found. If the page contains only images, include the Notion attachments.",
  source_children:
    "This page contains subpages. Select Include subpages to import their notes.",
  source_large:
    "Split the note into smaller parts, each with up to 60,000 characters and 600 passages.",
  web_url:
    "Use a public HTTP or HTTPS link without a username, password or custom port.",
  web_unavailable:
    "Couldn’t open this page. Check the URL or paste the text instead.",
  web_empty: "No readable text found. Try another page or paste the text.",
  web_large: "This page exceeds 2 MB. Paste the part you want to study.",
  web_format:
    "Use a public HTML or plain text page. For PDFs, choose PDF in Sources.",
  generation_busy:
    "Memoraize is already generating suggestions for this note. Wait before trying again.",
  generation_changed:
    "Another request was made for this note. Check your suggestions before generating more.",
  generation_confirmation:
    "Refresh the page and confirm AI generation in the current version of the app.",
  generation_failed:
    "Generation couldn’t finish. Check your suggestions before trying again.",
  source_missing: "This source was removed. Refresh the page.",
  pairs_required: "Enter one question and answer per line, separated by ::.",
  pairs_large: "Import up to 100 pairs at a time.",
  invalid_evidence:
    "This suggestion doesn’t match the source passages. Generate a new batch.",
  proposal_invalid: "Check the text and chart data in this suggestion.",
  conflict_edit: "Edit the answer to resolve the conflict before approving.",
  key_required: "Add an OpenAI API key in Settings to use AI features.",
  provider_access:
    "OpenAI didn’t authorize the request. Check your API key and model access.",
  provider_limit:
    "OpenAI reached a usage limit. Check your API balance and quota.",
  provider_unavailable:
    "OpenAI returned an unexpected response. Memoraize didn’t retry the request.",
  provider_rejected:
    "OpenAI declined the request. Check the content and your access to the model.",
  provider_timeout:
    "OpenAI took too long to respond. Memoraize didn’t retry the request.",
  provider_incomplete: "The AI response was incomplete. Try again.",
  invalid_key: "Check that you pasted a valid OpenAI API key.",
  update_available:
    "This tab is out of date. Save your changes and refresh the page.",
  notion_image:
    "Notion didn’t return a supported image. Check the attachments or generate from text only.",
  images_large:
    "Use up to 12 images, with a maximum of 5 MB each and 16 MB total, or generate from text only.",
  notion_url: "Paste a link to a Notion page or database.",
  notion_disconnected: "Connect Notion to continue.",
  webhook_waiting:
    "The code hasn’t arrived yet. Create the subscription in Notion and check again within 15 minutes.",
  notion_access:
    "Couldn’t read the content. Check your permissions and reconnect Notion.",
  notion_limit: "Notion is limiting requests. Wait a moment and try again.",
  notion_unavailable:
    "Notion returned an unexpected response. Try again or use an internal integration.",
  notion_pick_pages:
    "Select the pages that contain your notes in the database.",
  notion_view:
    "Couldn’t list this view. Search by title or paste a link to an individual page.",
  offline:
    "Can’t connect to Memoraize. Check your internet connection and try again.",
};
export class ApiError extends Error {
  constructor(public code: string) {
    super(messages[code] || "Couldn’t complete the action. Try again.");
  }
}
async function request(
  path: string,
  method: string,
  body: unknown,
  signal: AbortSignal | undefined,
  expected: string,
): Promise<Response> {
  let res: Response;
  const audio = body instanceof Blob;
  try {
    res = await fetch("/api" + path, {
      method,
      signal,
      cache: "no-store",
      headers: {
        "X-Memoraize": "1",
        ...(body === undefined || audio
          ? {}
          : { "Content-Type": "application/json" }),
      },
      body: audio
        ? body
        : body === undefined
          ? undefined
          : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("offline");
  }
  const deployment = res.headers.get("X-Memoraize-Deployment");
  const build = import.meta.env.VERCEL_DEPLOYMENT_ID;
  const outdated = deployment && build && deployment !== build;
  if (outdated) window.dispatchEvent(new Event("memoraize:update"));
  const contentType = res.headers.get("content-type")?.split(";")[0];
  if (contentType !== (res.ok ? expected : "application/json"))
    throw new ApiError(outdated ? "update_available" : "unavailable");
  if (!res.ok) {
    const data = await res.json();
    if (data.detail === "login_required")
      window.dispatchEvent(new Event("expired"));
    throw new ApiError(
      outdated && !messages[data.detail] ? "update_available" : data.detail,
    );
  }
  return res;
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await request(path, method, body, signal, "application/json");
  return res.json();
}

export async function streamReply(
  path: string,
  body: unknown,
  signal: AbortSignal,
  onProgress: (text: string) => void,
): Promise<string> {
  const res = await request(path, "POST", body, signal, "application/x-ndjson");
  if (!res.body) throw new ApiError("provider_incomplete");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  let reply = "";
  try {
    // A network chunk can split a character or contain several complete events.
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new ApiError("provider_incomplete");
      const lines = (pending + value).split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.detail) throw new ApiError(event.detail);
        if (event.done === true && reply.trim()) return reply;
        if (typeof event.delta !== "string")
          throw new ApiError("provider_incomplete");
        reply += event.delta;
      }
      if (lines.length) onProgress(reply);
    }
  } catch (error) {
    if (signal.aborted || error instanceof ApiError) throw error;
    throw new ApiError("provider_incomplete");
  } finally {
    reader.releaseLock();
  }
}

export function useResource<T>(path: string | null, revision = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [stamp, setStamp] = useState(0);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => setStamp((s) => s + 1), []);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<T>(path, "GET", undefined, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, revision, stamp]);
  return { data, loading, error, refresh };
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  async function run(action: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

export function count(n: number, one: string, many: string) {
  return n + " " + (n === 1 ? one : many);
}
export function totalDue(home: Home, deck: number | null) {
  const { available, remaining } = home;
  const decks =
    deck === null ? home.decks : home.decks.filter((d) => d.id === deck);
  const reviews = decks.reduce((n, d) => n + d.due, 0);
  const newCards = Math.min(
    available,
    decks.reduce((n, d) => n + d.fresh, 0),
  );
  const due = Math.min(remaining, reviews);
  const fresh = Math.min(remaining - due, newCards);
  return {
    due,
    fresh,
    total: due + fresh,
    canContinue: remaining === 0 && reviews + newCards > 0,
  };
}
export function interval(seconds: number) {
  if (seconds < 60) return "<1 min";
  if (seconds < 3600) {
    const rest = seconds % 60;
    return (
      Math.floor(seconds / 60) + " min" + (rest ? " " + rest + "\u00a0s" : "")
    );
  }
  if (seconds < 86400) return Math.round(seconds / 3600) + " h";
  return count(Math.round(seconds / 86400), "day", "days");
}
export function formatTime(date: string, timezone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}
export function formatNext(next: string | null, now: string, timezone: string) {
  if (!next) return "";
  const diff = (Date.parse(next) - Date.parse(now)) / 1000;
  return diff < 3600 ? "in " + interval(diff) : formatTime(next, timezone);
}
