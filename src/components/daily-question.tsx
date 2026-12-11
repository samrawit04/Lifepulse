import { useEffect, useMemo, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Camera, Check, Loader2, Mic, RefreshCw, Square, X } from "lucide-react";
import { SelfieCamera, squareJpeg, useVoiceAnswer } from "@/components/reflection-media";
import { uploadToCloudinary } from "@/lib/cloudinary";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useUserSetting } from "@/hooks/use-user-setting";
import { Button } from "@/components/ui/button";

/** {name} is replaced with the user's first name. "list" questions get a "one per line" hint. */
const QUESTIONS: { q: string; list?: boolean }[] = [
  { q: "Hey {name}, can you list things that made you laugh recently?", list: true },
  { q: "{name}, what are you grateful for today?", list: true },
  { q: "What do you love about God, {name}?", list: true },
  { q: "What is something you think is not fair, and why?" },
  { q: "What does success mean to you, {name}?" },
  { q: "Who made your week better, and how?" },
  { q: "What is one small win you had today?", list: true },
  { q: "What are you looking forward to this week?", list: true },
  { q: "What is a lesson you learned the hard way?" },
  { q: "If today had a title, what would it be?" },
  { q: "What is something you want to stop doing?" },
  { q: "What is something you want to start doing?" },
  { q: "{name}, what does a perfect ordinary day look like for you?" },
  { q: "What are three things you like about yourself?", list: true },
  { q: "What is worrying you right now, and what part of it can you control?" },
  { q: "Which prayer or verse has been on your heart lately?" },
  { q: "What is a dream you haven't told many people about?" },
  { q: "What made you feel proud this month?", list: true },
  { q: "Who do you need to forgive, or ask forgiveness from?" },
  { q: "What would you do if you knew you couldn't fail?" },
  { q: "What is a song, book or video that moved you recently?", list: true },
  { q: "What are the little things that make you happy?", list: true },
  { q: "What is something you are curious about right now?" },
  { q: "How did you take care of yourself today, {name}?" },
  { q: "What do you want people to remember about you?" },
  { q: "What is one habit that is helping you, and one that is holding you back?" },
  { q: "Describe a moment this week when you felt at peace." },
  { q: "What is a promise you want to keep to yourself?" },
  { q: "Who are the people you are thankful to have in your life?", list: true },
  { q: "What would you tell yourself from one year ago?" },
  { q: "What is something beautiful you noticed today?" },
  { q: "What is a fear you'd like to face this year?" },
  { q: "What does rest mean to you?" },
  { q: "What is a goal that excites you, and the very next step for it?" },
  { q: "{name}, what are you praying for these days?", list: true },
  { q: "What is a compliment you received that stayed with you?" },
  { q: "What do you need more of in your life right now?", list: true },
  { q: "What do you need less of in your life right now?", list: true },
  { q: "What is a memory that always makes you smile?" },
  { q: "If you could master one skill, what would it be and why?" },
  { q: "What did today teach you?" },
  { q: "What is something kind you can do for someone tomorrow?" },
  { q: "What are you proud of overcoming?" },
  { q: "Where do you see yourself in five years, {name}?" },
  { q: "What makes you feel close to God?", list: true },
  { q: "What is one thing you would change about the world?" },
  { q: "What did you do today just for fun?" },
  { q: "What values matter most to you?", list: true },
];

export type Reflection = {
  id: string;
  date: string;
  question: string;
  answer: string;
  created_at: string;
  /** Selfie of the day */
  photo_url?: string;
  /** Voice answer */
  audio_url?: string;
};
type TodayState = { date: string; offset: number; dismissed: boolean };

const NO_REFLECTIONS: Reflection[] = [];
const NO_STATE: TodayState = { date: "", offset: 0, dismissed: false };

/** The pop-up comes back on every page load until today's question is answered; closing it only hides it until the next load. */
let popupClosedThisLoad = false;

const dayNumber = (d: Date) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);

