import { useMemo, useState } from "react";
import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  endOfWeek,
  format,
  isSameDay,
  startOfWeek,
} from "date-fns";
import { ArrowRightToLine, Check, ChevronLeft, ChevronRight, ListChecks, ListPlus, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useUserSetting } from "@/hooks/use-user-setting";
import { useCreateItem, useItems, useUpdateItem } from "@/hooks/use-lifeos";
import { TASK_ACTIVE_TAG, type Item } from "@/lib/lifeos-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

export type PlanHorizon = "day" | "week" | "month" | "year";

export type PlanItem = {
  id: string;
  title: string;
  horizon: PlanHorizon;
  period: string;
  done: boolean;
  created_at: string;
};

const WEEK_OPTS = { weekStartsOn: 1 as const };
const HORIZONS: PlanHorizon[] = ["day", "week", "month", "year"];

/** Tasks made from a goal carry this tag so the goal can show their progress. */
export const goalTag = (goalId: string) => `goal:${goalId}`;

/** Light colour per column. */
const TONES: Record<PlanHorizon, { box: string; title: string; bar: string; track: string; drop: string; accent: string }> = {
  day: {
    box: "border-sky-300/30 bg-sky-300/[0.12] [.light_&]:border-sky-300/40 [.light_&]:bg-sky-100/60",
    title: "text-sky-200 [.light_&]:text-sky-700",
    bar: "bg-sky-400",
    track: "bg-sky-300/15 [.light_&]:bg-sky-200/70",
    drop: "ring-2 ring-sky-300/60",
    accent: "text-sky-200 [.light_&]:text-sky-700",
  },
  week: {
    box: "border-emerald-300/30 bg-emerald-300/[0.12] [.light_&]:border-emerald-300/40 [.light_&]:bg-emerald-100/60",
    title: "text-emerald-200 [.light_&]:text-emerald-700",
    bar: "bg-emerald-400",
    track: "bg-emerald-300/15 [.light_&]:bg-emerald-200/70",
    drop: "ring-2 ring-emerald-300/60",
    accent: "text-emerald-200 [.light_&]:text-emerald-700",
  },
  month: {
    box: "border-amber-300/30 bg-amber-300/[0.12] [.light_&]:border-amber-300/40 [.light_&]:bg-amber-100/60",
    title: "text-amber-200 [.light_&]:text-amber-700",
    bar: "bg-amber-400",
    track: "bg-amber-300/15 [.light_&]:bg-amber-200/70",
    drop: "ring-2 ring-amber-300/60",
    accent: "text-amber-200 [.light_&]:text-amber-700",
  },
  year: {
    box: "border-violet-300/30 bg-violet-300/[0.12] [.light_&]:border-violet-300/40 [.light_&]:bg-violet-100/60",
    title: "text-violet-200 [.light_&]:text-violet-700",
    bar: "bg-violet-400",
    track: "bg-violet-300/15 [.light_&]:bg-violet-200/70",
    drop: "ring-2 ring-violet-300/60",
    accent: "text-violet-200 [.light_&]:text-violet-700",
  },
};

export function periodKey(horizon: PlanHorizon, date: Date): string {
  switch (horizon) {
    case "day":
      return format(date, "yyyy-MM-dd");
    case "week":
      return format(startOfWeek(date, WEEK_OPTS), "yyyy-MM-dd");
    case "month":
      return format(date, "yyyy-MM");
    case "year":
      return format(date, "yyyy");
  }
}

function shift(horizon: PlanHorizon, date: Date, n: number): Date {
  switch (horizon) {
    case "day":
      return addDays(date, n);
    case "week":
      return addWeeks(date, n);
    case "month":
      return addMonths(date, n);
    case "year":
      return addYears(date, n);
  }
}

function columnTitle(horizon: PlanHorizon, anchor: Date, today: Date): string {
  const current = periodKey(horizon, anchor) === periodKey(horizon, today);
  switch (horizon) {
    case "day":
      return current ? "Today" : format(anchor, "EEEE");
    case "week":
      return current ? "This week" : "Week";
    case "month":
      return current ? "This month" : "Month";
    case "year":
      return current ? "This year" : "Year";
  }
}

