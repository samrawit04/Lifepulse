import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Talk instead of type: the browser's speech recognition turns what you say into text
 * (Chrome, Edge, Safari and Android; not Firefox).
 */
type Recognizer = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function makeRecognizer(): Recognizer | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const r = new Ctor();
  r.lang = navigator.language || "en-US";
  r.continuous = true;
  r.interimResults = true;
  return r;
}

export const canDictate = () =>
  typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

/**
 * `onText(text)` gets everything said so far (final + what's still being heard).
 * `stop()` resolves with the final text.
 */
export function useDictation(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<Recognizer | null>(null);
  const finalRef = useRef("");
  const wantRef = useRef(false);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const start = useCallback(() => {
    const rec = makeRecognizer();
    if (!rec) {
      setError("Voice typing isn't supported in this browser. Try Chrome or Edge.");
      return;
    }
    setError(null);
    finalRef.current = "";
    wantRef.current = true;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalRef.current += r[0].transcript.trim() + " ";
        else interim += r[0].transcript;
      }
      onTextRef.current(`${finalRef.current}${interim}`.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setError("Microphone access was blocked. Allow it in the browser's site settings.");
        wantRef.current = false;
      }
    };
    rec.onend = () => {
      // Browsers stop after a pause; keep listening until the user presses stop
      if (wantRef.current) {
        try {
          rec.start();
          return;
        } catch {
          /* fall through */
        }
      }
      setListening(false);
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch {
      setError("Couldn't start the microphone.");
    }
  }, []);

  const stop = useCallback(() => {
    wantRef.current = false;
    recRef.current?.stop();
    recRef.current = null;
    setListening(false);
    return finalRef.current.trim();
  }, []);

  useEffect(
    () => () => {
      wantRef.current = false;
      recRef.current?.abort();
    },
    []
  );

  return { listening, start, stop, error, supported: canDictate() };
}

// ─── Reading replies aloud ──────────────────────────────────────────────────

/** Plain text for speaking: no Markdown symbols, links or code. */
function speakable(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*•]\s+(\[[ xX]\]\s+)?/gm, "")
    .replace(/[*_~>|#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;

export function speak(text: string, onEnd?: () => void) {
  if (!canSpeak()) return;
  window.speechSynthesis.cancel();
  const plain = speakable(text).slice(0, 1500);
  if (!plain) return;
  const u = new SpeechSynthesisUtterance(plain);
  u.lang = navigator.language || "en-US";
  u.rate = 1.03;
  if (onEnd) u.onend = onEnd;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}
