import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useUserSetting } from "@/hooks/use-user-setting";
import { cn } from "@/lib/utils";

type Rule = { id: string; text: string; created_at: string };
const NO_RULES: Rule[] = [];
const MAX_RULES = 12;
const MAX_LEN = 120;

const IDEAS = [
  "Wake up at 6:00 every day",
  "Go to church every Sunday",
  "No phone for the first hour of the day",
  "Pray before I start work",
  "Drink water before coffee",
  "Call my family every week",
];

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now() + Math.random()));

/** Rules you choose to live by, always visible on the dashboard. */
export function LifeRules() {
  const { value: rules, save, isLoading } = useUserSetting<Rule[]>("life-rules", NO_RULES);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  if (isLoading) return null;

  const add = (text: string) => {
    const t = text.trim();
    if (!t || rules.length >= MAX_RULES) return;
    save([...rules, { id: newId(), text: t, created_at: new Date().toISOString() }]);
    setDraft("");
  };
  const update = (id: string) => {
    const t = editText.trim();
    if (t) save(rules.map((r) => (r.id === id ? { ...r, text: t } : r)));
    setEditingId(null);
  };
  const remove = (id: string) => save(rules.filter((r) => r.id !== id));

  const addForm = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        add(draft);
      }}
      className="flex items-center gap-2"
    >
      <input
        autoFocus={rules.length > 0}
        value={draft}
        maxLength={MAX_LEN}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setAdding(false);
            setDraft("");
          }
        }}
        placeholder="e.g. Go to church every Sunday"
        className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background/70 px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20"
      />
      <button type="submit" disabled={!draft.trim()} className="h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-40">
        Add
      </button>
      <button
        type="button"
        onClick={() => {
          setAdding(false);
          setDraft("");
        }}
        className="grid h-10 w-10 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label="Done adding"
      >
        <X className="h-4 w-4" />
      </button>
    </form>
  );

  return (
    <section className="glass-card mb-6 rounded-2xl border border-border p-5 sm:mb-8 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold text-foreground">My life rules</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {rules.length === 0 ? "The promises you keep to yourself, always in sight." : "The promises you keep to yourself."}
          </p>
        </div>
        {rules.length > 0 && !adding && rules.length < MAX_RULES && (
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
          >
            <Plus className="h-3.5 w-3.5" /> Add rule
          </button>
        )}
      </div>

      {rules.length === 0 ? (
        <div className="space-y-3">
          {addForm}
          <div className="flex flex-wrap gap-2">
            {IDEAS.map((idea) => (
              <button
                key={idea}
                onClick={() => add(idea)}
                className="rounded-full border border-dashed border-border px-3 py-1.5 text-xs text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
              >
                + {idea}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {rules.map((r, i) => (
              <li key={r.id} className="group flex items-start gap-3 rounded-xl border border-border bg-background/50 px-3.5 py-3 transition hover:border-primary/40">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/15 font-display text-xs font-bold text-primary">{i + 1}</span>
                {editingId === r.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      update(r.id);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-1"
                  >
                    <input
                      autoFocus
                      value={editText}
                      maxLength={MAX_LEN}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => e.key === "Escape" && setEditingId(null)}
                      className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm text-foreground focus:border-primary/50 focus:outline-none"
                    />
                    <button type="submit" className="rounded-md p-1 text-primary hover:bg-primary/10" aria-label="Save rule">
                      <Check className="h-4 w-4" />
                    </button>
                  </form>
                ) : (
                  <>
                    <p className="min-w-0 flex-1 pt-0.5 text-sm font-medium leading-snug text-foreground">{r.text}</p>
                    <div className={cn("flex shrink-0 items-center gap-0.5 transition sm:opacity-0 sm:group-hover:opacity-100")}>
                      <button
                        onClick={() => {
                          setEditingId(r.id);
                          setEditText(r.text);
                        }}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label="Edit rule"
                        title="Edit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => remove(r.id)} className="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label="Delete rule" title="Delete">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>
          {adding && <div className="mt-3">{addForm}</div>}
        </>
      )}
    </section>
  );
}
