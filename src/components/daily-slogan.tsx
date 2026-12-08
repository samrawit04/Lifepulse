import { useState } from "react";
import { Pencil, Quote } from "lucide-react";
import { useUserSetting } from "@/hooks/use-user-setting";

type Slogan = { text: string; updated_at: string };
const NO_SLOGAN: Slogan = { text: "", updated_at: "" };
const MAX = 160;

/** The user's own slogan, shown as a soft banner on the dashboard. */
export function DailySlogan() {
  const { value, save, isLoading } = useUserSetting<Slogan>("slogan", NO_SLOGAN);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  if (isLoading) return null;

  const startEdit = () => {
    setDraft(value.text);
    setEditing(true);
  };
  const commit = () => {
    save({ text: draft.trim().replace(/^["“”]+|["“”]+$/g, ""), updated_at: new Date().toISOString() });
    setEditing(false);
  };

  return (
    <section className="slogan-card relative mb-6 overflow-hidden rounded-2xl p-px sm:mb-8">
      <div className="relative flex items-center gap-4 rounded-[15px] bg-card/95 px-5 py-4 sm:px-6">
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-primary/15 blur-3xl" />
        <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-emerald-600 text-primary-foreground shadow-md shadow-primary/30">
          <Quote className="h-4 w-4 fill-current" />
        </span>

        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commit();
            }}
            className="relative flex min-w-0 flex-1 flex-wrap items-center gap-2"
          >
            <input
              autoFocus
              value={draft}
              maxLength={MAX}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
              placeholder="Write the words you want to live by today…"
              className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background/70 px-3 text-[15px] text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20"
              style={{ fontFamily: "Georgia, 'Iowan Old Style', serif" }}
            />
            <button type="submit" className="h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
              Save
            </button>
            <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-xl px-2 text-sm text-muted-foreground hover:text-foreground">
              Cancel
            </button>
          </form>
        ) : value.text ? (
          <button onClick={startEdit} className="group relative min-w-0 flex-1 text-left" title="Change your slogan">
            <span className="block text-[10px] font-bold uppercase tracking-[0.25em] text-primary">My slogan</span>
            <span
              className="mt-0.5 block text-lg leading-snug text-foreground sm:text-xl"
              style={{ fontFamily: "Georgia, 'Iowan Old Style', serif" }}
            >
              {value.text}
            </span>
            <Pencil className="absolute right-0 top-0 h-3.5 w-3.5 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
          </button>
        ) : (
          <button onClick={startEdit} className="relative min-w-0 flex-1 text-left">
            <span className="block text-[10px] font-bold uppercase tracking-[0.25em] text-primary">My slogan</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">Tap to write the words you want to live by.</span>
          </button>
        )}
      </div>
      <style>{`
        .slogan-card { background: linear-gradient(110deg, color-mix(in oklch, var(--primary) 55%, transparent), color-mix(in oklch, oklch(0.8 0.14 85) 45%, transparent), color-mix(in oklch, var(--primary) 20%, transparent)); }
      `}</style>
    </section>
  );
}
