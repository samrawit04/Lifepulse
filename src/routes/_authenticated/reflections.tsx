import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, Mic, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useUserSetting } from "@/hooks/use-user-setting";
import { deriveDefaultName, useUserProfile } from "@/hooks/use-user-profile";
import { DailyQuestion, type Reflection } from "@/components/daily-question";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/reflections")({
  component: ReflectionsPage,
  head: () => ({ meta: [{ title: "Reflections · LifePulse" }] }),
});

const NO_REFLECTIONS: Reflection[] = [];

/** Soft "photo" colors for the album cards. */
const PHOTOS = [
  "linear-gradient(150deg, #fde68a, #f9a8d4)",
  "linear-gradient(150deg, #a7f3d0, #93c5fd)",
  "linear-gradient(150deg, #fbcfe8, #c4b5fd)",
  "linear-gradient(150deg, #fed7aa, #fca5a5)",
  "linear-gradient(150deg, #bfdbfe, #a5f3fc)",
  "linear-gradient(150deg, #d9f99d, #86efac)",
  "linear-gradient(150deg, #e9d5ff, #fbcfe8)",
  "linear-gradient(150deg, #fef3c7, #bbf7d0)",
];

function seed(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

function ReflectionsPage() {
  const { value: reflections, save, isLoading } = useUserSetting<Reflection[]>("reflections", NO_REFLECTIONS);
  const { data: profile } = useUserProfile();
  const firstName = (profile?.display_name?.trim() || deriveDefaultName(profile?.email)).split(" ")[0];
  const [query, setQuery] = useState("");
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Reflection | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...reflections].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return q ? sorted.filter((r) => r.question.toLowerCase().includes(q) || r.answer.toLowerCase().includes(q)) : sorted;
  }, [reflections, query]);

  // Group into months, like pages of an album
  const months = useMemo(() => {
    const out: { key: string; label: string; items: { r: Reflection; index: number }[] }[] = [];
    list.forEach((r, index) => {
      const d = parseISO(r.date);
      const key = format(d, "yyyy-MM");
      let m = out[out.length - 1];
      if (!m || m.key !== key) {
        m = { key, label: format(d, "MMMM yyyy"), items: [] };
        out.push(m);
      }
      m.items.push({ r, index });
    });
    return out;
  }, [list]);

  const open = openIndex !== null ? list[openIndex] : null;

  // Arrow keys move between cards in the viewer
  useEffect(() => {
    if (openIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setOpenIndex((i) => (i === null ? i : Math.min(list.length - 1, i + 1)));
      if (e.key === "ArrowLeft") setOpenIndex((i) => (i === null ? i : Math.max(0, i - 1)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openIndex, list.length]);

  const remove = (r: Reflection) => {
    save(reflections.filter((x) => x.id !== r.id));
    setOpenIndex(null);
    toast.success("Answer deleted");
  };

  return (
    <div className="mx-auto max-w-7xl px-3 py-3 sm:px-6 sm:py-10">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
        <div>
          <h1 className="font-display text-2xl font-semibold text-foreground sm:text-3xl">Reflections</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {reflections.length > 0
              ? `${reflections.length} ${reflections.length === 1 ? "moment" : "moments"} you've written down.`
              : "Your answers to the question of the day, kept like an album."}
          </p>
        </div>
        {reflections.length > 3 && (
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your answers"
              className="h-10 w-full rounded-full border border-border bg-card/60 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
            />
          </div>
        )}
      </header>

      {/* Today's question lives here too */}
      {profile && <DailyQuestion name={firstName} hideAnswersLink />}

      {isLoading ? null : list.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border px-6 py-16 text-center">
          <p className="font-display text-lg font-semibold text-foreground">{query ? "No answers match" : "Your album is empty"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {query ? "Try another word." : "Answer the question above, and it will appear here as your first photo."}
          </p>
          {!query && (
            <Link to="/dashboard" className="mt-4 inline-block text-sm font-semibold text-primary hover:underline">
              Go to dashboard
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-12">
          {months.map((m) => (
            <section key={m.key}>
              <div className="mb-5 flex items-center gap-3">
                <h2 className="font-display text-lg font-semibold text-foreground">{m.label}</h2>
                <span className="h-px flex-1 bg-border" />
                <span className="text-xs text-muted-foreground">{m.items.length}</span>
              </div>
              <div className="columns-1 gap-6 sm:columns-2 lg:columns-3 xl:columns-4">
                {m.items.map(({ r, index }) => (
                  <Polaroid key={r.id} r={r} onOpen={() => setOpenIndex(index)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Full view */}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpenIndex(null)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-lg border-0 bg-transparent p-0 shadow-none [&>button]:hidden">
          {open && (
            <div className="relative">
              <div className="rounded-sm bg-[#faf7f2] p-4 pb-6 text-neutral-800 shadow-2xl">
                {open.photo_url ? (
                  <>
                    <img src={open.photo_url} alt="Selfie of the day" className="aspect-square max-h-[45vh] w-full rounded-sm object-cover" />
                    <DialogTitle className="mt-4 px-1 font-display text-lg font-semibold leading-snug text-neutral-900">{open.question}</DialogTitle>
                  </>
                ) : (
                  <div className="flex min-h-[200px] items-center justify-center rounded-sm p-6 text-center" style={{ background: PHOTOS[seed(open.id) % PHOTOS.length] }}>
                    <DialogTitle className="font-display text-xl font-semibold leading-snug text-neutral-900 sm:text-2xl">{open.question}</DialogTitle>
                  </div>
                )}
                {open.audio_url && <audio src={open.audio_url} controls className="mt-3 h-9 w-full" />}
                <DialogDescription asChild>
                  <div className="mini-scroll mt-4 max-h-[40vh] overflow-y-auto whitespace-pre-line px-1 text-[15px] leading-relaxed text-neutral-700" style={{ fontFamily: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive" }}>
                    {open.answer || (open.audio_url ? "Voice answer" : "")}
                  </div>
                </DialogDescription>
                <div className="mt-4 flex items-center justify-between px-1 text-xs text-neutral-500">
                  <span>{format(parseISO(open.date), "EEEE, MMMM d, yyyy")}</span>
                  <button onClick={() => setDeleting(open)} className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-red-50 hover:text-red-600">
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </div>

              <button onClick={() => setOpenIndex(null)} className="absolute -right-2 -top-2 grid h-8 w-8 place-items-center rounded-full bg-card text-foreground shadow-lg" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
              {openIndex! > 0 && (
                <button
                  onClick={() => setOpenIndex((i) => (i ?? 1) - 1)}
                  className="absolute left-0 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-card text-foreground shadow-lg sm:-translate-x-[130%]"
                  aria-label="Newer"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
              {openIndex! < list.length - 1 && (
                <button
                  onClick={() => setOpenIndex((i) => (i ?? 0) + 1)}
                  className="absolute right-0 top-1/2 grid h-10 w-10 -translate-y-1/2 translate-x-1/2 place-items-center rounded-full bg-card text-foreground shadow-lg sm:translate-x-[130%]"
                  aria-label="Older"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this answer?"
        description="It will be removed from your album for good."
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleting) remove(deleting);
          setDeleting(null);
        }}
      />
    </div>
  );
}

function Polaroid({ r, onOpen }: { r: Reflection; onOpen: () => void }) {
  const s = seed(r.id);
  const tilt = ((s % 7) - 3) * 0.6; // -1.8° … 1.8°
  return (
    <button
      onClick={onOpen}
      className="group relative mb-6 block w-full break-inside-avoid text-left transition duration-300 hover:z-10 hover:-translate-y-1"
      style={{ transform: `rotate(${tilt}deg)` }}
    >
      {/* tape */}
      <span aria-hidden className="absolute -top-2.5 left-1/2 z-10 h-5 w-16 -translate-x-1/2 rotate-[-3deg] rounded-[2px] bg-white/55 shadow-sm backdrop-blur-[1px] dark:bg-white/35" />
      <div className="rounded-sm bg-[#faf7f2] p-3 pb-4 shadow-[0_10px_30px_-12px_rgba(0,0,0,.45)] transition group-hover:shadow-[0_20px_40px_-14px_rgba(0,0,0,.55)] group-hover:[transform:rotate(0deg)]">
        {r.photo_url ? (
          <div className="relative">
            <img src={r.photo_url} alt="" loading="lazy" className="aspect-square w-full rounded-[2px] object-cover" />
            {r.audio_url && <VoiceBadge />}
          </div>
        ) : (
          <div className="relative flex aspect-[4/3] items-center justify-center rounded-[2px] p-4 text-center" style={{ background: PHOTOS[s % PHOTOS.length] }}>
            <p className="line-clamp-5 font-display text-[15px] font-semibold leading-snug text-neutral-900">{r.question}</p>
            {r.audio_url && <VoiceBadge />}
          </div>
        )}
        {r.photo_url && <p className="mt-3 line-clamp-2 px-1 text-[13px] font-semibold leading-snug text-neutral-900">{r.question}</p>}
        <p
          className={cn("mt-3 line-clamp-4 whitespace-pre-line px-1 text-sm leading-relaxed text-neutral-700")}
          style={{ fontFamily: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive" }}
        >
          {r.answer || (r.audio_url ? "Voice answer" : "")}
        </p>
        <p className="mt-2 px-1 text-[11px] font-medium text-neutral-500">{format(parseISO(r.date), "MMM d, yyyy")}</p>
      </div>
    </button>
  );
}

function VoiceBadge() {
  return (
    <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[10px] font-semibold text-white backdrop-blur">
      <Mic className="h-3 w-3" /> Voice
    </span>
  );
}