/** A friendly question each day, with every answer kept so you can look back. */
export function DailyQuestion({
  name,
  hideAnswersLink = false,
  popup = false,
}: {
  name: string;
  hideAnswersLink?: boolean;
  /** Show as a pop-up once a day (dashboard) instead of a card in the page */
  popup?: boolean;
}) {
  const { value: reflections, save: saveReflections, isLoading } = useUserSetting<Reflection[]>("reflections", NO_REFLECTIONS);
  const { value: stateRaw, save: saveState } = useUserSetting<TodayState>("reflection-today", NO_STATE);
  const [answer, setAnswer] = useState("");
  const [selfie, setSelfie] = useState<{ blob: Blob; url: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [popupReady, setPopupReady] = useState(false);
  const [thanks, setThanks] = useState(false);
  const [closed, setClosed] = useState(popupClosedThisLoad);
  // After answering, the user can keep going with more questions, one card each
  const [continuing, setContinuing] = useState(false);
  const [answeredNow, setAnsweredNow] = useState(0);
  // Wait for the first-visit tour to finish before popping up
  const { value: tourDone, isLoading: tourLoading } = useUserSetting<boolean>("onboarding-tour-done", false);

  // Let the page settle for a moment, then the card appears
  useEffect(() => {
    if (!popup) return;
    const t = window.setTimeout(() => setPopupReady(true), 700);
    return () => window.clearTimeout(t);
  }, [popup]);
  // After saving, say thank you briefly, then the pop-up goes away
  // Text typed before speaking; the transcript is added after it
  const baseText = useRef("");
  const voice = useVoiceAnswer((finalText, interim) => {
    setAnswer([baseText.current, finalText, interim].filter(Boolean).join(baseText.current && !baseText.current.endsWith("\n") ? " " : ""));
  });

  const now = new Date();
  const todayKey = format(now, "yyyy-MM-dd");
  const state = stateRaw.date === todayKey ? stateRaw : { date: todayKey, offset: 0, dismissed: false };
  const answeredToday = reflections.find((r) => r.date === todayKey);

  // Pick today's question: walk the list by day, skipping ones already answered recently
  const question = useMemo(() => {
    const recent = new Set(reflections.slice(0, 30).map((r) => r.question));
    const start = dayNumber(now) * 7 + state.offset; // *7 so neighbouring days feel unrelated
    for (let k = 0; k < QUESTIONS.length; k++) {
      const item = QUESTIONS[(start + k) % QUESTIONS.length];
      const text = item.q.replace(/\{name\}/g, name);
      if (!recent.has(text)) return { ...item, text };
    }
    const item = QUESTIONS[start % QUESTIONS.length];
    return { ...item, text: item.q.replace(/\{name\}/g, name) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey, state.offset, name, reflections.length]);

  if (isLoading) return null;

  const canSave = !voice.recording && !saving && (!!answer.trim() || !!voice.audio);

  const submit = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      let photo_url: string | undefined;
      let audio_url: string | undefined;
      if (selfie) photo_url = await uploadToCloudinary(await squareJpeg(selfie.blob, 900), "lifepulse_reflections");
      if (voice.audio) {
        const file = new File([voice.audio.blob], `answer-${todayKey}.webm`, { type: voice.audio.blob.type || "audio/webm" });
        const url = await uploadToCloudinary(file, "lifepulse_reflections");
        // Without cloud storage the recording would be too big to keep; the written words are still saved
        if (url.startsWith("data:")) toast.info("The recording couldn't be stored, but your words were saved.");
        else audio_url = url;
      }
      const entry: Reflection = {
        id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()),
        date: todayKey,
        question: question.text,
        answer: answer.trim(),
        created_at: new Date().toISOString(),
        ...(photo_url ? { photo_url } : {}),
        ...(audio_url ? { audio_url } : {}),
      };
      saveReflections([entry, ...reflections]);
      setAnswer("");
      voice.clear();
      if (selfie) URL.revokeObjectURL(selfie.url);
      setSelfie(null);
      if (popup) {
        setAnsweredNow((n) => n + 1);
        setThanks(true);
      }
      else toast.success("Saved to your reflections");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save your answer");
    } finally {
      setSaving(false);
    }
  };

  const anotherQuestion = () => {
    saveState({ ...state, offset: state.offset + 1 });
    setAnswer("");
  };

  const dismiss = () => {
    // Close the card, including an extra "answer another" card
    setContinuing(false);
    setAnswer("");
    if (!answeredToday) saveState({ ...state, dismissed: true });
  };
  const closePopup = () => {
    popupClosedThisLoad = true;
    setClosed(true);
    setThanks(false);
  };

  if (popup && thanks) {
    return (
      <Dialog open onOpenChange={(o) => !o && closePopup()}>
        <DialogContent className="dq-pop w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-3xl border-0 bg-card p-0 text-center shadow-2xl [&>button]:hidden">
          <div className="relative px-6 py-10">
            <div aria-hidden className="dq-orb pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-primary/30 blur-3xl" />
            <div aria-hidden className="dq-orb dq-orb-2 pointer-events-none absolute -bottom-14 -left-6 h-36 w-36 rounded-full bg-amber-400/25 blur-3xl" />
            <div className="dq-check relative mx-auto grid h-16 w-16 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg">
              <Check className="h-8 w-8" />
            </div>
            <DialogTitle className="relative mt-5 font-display text-xl font-semibold text-foreground">Saved, {name}!</DialogTitle>
            <DialogDescription className="relative mt-1 text-sm text-muted-foreground">
              {answeredNow > 1 ? `${answeredNow} answers today. ` : ""}It's in your Reflections album.
            </DialogDescription>
            <div className="relative mt-6 flex flex-col gap-2">
              <Button
                onClick={() => {
                  setContinuing(true);
                  setThanks(false);
                }}
                className="h-11 w-full rounded-full text-sm font-semibold"
              >
                Answer another question
              </Button>
              <button onClick={closePopup} className="h-9 w-full rounded-full text-sm text-muted-foreground transition hover:text-foreground">
                I'm done for today
              </button>
            </div>
          </div>
        </DialogContent>
        <style>{STYLES}</style>
      </Dialog>
    );
  }
  if (popup && (closed || tourLoading || !tourDone || (answeredToday && !continuing))) return null;

  // Answered or skipped today: a slim line so the answers are always one tap away
  if (!popup && ((answeredToday && !continuing) || (state.dismissed && !answeredToday))) {
    return (
      <>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card/50 px-4 py-3 sm:mb-8">
          <p className="min-w-0 text-sm text-muted-foreground">
            {answeredToday ? (
              <>
                <Check className="mr-1.5 inline h-4 w-4 text-primary" />
                You answered today's question. {reflections.length > 1 && `${reflections.length} answers so far.`}
              </>
            ) : (
              <>Today's question is waiting whenever you're ready.</>
            )}
          </p>
          <div className="flex items-center gap-2">
            {!answeredToday ? (
              <button onClick={() => saveState({ ...state, dismissed: false })} className="text-xs font-semibold text-primary hover:underline">
                Answer now
              </button>
            ) : (
              <button onClick={() => setContinuing(true)} className="text-xs font-semibold text-primary hover:underline">
                Answer another
              </button>
            )}
            {reflections.length > 0 && !hideAnswersLink && (
              <Link to="/reflections" className="flex items-center gap-1 text-xs font-semibold text-foreground hover:text-primary">
                My answers <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </div>
      </>
    );
  }

  const body = (
    <>
      <section className={cn("dq-card relative overflow-hidden rounded-3xl p-[1.5px]", !popup && "mb-6 sm:mb-8")}>
        <div className="relative rounded-[calc(1.5rem-1.5px)] bg-card px-5 py-6 sm:px-8 sm:py-7">
          <div aria-hidden className="dq-orb pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-primary/25 blur-3xl" />
          <div aria-hidden className="dq-orb dq-orb-2 pointer-events-none absolute -bottom-24 left-10 h-48 w-48 rounded-full bg-amber-400/20 blur-3xl" />

          <div className="relative flex items-start justify-between gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Question of the day</p>
            <button onClick={dismiss} className="rounded-full p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground" aria-label="Not today" title="Not today">
              <X className="h-4 w-4" />
            </button>
          </div>

          <h2 key={question.text} className="dq-question relative mt-2 max-w-3xl font-display text-xl font-semibold leading-snug text-foreground sm:text-2xl">
            {question.text}
          </h2>

          <div className="relative mt-4">
            <textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
              }}
              rows={3}
              placeholder={
                voice.recording
                  ? voice.transcribes
                    ? "Listening… your words will appear here"
                    : "Recording… tap Stop when you're done"
                  : question.list
                    ? "Write a few things, one per line, or tap the mic and say them"
                    : "Write your answer, or tap the mic and say it"
              }
              className="w-full resize-y rounded-2xl border border-border bg-background/70 px-4 py-3 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {/* Voice + selfie */}
          <div className="relative mt-3 flex flex-wrap items-center gap-2">
            {voice.recording ? (
              <button
                onClick={voice.stop}
                className="flex items-center gap-2 rounded-full bg-destructive px-4 py-2 text-xs font-semibold text-white shadow-sm"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                Recording {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, "0")}
                <Square className="h-3 w-3 fill-current" /> Stop
              </button>
            ) : (
              <button
                onClick={() => {
                  baseText.current = answer.trim();
                  if (voice.audio) voice.clear();
                  void voice.start();
                }}
                className="flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-3.5 py-2 text-xs font-semibold text-foreground transition hover:border-primary/50 hover:text-primary"
              >
                <Mic className="h-4 w-4" /> {voice.audio ? "Record again" : "Answer by voice"}
              </button>
            )}
            <button
              onClick={() => setCameraOpen(true)}
              disabled={voice.recording}
              className="flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-3.5 py-2 text-xs font-semibold text-foreground transition hover:border-primary/50 hover:text-primary disabled:opacity-50"
            >
              <Camera className="h-4 w-4" /> {selfie ? "Retake selfie" : "Selfie of the day"}
            </button>

            {voice.audio && !voice.recording && (
              <div className="flex items-center gap-1 rounded-full border border-border bg-background/70 py-1 pl-1 pr-2">
                <audio src={voice.audio.url} controls className="h-8 w-48 max-w-full" />
                <button onClick={voice.clear} className="rounded-full p-1 text-muted-foreground hover:text-destructive" aria-label="Remove recording">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {selfie && (
              <div className="relative">
                <img src={selfie.url} alt="Your selfie" className="h-12 w-12 rounded-lg object-cover ring-2 ring-primary/40" />
                <button
                  onClick={() => {
                    URL.revokeObjectURL(selfie.url);
                    setSelfie(null);
                  }}
                  className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-card text-muted-foreground shadow ring-1 ring-border hover:text-destructive"
                  aria-label="Remove selfie"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          <div className="relative mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button onClick={anotherQuestion} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground">
                <RefreshCw className="h-3.5 w-3.5" /> Another question
              </button>
              {reflections.length > 0 && !hideAnswersLink && (
                <Link to="/reflections" className="rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground">
                  My answers ({reflections.length})
                </Link>
              )}
            </div>
            <Button onClick={submit} disabled={!canSave} className="h-9 gap-1.5 rounded-full px-5 text-sm font-semibold">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? "Saving…" : "Save answer"}
            </Button>
          </div>
        </div>
      </section>
      <SelfieCamera
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        onCapture={(blob) => {
          if (selfie) URL.revokeObjectURL(selfie.url);
          setSelfie({ blob, url: URL.createObjectURL(blob) });
        }}
      />
      <style>{STYLES}</style>
    </>
  );

  if (popup) {
    const roundBtn =
      "grid h-12 w-12 place-items-center rounded-full border border-border bg-background/80 text-foreground shadow-sm transition hover:-translate-y-0.5 hover:border-primary/50 hover:text-primary disabled:opacity-40";
    return (
      <Dialog open={popupReady} onOpenChange={(o) => !o && !voice.recording && !saving && closePopup()}>
        <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="dq-pop w-[calc(100vw-2rem)] max-w-[400px] gap-0 border-0 bg-transparent p-0 shadow-none outline-none [&>button]:hidden">
          <div aria-hidden className="pointer-events-none absolute -inset-8 -z-10 rounded-[3rem] bg-primary/25 blur-3xl" />
          {/* a deck of cards behind: more questions waiting */}
          <div aria-hidden className="pointer-events-none absolute inset-x-6 -bottom-3 top-6 -z-10 rotate-[4deg] rounded-[30px] bg-card/70 shadow-xl ring-1 ring-border" />
          <div aria-hidden className="pointer-events-none absolute inset-x-3 -bottom-1.5 top-3 -z-10 -rotate-[2.5deg] rounded-[30px] bg-card/85 shadow-xl ring-1 ring-border" />
          <div className="dq-card rounded-[30px] p-[1.5px] shadow-2xl">
            <div className="relative overflow-hidden rounded-[28.5px] bg-card">
              {/* Header: a soft sky with today's date */}
              <div className="dq-sky relative h-32 overflow-hidden">
                <div aria-hidden className="dq-orb absolute -left-8 -top-10 h-36 w-36 rounded-full bg-white/40 blur-2xl" />
                <div aria-hidden className="dq-orb dq-orb-2 absolute -right-6 top-6 h-28 w-28 rounded-full bg-amber-200/60 blur-2xl" />
                {[12, 28, 46, 63, 78, 90].map((left, i) => (
                  <span
                    key={left}
                    aria-hidden
                    className="dq-twinkle absolute h-1 w-1 rounded-full bg-white"
                    style={{ left: `${left}%`, top: `${18 + ((i * 23) % 50)}%`, animationDelay: `${i * 0.45}s` }}
                  />
                ))}
                <button
                  onClick={closePopup}
                  disabled={voice.recording || saving}
                  className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-white/30 text-white backdrop-blur transition hover:bg-white/50"
                  aria-label="Not today"
                  title="Not today"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="relative flex h-full flex-col items-center justify-center text-center text-white">
                  <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-white/85">Question of the day</p>
                  <p className="mt-1.5 font-display text-2xl font-semibold drop-shadow-sm">{format(now, "EEEE")}</p>
                  <p className="text-xs font-medium text-white/85">{format(now, "MMMM d")}</p>
                </div>
              </div>

              <div className="px-6 pb-6 pt-5">
                <p className="text-center text-xs font-medium text-muted-foreground">Hey {name},</p>
                <DialogTitle asChild>
                  <h2 key={question.text} className="dq-question mt-1 text-balance text-center font-display text-xl font-semibold leading-snug text-foreground">
                    {question.text.replace(new RegExp(`^(hey\\s+)?${name},?\\s*`, "i"), "").replace(/^./, (c) => c.toUpperCase())}
                  </h2>
                </DialogTitle>
                <DialogDescription className="sr-only">Answer by writing, by voice, or add a selfie.</DialogDescription>

                <textarea
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
                  }}
                  rows={3}
                  placeholder={voice.recording ? (voice.transcribes ? "Listening…" : "Recording…") : question.list ? "A few things, one per line…" : "Your answer…"}
                  className="mt-4 w-full resize-none rounded-2xl border border-border bg-muted/40 px-4 py-3 text-center text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:border-primary/50 focus:bg-background focus:text-left focus:outline-none focus:ring-2 focus:ring-primary/20"
                />

                {(voice.audio || selfie) && !voice.recording && (
                  <div className="mt-3 flex items-center justify-center gap-2">
                    {voice.audio && (
                      <div className="flex items-center gap-1 rounded-full border border-border bg-background/70 py-0.5 pl-0.5 pr-1.5">
                        <audio src={voice.audio.url} controls className="h-8 w-44" />
                        <button onClick={voice.clear} className="rounded-full p-1 text-muted-foreground hover:text-destructive" aria-label="Remove recording">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    {selfie && (
                      <div className="relative">
                        <img src={selfie.url} alt="Your selfie" className="h-11 w-11 rounded-xl object-cover ring-2 ring-primary/40" />
                        <button
                          onClick={() => {
                            URL.revokeObjectURL(selfie.url);
                            setSelfie(null);
                          }}
                          className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-card text-muted-foreground shadow ring-1 ring-border hover:text-destructive"
                          aria-label="Remove selfie"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Selfie · voice · another question */}
                <div className="mt-4 flex items-end justify-center gap-5">
                  <div className="flex flex-col items-center gap-1">
                    <button onClick={() => setCameraOpen(true)} disabled={voice.recording} className={roundBtn} aria-label="Selfie of the day">
                      <Camera className="h-5 w-5" />
                    </button>
                    <span className="text-[10px] text-muted-foreground">Selfie</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    {voice.recording ? (
                      <button onClick={voice.stop} className="dq-rec grid h-16 w-16 place-items-center rounded-full bg-destructive text-white shadow-lg" aria-label="Stop recording">
                        <Square className="h-5 w-5 fill-current" />
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          baseText.current = answer.trim();
                          if (voice.audio) voice.clear();
                          void voice.start();
                        }}
                        className="grid h-16 w-16 place-items-center rounded-full bg-gradient-to-br from-primary to-emerald-600 text-primary-foreground shadow-lg shadow-primary/30 transition hover:-translate-y-0.5 hover:shadow-primary/50"
                        aria-label="Answer by voice"
                      >
                        <Mic className="h-6 w-6" />
                      </button>
                    )}
                    <span className={cn("text-[10px]", voice.recording ? "font-semibold text-destructive" : "text-muted-foreground")}>
                      {voice.recording ? `${Math.floor(voice.seconds / 60)}:${String(voice.seconds % 60).padStart(2, "0")} · tap to stop` : voice.audio ? "Record again" : "Speak"}
                    </span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <button onClick={anotherQuestion} disabled={voice.recording || saving} className={roundBtn} aria-label="Another question">
                      <RefreshCw className="h-5 w-5" />
                    </button>
                    <span className="text-[10px] text-muted-foreground">Another</span>
                  </div>
                </div>

                <Button onClick={() => void submit()} disabled={!canSave} className="mt-5 h-11 w-full gap-1.5 rounded-full text-sm font-semibold shadow-md">
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {saving ? "Saving…" : "Save answer"}
                </Button>
                <button onClick={closePopup} disabled={voice.recording || saving} className="mt-2 w-full text-center text-xs text-muted-foreground transition hover:text-foreground">
                  Maybe later
                </button>
              </div>
            </div>
          </div>
          <SelfieCamera
            open={cameraOpen}
            onOpenChange={setCameraOpen}
            onCapture={(blob) => {
              if (selfie) URL.revokeObjectURL(selfie.url);
              setSelfie({ blob, url: URL.createObjectURL(blob) });
            }}
          />
          <style>{STYLES}</style>
        </DialogContent>
      </Dialog>
    );
  }
  return body;
}

const STYLES = `
  .dq-card { background: linear-gradient(120deg, var(--primary), oklch(0.8 0.14 85), var(--primary)); background-size: 200% 200%; animation: dq-border 8s ease infinite, dq-in .7s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes dq-border { 0%,100% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } }
        @keyframes dq-in { from { opacity: 0; transform: perspective(900px) rotateX(14deg) translateY(16px) scale(.98); } to { opacity: 1; transform: none; } }
        .dq-question { animation: dq-q .5s ease both; }
        @keyframes dq-q { from { opacity: 0; transform: translateY(6px); filter: blur(3px); } to { opacity: 1; transform: none; filter: none; } }
        .dq-orb { animation: dq-float 9s ease-in-out infinite; }
        .dq-orb-2 { animation-delay: -4s; }
        @keyframes dq-float { 0%,100% { transform: translate(0,0); } 50% { transform: translate(-18px, 12px); } }
        @media (prefers-reduced-motion: reduce) { .dq-card, .dq-question, .dq-orb { animation: none !important; } }
  .dq-pop { animation: dq-pop .8s cubic-bezier(.2,.9,.25,1.15) both; }
  @keyframes dq-pop { 0% { opacity: 0; transform: perspective(1000px) rotateX(22deg) translateY(40px) scale(.9); } 100% { opacity: 1; transform: none; } }
  .dq-sky { background: linear-gradient(135deg, oklch(0.62 0.15 160), oklch(0.7 0.13 190) 45%, oklch(0.8 0.13 75)); background-size: 180% 180%; animation: dq-border 10s ease infinite; }
  .dq-twinkle { animation: dq-twinkle 2.6s ease-in-out infinite; opacity: .2; }
  @keyframes dq-twinkle { 0%,100% { opacity: .15; transform: scale(.6); } 50% { opacity: .95; transform: scale(1.3); } }
  .dq-rec { box-shadow: 0 0 0 0 rgba(239,68,68,.55); animation: dq-rec 1.4s ease-out infinite; }
  @keyframes dq-rec { to { box-shadow: 0 0 0 16px rgba(239,68,68,0); } }
  .dq-check { animation: dq-check .6s cubic-bezier(.2,.9,.3,1.4) both; }
  @keyframes dq-check { from { transform: scale(.3); opacity: 0; } to { transform: scale(1); opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .dq-pop, .dq-check { animation: none !important; } }
`;
