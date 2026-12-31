import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ChevronUp,
  MessageCircleQuestionMark,
  SendHorizontal,
} from "lucide-react";
import { ApiError, streamReply, useAction } from "./data";
import { MathText } from "./MathText";
import { Warning } from "./ui";

type Turn = { question: string; reply: string };
const ChatReply = lazy(() => import("./ChatReply"));
const waiting = <div className="chat-waiting note">AI is replying…</div>;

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
  const [partial, setPartial] = useState("");
  const { busy, error, run } = useAction();
  const toggle = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const request = useRef<AbortController | null>(null);
  const question = draft.trim();
  const canSend = !!question && !busy && !disabled;
  const messages = busy ? [...turns, { question, reply: partial }] : turns;

  useEffect(() => () => request.current?.abort(), []);

  useLayoutEffect(() => {
    if (!open) return;
    follow.current = true;
    if (input.current === document.activeElement) {
      input.current!.scrollIntoView({ block: "nearest" });
    }
  }, [open]);

  useLayoutEffect(() => {
    const list = log.current;
    if (list && follow.current) list.scrollTop = list.scrollHeight;
  }, [open, busy, partial, turns]);

  function send() {
    if (!canSend) return;
    input.current!.focus();
    void run(async () => {
      follow.current = true;
      const controller = new AbortController();
      request.current = controller;
      try {
        const reply = await streamReply(
          "/review/" + attempt + "/chat",
          { token, history: turns.slice(-8), question },
          controller.signal,
          setPartial,
        );
        setTurns([...turns, { question, reply }]);
        setDraft("");
      } catch (e) {
        if (
          e instanceof ApiError &&
          e.code === "stale_card" &&
          !controller.signal.aborted
        ) {
          onStale();
        }
        throw e;
      } finally {
        setPartial("");
        request.current = null;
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
            aria-busy={busy}
            onScroll={({ currentTarget: list }) => {
              // Let the learner scroll back without being pulled down by each delta.
              follow.current =
                list.scrollHeight - list.clientHeight - list.scrollTop < 8;
            }}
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
                {turn.reply ? (
                  <Suspense fallback={waiting}>
                    <ChatReply
                      text={turn.reply}
                      streaming={index === turns.length}
                    />
                  </Suspense>
                ) : (
                  waiting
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
            to GPT-6.1 Terra with high reasoning effort. OpenAI API charges
            apply.
          </small>
        </form>
      )}
    </>
  );
}
