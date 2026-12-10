import { useRef, useState } from "react";
import { Pencil, Quote, Smile } from "lucide-react";
import { EmojiPicker } from "@/components/notebook/emoji-picker";
import { useUserSetting } from "@/hooks/use-user-setting";

type Slogan = { text: string; updated_at: string };
const NO_SLOGAN: Slogan = { text: "", updated_at: "" };
const MAX = 160;

/** The user's own slogan, shown as a soft banner on the dashboard. */
export function DailySlogan() {
  const { value, save, isLoading } = useUserSetting<Slogan>("slogan", NO_SLOGAN);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const emojiBtnRef = useRef<HTMLButtonElement>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);

  // Put the emoji where the cursor is
  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    const next = (draft.slice(0, start) + emoji + draft.slice(end)).slice(0, MAX);
    setDraft(next);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = start + emoji.length;
      el?.setSelectionRange(pos, pos);
    });
  };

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
      <div className="relative flex items-center gap-4 rounded-[15px] bg-card/95 px-4 py-4 sm:px-6">
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-primary/15 blur-3xl" />
        <span className={`relative ${editing ? "hidden self-start sm:grid" : "grid"} h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-emerald-600 text-primary-foreground shadow-md shadow-primary/30`}>
          <Quote className="h-4 w-4 fill-current" />
        </span>

        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commit();
            }}
            className="relative flex min-w-0 flex-1 flex-col gap-2.5"
          >
            <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-primary">My slogan</span>
            <div className="relative">
              <textarea
                ref={inputRef}
                autoFocus
                rows={2}
                value={draft}
                maxLength={MAX}
                onChange={(e) => setDraft(e.target.value.replace(/\n/g, " "))}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setEditing(false);
                  // Enter saves; the slogan is a single line
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commit();
                  }
                }}
                placeholder="Write the words you want to live by today… ✨"
                className="block min-h-[104px] w-full resize-none rounded-xl sm:min-h-0 border border-border bg-background/70 px-3.5 py-2.5 pb-6 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20"
                style={{ fontFamily: "Georgia, 'Iowan Old Style', serif" }}
              />
              <span className="pointer-events-none absolute bottom-2 right-3 text-[10px] tabular-nums text-muted-foreground">
                {draft.length}/{MAX}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                ref={emojiBtnRef}
                type="button"
                onClick={() => setEmojiOpen((o) => !o)}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-background/70 text-muted-foreground transition hover:border-primary/50 hover:text-primary"
                aria-label="Add emoji"
                title="Add emoji"
              >
                <Smile className="h-4 w-4" />
              </button>
              {emojiOpen && emojiBtnRef.current && (
                <EmojiPicker anchorEl={emojiBtnRef.current} onSelect={insertEmoji} onClose={() => setEmojiOpen(false)} />
              )}
              <div className="ml-auto flex items-center gap-1">
                <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-xl px-3 text-sm text-muted-foreground hover:text-foreground">
                  Cancel
                </button>
                <button type="submit" className="h-10 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                  Save
                </button>
              </div>
            </div>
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
