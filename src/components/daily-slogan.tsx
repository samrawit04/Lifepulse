import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { useUserSetting } from "@/hooks/use-user-setting";

type Slogan = { text: string; updated_at: string };
const NO_SLOGAN: Slogan = { text: "", updated_at: "" };
const MAX = 160;

/** The user's own quote / slogan, shown under the greeting. */
export function DailySlogan() {
  const { value, save, isLoading } = useUserSetting<Slogan>("slogan", NO_SLOGAN);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  if (isLoading) return <div className="mt-2 h-6" />;

  const startEdit = () => {
    setDraft(value.text);
    setEditing(true);
  };
  const commit = () => {
    const text = draft.trim().replace(/^["“”]+|["“”]+$/g, "");
    save({ text, updated_at: new Date().toISOString() });
    setEditing(false);
  };

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          commit();
        }}
        className="mt-3 flex max-w-xl flex-wrap items-center gap-2"
      >
        <input
          autoFocus
          value={draft}
          maxLength={MAX}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
          placeholder="e.g. Build a better life, don't prove you deserve one."
          className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-card/70 px-3 text-sm italic text-foreground placeholder:not-italic placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        <button type="submit" className="h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
          Save
        </button>
        <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-xl px-3 text-sm text-muted-foreground hover:text-foreground">
          Cancel
        </button>
      </form>
    );
  }

  if (!value.text) {
    return (
      <button onClick={startEdit} className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-primary">
        <Plus className="h-4 w-4" /> Add your slogan for today
      </button>
    );
  }

  return (
    <button onClick={startEdit} className="group mt-2 flex max-w-2xl items-start gap-2 text-left" title="Change your slogan">
      <span className="font-display text-base italic leading-snug text-muted-foreground sm:text-lg">
        <span className="text-primary">“</span>
        {value.text}
        <span className="text-primary">”</span>
      </span>
      <Pencil className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
    </button>
  );
}
