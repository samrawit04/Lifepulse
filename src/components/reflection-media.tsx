import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// ─── Voice answer: records audio and, where the browser can, types out what you say ──

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function makeRecognizer(): SpeechRecognitionLike | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const r = new Ctor();
  r.lang = navigator.language || "en-US";
  r.continuous = true;
  r.interimResults = true;
  return r;
}

export function useVoiceAnswer(onText: (finalText: string, interim: string) => void) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audio, setAudio] = useState<{ blob: Blob; url: string } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognizerRef = useRef<SpeechRecognitionLike | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const transcribes =
    typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  const cleanup = () => {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.current.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size > 0) setAudio({ blob, url: URL.createObjectURL(blob) });
        cleanup();
      };
      rec.start();
      recorderRef.current = rec;

      // Live transcription (Chrome, Edge, Android). Elsewhere you still get the recording.
      let finalText = "";
      const recognizer = makeRecognizer();
      if (recognizer) {
        recognizer.onresult = (e) => {
          let interim = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const res = e.results[i];
            if (res.isFinal) finalText += res[0].transcript.trim() + " ";
            else interim += res[0].transcript;
          }
          onTextRef.current(finalText.trim(), interim.trim());
        };
        recognizer.onerror = () => {};
        recognizer.onend = () => {
          // Chrome stops after silence; keep listening while still recording
          if (recorderRef.current?.state === "recording") {
            try {
              recognizer.start();
            } catch {
              /* already started */
            }
          }
        };
        try {
          recognizer.start();
          recognizerRef.current = recognizer;
        } catch {
          recognizerRef.current = null;
        }
      }

      setSeconds(0);
      setRecording(true);
      timer.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch {
      cleanup();
      toast.error("Couldn't use the microphone. Allow microphone access and try again.");
    }
  }, []);

  const stop = useCallback(() => {
    setRecording(false);
    const r = recognizerRef.current;
    recognizerRef.current = null;
    try {
      r?.stop();
    } catch {
      /* ignore */
    }
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    recorderRef.current = null;
  }, []);

  const clear = useCallback(() => {
    if (audio) URL.revokeObjectURL(audio.url);
    setAudio(null);
  }, [audio]);

  useEffect(() => () => {
    recognizerRef.current?.stop();
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    cleanup();
  }, []);

  return { recording, seconds, audio, start, stop, clear, transcribes };
}

// ─── Selfie camera ───────────────────────────────────────────────────────────

/** Opens the front camera and returns a JPEG. Falls back to the phone's camera / a file picker. */
export function SelfieCamera({ open, onOpenChange, onCapture }: { open: boolean; onOpenChange: (o: boolean) => void; onCapture: (blob: Blob) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!open || shot) return;
    let cancelled = false;
    setFailed(false);
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false })
      .then((stream) => {
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      })
      .catch(() => setFailed(true));
    if (!navigator.mediaDevices?.getUserMedia) setFailed(true);
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, shot]);

  const close = (o: boolean) => {
    if (!o) {
      stopStream();
      if (shot) URL.revokeObjectURL(shot.url);
      setShot(null);
    }
    onOpenChange(o);
  };

  const take = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const size = Math.min(v.videoWidth, v.videoHeight); // square, like an instant photo
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(900, size);
    const ctx = canvas.getContext("2d")!;
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1); // keep the mirror view you saw
    ctx.drawImage(v, (v.videoWidth - size) / 2, (v.videoHeight - size) / 2, size, size, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      stopStream();
      setShot({ blob, url: URL.createObjectURL(blob) });
    }, "image/jpeg", 0.85);
  };

  const useShot = () => {
    if (!shot) return;
    onCapture(shot.blob);
    setShot(null);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-md overflow-hidden rounded-2xl border border-border bg-card p-0 text-card-foreground">
        <div className="p-4 pb-0">
          <DialogTitle className="font-display text-base font-semibold">Selfie of the day</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">It becomes today's photo in your album.</DialogDescription>
        </div>
        <div className="p-4">
          <div className="relative aspect-square overflow-hidden rounded-xl bg-black">
            {shot ? (
              <img src={shot.url} alt="Your selfie" className="h-full w-full object-cover" />
            ) : failed ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white/80">
                <p>The camera isn't available here.</p>
                <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
                  Choose or take a photo
                </Button>
              </div>
            ) : (
              <video ref={videoRef} playsInline muted className="h-full w-full -scale-x-100 object-cover" />
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="user"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setShot({ blob: f, url: URL.createObjectURL(f) });
              e.target.value = "";
            }}
          />
          <div className="mt-4 flex items-center justify-center gap-3">
            {shot ? (
              <>
                <Button variant="outline" onClick={() => { URL.revokeObjectURL(shot.url); setShot(null); }} className="gap-1.5 rounded-full">
                  <RotateCcw className="h-4 w-4" /> Retake
                </Button>
                <Button onClick={useShot} className="rounded-full px-6">Use photo</Button>
              </>
            ) : !failed ? (
              <button
                onClick={take}
                className="grid h-16 w-16 place-items-center rounded-full border-4 border-white/80 bg-primary text-primary-foreground shadow-lg transition active:scale-95"
                aria-label="Take photo"
              >
                <Camera className="h-6 w-6" />
              </button>
            ) : null}
          </div>
        </div>
        <button onClick={() => close(false)} className="absolute right-3 top-3 rounded-full p-1 text-muted-foreground hover:text-foreground" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </DialogContent>
    </Dialog>
  );
}

/** Square-crop and shrink a photo before upload (keeps the album fast). */
export async function squareJpeg(blob: Blob, max = 900): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const size = Math.min(img.width, img.height);
    const out = Math.min(max, size);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = out;
    canvas.getContext("2d")!.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, out, out);
    return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? blob), "image/jpeg", 0.82));
  } catch {
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