function periodLabel(horizon: PlanHorizon, anchor: Date): string {
  switch (horizon) {
    case "day":
      return format(anchor, "MMM d, yyyy");
    case "week": {
      const s = startOfWeek(anchor, WEEK_OPTS);
      const e = endOfWeek(anchor, WEEK_OPTS);
      return `${format(s, "MMM d")} – ${format(e, s.getMonth() === e.getMonth() ? "d" : "MMM d")}`;
    }
    case "month":
      return format(anchor, "MMMM yyyy");
    case "year":
      return format(anchor, "yyyy");
  }
}

const PREV_NAME: Record<PlanHorizon, string> = {
  day: "yesterday",
  week: "last week",
  month: "last month",
  year: "last year",
};

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function PlanBoard() {
  const { value: plans, save, isLoading } = useUserSetting<PlanItem[]>("plans", []);
  const createItem = useCreateItem();
  const updateItem = useUpdateItem();
  const { data: allItems = [] } = useItems();
  const today = useMemo(() => new Date(), []);
  const [anchor, setAnchor] = useState<Date>(today);
  const [step, setStep] = useState<PlanHorizon>("day");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<PlanHorizon | null>(null);

  // Tasks linked to each goal, oldest first.
  const tasksByGoal = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const i of allItems) {
      if (i.type !== "task" || i.archived) continue;
      for (const t of i.tags ?? []) {
        if (!t.startsWith("goal:")) continue;
        const id = t.slice(5);
        const list = map.get(id) ?? [];
        list.push(i);
        map.set(id, list);
      }
    }
    for (const list of map.values()) list.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    return map;
  }, [allItems]);

  const keys = useMemo(
    () => Object.fromEntries(HORIZONS.map((h) => [h, periodKey(h, anchor)])) as Record<PlanHorizon, string>,
    [anchor]
  );

  const itemsFor = (h: PlanHorizon) =>
    plans
      .filter((p) => p.horizon === h && p.period === keys[h])
      .sort((a, b) => Number(a.done) - Number(b.done) || (a.created_at < b.created_at ? -1 : 1));

  const leftoversFor = (h: PlanHorizon) => {
    const prev = periodKey(h, shift(h, anchor, -1));
    return plans.filter((p) => p.horizon === h && p.period === prev && !p.done);
  };

  const add = (h: PlanHorizon, title: string) => {
    save([
      ...plans,
      { id: newId(), title, horizon: h, period: keys[h], done: false, created_at: new Date().toISOString() },
    ]);
  };
  const patch = (id: string, change: Partial<PlanItem>) =>
    save(plans.map((p) => (p.id === id ? { ...p, ...change } : p)));
  const remove = (id: string) => save(plans.filter((p) => p.id !== id));

  const carryOver = (h: PlanHorizon) => {
    const ids = new Set(leftoversFor(h).map((p) => p.id));
    if (!ids.size) return;
    save(plans.map((p) => (ids.has(p.id) ? { ...p, period: keys[h] } : p)));
    toast.success(`Moved ${ids.size} unfinished ${ids.size === 1 ? "item" : "items"} here`);
  };

  const addTask = (p: PlanItem, title: string) => {
    const isToday = p.horizon === "day" && p.period === periodKey("day", today);
    createItem.mutate(
      {
        type: "task",
        title,
        priority: "medium",
        due_date: p.horizon === "day" ? new Date(`${p.period}T12:00:00`).toISOString() : null,
        pinned: false,
        completed: false,
        tags: [goalTag(p.id), ...(isToday ? [TASK_ACTIVE_TAG] : [])],
      },
      { onSuccess: () => toast.success("Task added") }
    );
  };

  const toggleTask = (t: Item) => updateItem.mutate({ id: t.id, patch: { completed: !t.completed } });

  const onDrop = (h: PlanHorizon) => {
    setDropTarget(null);
    if (!dragId) return;
    const item = plans.find((p) => p.id === dragId);
    setDragId(null);
    if (!item || (item.horizon === h && item.period === keys[h])) return;
    patch(item.id, { horizon: h, period: keys[h] });
  };

  const isCurrent = isSameDay(anchor, today);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border bg-card p-1 shadow-soft">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label="Previous"
            onClick={() => setAnchor((d) => shift(step, d, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={cn("h-8 px-3 text-xs font-medium", isCurrent && "text-lagoon")}
            onClick={() => setAnchor(today)}
          >
            Today
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label="Next"
            onClick={() => setAnchor((d) => shift(step, d, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex items-center gap-1 rounded-xl border bg-card p-1 text-xs shadow-soft">
          {HORIZONS.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setStep(h)}
              className={cn(
                "rounded-lg px-2.5 py-1.5 font-medium capitalize text-muted-foreground transition-colors",
                step === h && "bg-lagoon text-cream"
              )}
            >
              {h}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {isCurrent ? "Viewing now" : `Viewing ${format(anchor, "EEE, MMM d, yyyy")}`}
        </p>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
          {HORIZONS.map((h) => (
            <div key={h} className="h-72 rounded-2xl border bg-card animate-skeleton" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2 xl:grid-cols-4">
          {HORIZONS.map((h) => (
            <PlanColumn
              key={h}
              tone={TONES[h]}
              tasksByGoal={tasksByGoal}
              title={columnTitle(h, anchor, today)}
              label={periodLabel(h, anchor)}
              items={itemsFor(h)}
              leftovers={leftoversFor(h).length}
              prevName={keys[h] === periodKey(h, today) ? PREV_NAME[h] : `the previous ${h}`}
              isDropTarget={dropTarget === h}
              onDragOver={() => setDropTarget(h)}
              onDragLeave={() => setDropTarget((t) => (t === h ? null : t))}
              onDrop={() => onDrop(h)}
              onDragStart={setDragId}
              onAdd={(t) => add(h, t)}
              onToggle={(p) => patch(p.id, { done: !p.done })}
              onRename={(p, t) => patch(p.id, { title: t })}
              onDelete={(p) => remove(p.id)}
              onAddTask={addTask}
              onToggleTask={toggleTask}
              onCarryOver={() => carryOver(h)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PlanColumn(props: {
  tone: (typeof TONES)[PlanHorizon];
  tasksByGoal: Map<string, Item[]>;
  title: string;
  label: string;
  items: PlanItem[];
  leftovers: number;
  prevName: string;
  isDropTarget: boolean;
  onDragOver: () => void;
  onDragLeave: () => void;
  onDrop: () => void;
  onDragStart: (id: string) => void;
  onAdd: (title: string) => void;
  onToggle: (p: PlanItem) => void;
  onRename: (p: PlanItem, title: string) => void;
  onDelete: (p: PlanItem) => void;
  onAddTask: (p: PlanItem, title: string) => void;
  onToggleTask: (t: Item) => void;
  onCarryOver: () => void;
}) {
  const [draft, setDraft] = useState("");
  const done = props.items.filter((p) => p.done).length;
  const total = props.items.length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = draft.trim();
    if (!t) return;
    props.onAdd(t);
    setDraft("");
  };

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        props.onDragOver();
      }}
      onDragLeave={props.onDragLeave}
      onDrop={(e) => {
        e.preventDefault();
        props.onDrop();
      }}
      className={cn(
        "flex flex-col rounded-2xl border p-4 transition-shadow",
        props.tone.box,
        props.isDropTarget && props.tone.drop
      )}
    >
      <header className="mb-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className={cn("font-display text-lg", props.tone.title)}>{props.title}</h2>
          <span className="text-xs text-muted-foreground">
            {total ? `${done} of ${total} done` : "Nothing yet"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">{props.label}</p>
        <div className={cn("mt-2 h-1.5 overflow-hidden rounded-full", props.tone.track)}>
          <div className={cn("h-full rounded-full transition-all", props.tone.bar)} style={{ width: `${pct}%` }} />
        </div>
      </header>

      {props.leftovers > 0 && (
        <button
          type="button"
          onClick={props.onCarryOver}
          className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-dashed border-current/20 bg-card/50 px-3 py-2 text-left text-xs text-muted-foreground hover:text-foreground"
        >
          <span>
            {props.leftovers} unfinished from {props.prevName}
          </span>
          <span className={cn("flex shrink-0 items-center gap-1 whitespace-nowrap font-medium", props.tone.accent)}>
            <ArrowRightToLine className="h-3.5 w-3.5" /> Move here
          </span>
        </button>
      )}

      <ul className="space-y-2">
        {props.items.map((p) => (
          <PlanRow
            key={p.id}
            item={p}
            tone={props.tone}
            tasks={props.tasksByGoal.get(p.id) ?? []}
            onAddTask={(t) => props.onAddTask(p, t)}
            onToggleTask={props.onToggleTask}
            onDragStart={() => props.onDragStart(p.id)}
            onToggle={() => props.onToggle(p)}
            onRename={(t) => props.onRename(p, t)}
            onDelete={() => props.onDelete(p)}
          />
        ))}
      </ul>

      <form onSubmit={submit} className="mt-3 flex items-center gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a goal"
          className="h-9 bg-card/70 text-sm"
        />
        <Button type="submit" size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label="Add">
          <Plus className="h-4 w-4" />
        </Button>
      </form>
    </section>
  );
}

function PlanRow(props: {
  item: PlanItem;
  tone: (typeof TONES)[PlanHorizon];
  tasks: Item[];
  onAddTask: (title: string) => void;
  onToggleTask: (t: Item) => void;
  onDragStart: () => void;
  onToggle: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const { item, tasks } = props;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(item.title);
  const [adding, setAdding] = useState(false);
  const [taskDraft, setTaskDraft] = useState("");
  const doneTasks = tasks.filter((t) => t.completed).length;

  const commit = () => {
    const t = value.trim();
    if (t && t !== item.title) props.onRename(t);
    setEditing(false);
  };

  const submitTask = (e: React.FormEvent) => {
    e.preventDefault();
    const t = taskDraft.trim();
    if (!t) return;
    props.onAddTask(t);
    setTaskDraft("");
  };

  return (
    <li
      draggable={!editing && !adding}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        props.onDragStart();
      }}
      className="group relative rounded-xl border bg-card px-3 py-2.5 shadow-sm"
    >
      <div className="flex items-start gap-2.5">
        <Checkbox checked={item.done} onCheckedChange={props.onToggle} className="mt-0.5" aria-label="Done" />
        {editing ? (
          <form
            className="flex flex-1 items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              commit();
            }}
          >
            <Input
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setValue(item.title);
                  setEditing(false);
                }
              }}
              className="h-7 text-sm"
            />
            <Button type="submit" size="icon" variant="ghost" className="h-7 w-7" aria-label="Save">
              <Check className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              aria-label="Cancel"
              onClick={() => {
                setValue(item.title);
                setEditing(false);
              }}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </form>
        ) : (
          <>
            <div className="min-w-0 flex-1">
              <span
                className={cn(
                  "block break-words text-sm leading-snug",
                  item.done && "text-muted-foreground line-through"
                )}
              >
                {item.title}
              </span>
              {tasks.length > 0 && (
                <span className={cn("mt-1 flex items-center gap-1 whitespace-nowrap text-[11px]", props.tone.accent)}>
                  <ListChecks className="h-3 w-3 shrink-0" />
                  <span>{`${doneTasks} of ${tasks.length} tasks done`}</span>
                </span>
              )}
            </div>
            {/* On wider screens the buttons float over the row on hover, so they don't squeeze the text */}
            <div className="flex shrink-0 items-center gap-0.5 sm:pointer-events-none sm:absolute sm:right-2 sm:top-1.5 sm:rounded-lg sm:border sm:bg-card sm:p-0.5 sm:opacity-0 sm:shadow-md sm:transition-opacity sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:focus-within:pointer-events-auto sm:focus-within:opacity-100">
              <button
                type="button"
                title="Break into tasks"
                onClick={() => setAdding((a) => !a)}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ListPlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Edit"
                onClick={() => {
                  setValue(item.title);
                  setEditing(true);
                }}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Delete"
                onClick={props.onDelete}
                className="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </div>

      {(tasks.length > 0 || adding) && (
        <div className="mt-2 space-y-1.5 border-t border-border/50 pl-6 pt-2">
          {tasks.map((t) => (
            <label key={t.id} className="flex cursor-pointer items-start gap-2 text-xs">
              <Checkbox
                checked={t.completed}
                onCheckedChange={() => props.onToggleTask(t)}
                className="mt-px h-3.5 w-3.5"
                aria-label="Task done"
              />
              <span className={cn("break-words", t.completed && "text-muted-foreground line-through")}>{t.title}</span>
            </label>
          ))}
          {adding && (
            <form onSubmit={submitTask} className="flex items-center gap-1">
              <Input
                autoFocus
                value={taskDraft}
                onChange={(e) => setTaskDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setAdding(false);
                }}
                placeholder="Add a task for this goal"
                className="h-7 text-xs"
              />
              <Button type="submit" size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label="Add task">
                <Plus className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7 shrink-0"
                aria-label="Close"
                onClick={() => setAdding(false)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </form>
          )}
        </div>
      )}
    </li>
  );
}
