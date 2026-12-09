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

export function useLifeRules() {
  const { value: rules, save, isLoading } = useUserSetting<Rule[]>("life-rules", NO_RULES);
  return { rules, save, isLoading };
}

/** Rules you choose to live by (kept in Notebooks). */
export function LifeRules() {
  const { rules, save, isLoading } = useLifeRules();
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
    <section className="glass-card rounded-2xl border border-border p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold text-foreground">My life rules</h2>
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

/** Floating "pinned paper" with your life rules, for the sticky board. */
export function LifeRulesPanel({
  onClose,
  onDragHandlePointerDown,
  dragging = false,
}: {
  onClose: () => void;
  /** Lets the board move this card around by its top edge */
  onDragHandlePointerDown?: (e: React.PointerEvent) => void;
  dragging?: boolean;
}) {
  const { rules, save, isLoading } = useLifeRules();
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

  return (
    <div
      onDoubleClick={(e) => e.stopPropagation()}
      className={cn(
        "lr-paper pointer-events-auto relative w-[290px] max-w-[calc(100vw-1.5rem)] rounded-[4px] bg-[#fbf7ee] px-5 pb-4 pt-6 text-neutral-800 transition-[transform,box-shadow] duration-150",
        dragging ? "rotate-0 scale-[1.02] shadow-[0_28px_60px_-14px_rgba(0,0,0,.7)]" : "rotate-[0.6deg] shadow-[0_18px_40px_-14px_rgba(0,0,0,.6)]"
      )}
    >
      {/* drag area: the top of the paper */}
      {onDragHandlePointerDown && (
        <div
          onPointerDown={onDragHandlePointerDown}
          className={cn("absolute inset-x-8 top-0 z-10 h-12 touch-none", dragging ? "cursor-grabbing" : "cursor-grab")}
          title="Drag to move"
          aria-label="Drag to move"
        />
      )}
      {/* pin */}
      <span aria-hidden className="absolute -top-2 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full bg-gradient-to-br from-rose-400 to-rose-600 shadow-[0_3px_5px_rgba(0,0,0,.35)] ring-2 ring-white/60" />
      <button onClick={onClose} className="absolute right-2 top-2 z-20 rounded-full p-1 text-neutral-400 transition hover:bg-black/5 hover:text-neutral-700" aria-label="Hide life rules" title="Hide">
        <X className="h-3.5 w-3.5" />
      </button>

      <p className="text-center font-display text-[15px] font-bold uppercase tracking-[0.18em] text-neutral-800">My life rules</p>
      <div className="mx-auto mt-1.5 h-px w-12 bg-neutral-300" />

      {rules.length === 0 ? (
        <p className="mt-4 text-center text-xs text-neutral-500">The promises you keep to yourself. Add your first one below.</p>
      ) : (
        <ol className="mt-3 space-y-1.5">
          {rules.map((r, i) => (
            <li key={r.id} className="group flex items-start gap-2 border-b border-dashed border-neutral-300/70 pb-1.5 last:border-0">
              <span className="mt-[1px] w-4 shrink-0 text-right font-display text-xs font-bold text-emerald-700">{i + 1}.</span>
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
                    onBlur={() => update(r.id)}
                    onKeyDown={(e) => e.key === "Escape" && setEditingId(null)}
                    className="h-6 min-w-0 flex-1 rounded border border-neutral-300 bg-white px-1.5 text-[13px] text-neutral-800 focus:outline-none"
                  />
                </form>
              ) : (
                <>
                  <p
                    onClick={() => {
                      setEditingId(r.id);
                      setEditText(r.text);
                    }}
                    className="min-w-0 flex-1 cursor-text text-[13px] leading-snug"
                    style={{ fontFamily: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive" }}
                  >
                    {r.text}
                  </p>
                  <button
                    onClick={() => save(rules.filter((x) => x.id !== r.id))}
                    className="shrink-0 rounded p-0.5 text-neutral-400 opacity-100 transition hover:text-red-600 sm:opacity-0 sm:group-hover:opacity-100"
                    aria-label="Delete rule"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ol>
      )}

      {rules.length < MAX_RULES && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add(draft);
          }}
          className="mt-3 flex items-center gap-1.5"
        >
          <input
            value={draft}
            maxLength={MAX_LEN}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={rules.length === 0 ? "e.g. Go to church every Sunday" : "Add a rule…"}
            className="h-8 min-w-0 flex-1 rounded-md border border-neutral-300 bg-white/70 px-2 text-xs text-neutral-800 placeholder:text-neutral-400 focus:border-emerald-600/60 focus:outline-none"
          />
          <button type="submit" disabled={!draft.trim()} className="grid h-8 w-8 place-items-center rounded-md bg-emerald-700 text-white disabled:opacity-30" aria-label="Add rule">
            <Plus className="h-4 w-4" />
          </button>
        </form>
      )}
    </div>
  );
}
