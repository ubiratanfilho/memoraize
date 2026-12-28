import { useLayoutEffect, useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";
import { api, ApiError } from "./data";
import { Spinner } from "./ui";

type Capture = {
  abort: AbortController;
  recorder?: MediaRecorder;
  timer?: number;
};

export function Dictation({ insert }: { insert: (text: string) => void }) {
  const [phase, setPhase] = useState<"opening" | "recording" | "sending">();
  const [error, setError] = useState("");
  const current = useRef<Capture | null>(null);

  function cancel() {
    const capture = current.current;
    current.current = null;
    if (!capture) return;
    capture.abort.abort();
    window.clearTimeout(capture.timer);
    if (capture.recorder) {
      if (capture.recorder.state !== "inactive") capture.recorder.stop();
      capture.recorder.stream.getTracks().forEach((track) => track.stop());
    }
  }
  useLayoutEffect(() => {
    function hide() {
      if (document.visibilityState === "hidden") {
        cancel();
        setPhase(undefined);
      }
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      cancel();
    };
  }, []);

  async function start() {
    if (current.current) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("O ditado não está disponível neste navegador.");
      return;
    }
    const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find((format) =>
      MediaRecorder.isTypeSupported(format),
    );
    if (!mimeType) {
      setError(new ApiError("audio_format").message);
      return;
    }
    const capture: Capture = {
      abort: new AbortController(),
    };
    current.current = capture;
    setPhase("opening");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (capture.abort.signal.aborted) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: 64000,
      });
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      recorder.onerror = () => {
        if (!capture.abort.signal.aborted) {
          cancel();
          setPhase(undefined);
          setError("A gravação foi interrompida. Inicie o ditado novamente.");
        }
      };
      recorder.onstop = async () => {
        window.clearTimeout(capture.timer);
        recorder.stream.getTracks().forEach((track) => track.stop());
        if (capture.abort.signal.aborted) return;
        setPhase("sending");
        try {
          const audio = new Blob(chunks, { type: recorder.mimeType });
          if (!audio.size) throw new ApiError("audio_empty");
          const { text } = await api<{ text: string }>(
            "/transcribe",
            "POST",
            audio,
            capture.abort.signal,
          );
          if (!capture.abort.signal.aborted) insert(text);
        } catch (e) {
          if (!capture.abort.signal.aborted) setError((e as Error).message);
        } finally {
          if (!capture.abort.signal.aborted) {
            current.current = null;
            setPhase(undefined);
          }
        }
      };
      recorder.start();
      capture.timer = window.setTimeout(stop, 90_000);
      setPhase("recording");
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (capture.abort.signal.aborted) return;
      cancel();
      setPhase(undefined);
      setError("Não consegui gravar. Confira a permissão do microfone.");
    }
  }
  function stop() {
    const recorder = current.current?.recorder;
    if (recorder?.state === "recording") {
      recorder.stop();
      setPhase("sending");
    }
  }
  const label = phase === "recording" ? "Transcrever" : "Ditar resposta";
  return (
    <div className="dictation">
      {phase && (
        <button
          className="plain icon"
          type="button"
          aria-label="Cancelar ditado"
          onClick={() => {
            cancel();
            setPhase(undefined);
          }}
        >
          <X size={17} />
        </button>
      )}
      <button
        className={phase === "recording" ? "secondary red" : "dictate"}
        type="button"
        aria-label={label}
        title={label}
        disabled={phase === "sending" || phase === "opening"}
        onClick={phase === "recording" ? stop : () => void start()}
      >
        {phase === "opening" || phase === "sending" ? (
          <Spinner />
        ) : phase === "recording" ? (
          <>
            <Square size={14} fill="currentColor" /> {label}
          </>
        ) : (
          <>
            <span>
              <Mic size={18} />
            </span>{" "}
            {label}
          </>
        )}
      </button>
      {(phase || error) && (
        <p className="dictation-status note" role={error ? "alert" : "status"}>
          {error ||
            (phase === "opening"
              ? "Abrindo microfone…"
              : phase === "sending"
                ? "Transcrevendo…"
                : "Gravando por até 90 s. O áudio será enviado à OpenAI ao concluir.")}
        </p>
      )}
    </div>
  );
}
