import { useLayoutEffect, useRef, useState } from "react";
import {
  ChevronUp,
  MessageCircleQuestionMark,
  SendHorizontal,
} from "lucide-react";
import { api, ApiError, useAction } from "./data";
import { MathText } from "./MathText";
import { Spinner, Warning } from "./ui";

type Turn = { question: string; reply: string };

export function ReviewChat({
  attempt,
  token,
  disabled,
  onStale,
}: {
  attempt: string;
  token: string;
  disabled: boolean;
  onStale: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const { busy, error, run } = useAction();
  const toggle = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const question = draft.trim();
  const canSend = !!question && !busy && !disabled;
  const messages = busy ? [...turns, { question, reply: null }] : turns;

  useLayoutEffect(() => {
    if (!open) return;
    const list = log.current!;
    const latest = list.lastElementChild;
    // Keep the start of a long reply readable and the focused input on screen.
    if (latest) list.scrollTop = list.scrollHeight - latest.clientHeight;
    if (input.current === document.activeElement) {
      input.current!.scrollIntoView({ block: "nearest" });
    }
  }, [open, busy, turns]);

  function send() {
    if (!canSend) return;
    input.current!.focus();
    void run(async () => {
      try {
        const { reply } = await api<{ reply: string }>(
          "/review/" + attempt + "/chat",
          "POST",
          { token, history: turns.slice(-8), question },
        );
        setTurns([...turns, { question, reply }]);
        setDraft("");
      } catch (e) {
        if (
          e instanceof ApiError &&
          e.code === "stale_card" &&
          toggle.current
        ) {
          onStale();
        }
        throw e;
      }
    });
  }

  return (
    <>
      <button
        ref={toggle}
        className="secondary compact"
        aria-expanded={open}
        aria-controls={open ? "review-chat" : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        {open ? (
          <ChevronUp size={17} />
        ) : (
          <MessageCircleQuestionMark size={17} />
        )}
        {open ? "Hide chat" : turns.length || busy ? "Continue chat" : "Ask AI"}
      </button>
      {open && (
        <form
          className="review-chat"
          id="review-chat"
          aria-label="Ask AI about this card"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") {
              setOpen(false);
              toggle.current!.focus();
            }
          }}
        >
          <div
            ref={log}
            className="chat-log"
            role="log"
            aria-label="Conversation"
          >
            {messages.map((turn, index) => (
              <div className="chat-turn" key={index}>
                <div
                  role="group"
                  aria-label="You"
                  className="chat-question prose"
                >
                  <MathText text={turn.question} />
                </div>
                {turn.reply === null ? (
                  <div className="inline note">
                    <Spinner /> AI is replying…
                  </div>
                ) : (
                  <div role="group" aria-label="AI" className="prose">
                    <MathText text={turn.reply} />
                  </div>
                )}
              </div>
            ))}
          </div>
          <Warning message={error} />
          <div className="inline">
            <textarea
              ref={input}
              autoFocus
              rows={2}
              maxLength={1200}
              aria-label="Your question"
              placeholder="Ask about this answer…"
              value={busy ? "" : draft}
              readOnly={busy}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  if (!e.repeat) send();
                }
              }}
            />
            <button
              className="primary icon"
              type="submit"
              aria-label="Send question"
              disabled={!canSend}
            >
              <SendHorizontal />
            </button>
          </div>
          <small>
            Each message sends the card, your answer, feedback and recent chat
            to OpenAI. API charges apply.
          </small>
        </form>
      )}
    </>
  );
}
