import { useMemo, useRef, useState } from "react";
import { addMinutes, format, isToday, parse } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, CalendarPlus, Loader2, Sparkles, Target, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiClient } from "@/integrations/api/client";
import { useItems } from "@/hooks/use-lifeos";
import { useUserSetting } from "@/hooks/use-user-setting";
import { TASK_ACTIVE_TAG, TASK_CALENDAR_TAG, type Item } from "@/lib/lifeos-types";
import { goalTag, periodKey, type PlanHorizon, type PlanItem } from "@/components/tasks/plan-board";
import { PLANNER_MAX_CHARS, planFromText, type PlannedGoal, type PlannedTask, type Priority } from "@/lib/ai-planner";
import { cn } from "@/lib/utils";

type Step = "write" | "thinking" | "review";
type ReviewGoal = PlannedGoal & { include: boolean };
type ReviewTask = PlannedTask & { include: boolean };

const NO_PLANS: PlanItem[] = [];
const HORIZON_LABEL: Record<PlanHorizon, string> = { day: "Today", week: "This week", month: "This month", year: "This year" };
const EXAMPLE =
  "Finish LifePulse before January, start learning AI, gym 3 times a week, call mom on Sunday, renew insurance by Friday, read 20 pages daily";

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const prettyDate = (d: string) => format(parse(d, "yyyy-MM-dd", new Date()), "EEE, MMM d");

/** "Plan with AI": write or paste plans, review the AI's tasks and goals, then add them. */
export function AiPlannerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const qc = useQueryClient();
  const { data: items = [] } = useItems();
  const { value: plans, save: savePlans } = useUserSetting<PlanItem[]>("plans", NO_PLANS);
  const [step, setStep] = useState<Step>("write");
  const [text, setText] = useState("");
  const [summary, setSummary] = useState("");
  const [goals, setGoals] = useState<ReviewGoal[]>([]);
  const [tasks, setTasks] = useState<ReviewTask[]>([]);
  const [saving, setSaving] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const openTasks = useMemo(
    () => items.filter((i) => i.type === "task" && !i.completed && !i.archived && !i.parent_id),
    [items]
  );

  const reset = () => {
    abortRef.current?.abort();
    setStep("write");
    setGoals([]);
    setTasks([]);
    setSummary("");
  };
  const close = (o: boolean) => {
    if (saving) return;
    if (!o) {
      reset();
      setText("");
    }
    onOpenChange(o);
  };

  const analyze = async () => {
    const input = text.trim();
    if (input.length < 3) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStep("thinking");
    try {
      const res = await planFromText(input, openTasks, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setSummary(res.summary);
      setGoals(res.goals.map((g) => ({ ...g, include: true })));
      // Likely duplicates start unticked
      setTasks(res.tasks.map((t) => ({ ...t, include: !t.duplicateOf })));
      setStep("review");
    } catch (err) {
      if (ctrl.signal.aborted) return;
      toast.error(err instanceof Error ? err.message : "Couldn't make a plan. Please try again.");
      setStep("write");
    }
  };

  const patchGoal = (key: string, change: Partial<ReviewGoal>) =>
    setGoals((gs) => gs.map((g) => (g.key === key ? { ...g, ...change } : g)));
  const patchTask = (key: string, change: Partial<ReviewTask>) =>
    setTasks((ts) => ts.map((t) => (t.key === key ? { ...t, ...change } : t)));

  const chosenGoals = goals.filter((g) => g.include && g.title.trim());
  const chosenTasks = tasks.filter((t) => t.include && t.title.trim());
  const total = chosenGoals.length + chosenTasks.length;

  const addAll = async () => {
    if (!total) return;
    setSaving(true);
    const now = new Date();
    const createdIds: string[] = [];
    const goalIds = new Map<string, string>();
    const newGoals: PlanItem[] = chosenGoals.map((g) => {
      const id = newId();
      goalIds.set(g.key, id);
      return { id, title: g.title.trim(), horizon: g.horizon, period: periodKey(g.horizon, now), done: false, created_at: now.toISOString() };
    });

    try {
      if (newGoals.length) savePlans([...plans, ...newGoals]);

      for (const t of chosenTasks) {
        // A day only → noon that day (safe in every time zone). A time → a calendar time block.
        const start = t.date && t.time ? new Date(`${t.date}T${t.time}:00`) : null;
        const due = t.date ? (start ?? new Date(`${t.date}T12:00:00`)) : null;
        const linkedGoal = t.goalKey ? goalIds.get(t.goalKey) : undefined;
        const tags = [
          ...(linkedGoal ? [goalTag(linkedGoal)] : []),
          ...(due && isToday(due) ? [TASK_ACTIVE_TAG] : []),
          ...(start ? [TASK_CALENDAR_TAG] : []),
        ];
        const created = await apiClient.post<Item>("/api/items", {
          type: "task",
          title: t.title.trim(),
          content: t.notes.trim() || null,
          priority: t.priority,
          due_date: due ? due.toISOString() : null,
          start_at: start ? start.toISOString() : null,
          end_at: start ? addMinutes(start, 30).toISOString() : null,
          completed: false,
          pinned: false,
          tags,
        });
        createdIds.push(created.id);
        for (const sub of t.subtasks.filter((s) => s.trim())) {
          const child = await apiClient.post<Item>("/api/items", {
            type: "task",
            title: sub.trim(),
            parent_id: created.id,
            priority: t.priority,
            completed: false,
          });
          createdIds.push(child.id);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? `Some items couldn't be added: ${err.message}` : "Some items couldn't be added.");
    } finally {
      qc.invalidateQueries({ queryKey: ["items"] });
      setSaving(false);
    }

    const goalIdSet = new Set(newGoals.map((g) => g.id));
    const parts = [
      chosenTasks.length ? `${chosenTasks.length} task${chosenTasks.length === 1 ? "" : "s"}` : "",
      newGoals.length ? `${newGoals.length} goal${newGoals.length === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    toast.success(`Added ${parts.join(" and ")}`, {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: async () => {
          for (const id of [...createdIds].reverse()) {
            await apiClient.delete(`/api/items/${id}`).catch(() => {});
          }
          if (goalIdSet.size) {
            const current = qc.getQueryData<PlanItem[] | null>(["user-setting", "plans"]) ?? [];
            savePlans(current.filter((p) => !goalIdSet.has(p.id)));
          }
          qc.invalidateQueries({ queryKey: ["items"] });
          toast.success("Removed what was added");
        },
      },
    });
    close(false);
  };

  const includedGoals = goals.filter((g) => g.include);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        onOpenAutoFocus={(e) => step !== "write" && e.preventDefault()}
        className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl border-border bg-card p-0"
      >
        <DialogHeader className="shrink-0 border-b border-border/60 px-5 pb-4 pt-5 text-left">
          <DialogTitle className="flex items-center gap-2 font-display text-lg font-semibold">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-primary/15 text-primary">
              <Sparkles className="h-4 w-4" />
            </span>
            Plan with AI
          </DialogTitle>
          <DialogDescription className="text-xs">
            {step === "review"
              ? summary || "Here's what I made. Change anything, untick what you don't want, then add."
              : "Write or paste your plans and thoughts. I'll turn them into tasks and goals for you to review."}
          </DialogDescription>
        </DialogHeader>

        {/* ── Write ── */}
        {step !== "review" && (
          <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
            <div className="relative">
              <Textarea
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, PLANNER_MAX_CHARS))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void analyze();
                  }
                }}
                disabled={step === "thinking"}
                placeholder={`e.g. ${EXAMPLE}`}
                className="min-h-[220px] resize-none pb-7 text-sm leading-relaxed"
              />
              <span className="pointer-events-none absolute bottom-2 right-3 text-[10px] tabular-nums text-muted-foreground">
                {text.length}/{PLANNER_MAX_CHARS}
              </span>
            </div>
            {!text && (
              <button type="button" onClick={() => setText(EXAMPLE)} className="text-xs font-medium text-primary hover:underline">
                Try an example
              </button>
            )}
            <p className="text-[11px] text-muted-foreground">
              Uses 1 of your daily AI messages. Nothing is saved until you review and press Add.
            </p>
          </div>
        )}

        {/* ── Review ── */}
        {step === "review" && (
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {goals.length > 0 && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Target className="h-3.5 w-3.5" /> Goals
                </h3>
                {goals.map((g) => (
                  <div
                    key={g.key}
                    className={cn("flex items-center gap-2.5 rounded-xl border bg-background/40 p-2.5 transition", !g.include && "opacity-50")}
                  >
                    <Checkbox checked={g.include} onCheckedChange={(v) => patchGoal(g.key, { include: v === true })} aria-label="Include goal" />
                    <Input
                      value={g.title}
                      onChange={(e) => patchGoal(g.key, { title: e.target.value })}
                      className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-1.5 text-sm font-medium focus-visible:border-border"
                    />
                    <Select value={g.horizon} onValueChange={(v) => patchGoal(g.key, { horizon: v as PlanHorizon })}>
                      <SelectTrigger className="h-8 w-[118px] shrink-0 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(HORIZON_LABEL) as PlanHorizon[]).map((h) => (
                          <SelectItem key={h} value={h} className="text-xs">
                            {HORIZON_LABEL[h]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </section>
            )}

            {tasks.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tasks</h3>
                {tasks.map((t) => (
                  <div key={t.key} className={cn("space-y-2 rounded-xl border bg-background/40 p-2.5 transition", !t.include && "opacity-50")}>
                    <div className="flex items-start gap-2.5">
                      <Checkbox
                        checked={t.include}
                        onCheckedChange={(v) => patchTask(t.key, { include: v === true })}
                        className="mt-2"
                        aria-label="Include task"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <Input
                          value={t.title}
                          onChange={(e) => patchTask(t.key, { title: e.target.value })}
                          className="h-8 border-transparent bg-transparent px-1.5 text-sm font-medium focus-visible:border-border"
                        />
                        {t.notes && <p className="px-1.5 text-xs text-muted-foreground">{t.notes}</p>}
                        {t.duplicateOf && (
                          <p className="flex items-center gap-1 px-1.5 text-[11px] text-amber-500">
                            <AlertTriangle className="h-3 w-3 shrink-0" /> Looks like "{t.duplicateOf}", which you already have
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pl-7">
                      <Select value={t.priority} onValueChange={(v) => patchTask(t.key, { priority: v as Priority })}>
                        <SelectTrigger className="h-7 w-[92px] text-[11px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="high" className="text-xs">High</SelectItem>
                          <SelectItem value="medium" className="text-xs">Medium</SelectItem>
                          <SelectItem value="low" className="text-xs">Low</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        type="date"
                        value={t.date ?? ""}
                        onChange={(e) => patchTask(t.key, { date: e.target.value || null, time: e.target.value ? t.time : null })}
                        className="h-7 w-[138px] px-2 text-[11px]"
                        aria-label="Date"
                      />
                      {t.date && (
                        <Input
                          type="time"
                          value={t.time ?? ""}
                          onChange={(e) => patchTask(t.key, { time: e.target.value || null })}
                          className="h-7 w-[104px] px-2 text-[11px]"
                          aria-label="Time"
                        />
                      )}
                      {!t.date && t.suggestedDate && (
                        <button
                          type="button"
                          onClick={() => patchTask(t.key, { date: t.suggestedDate, suggestedDate: null })}
                          className="flex h-7 items-center gap-1 rounded-full border border-dashed border-primary/50 px-2.5 text-[11px] font-medium text-primary hover:bg-primary/10"
                          title="Suggested by AI. Tap to use it"
                        >
                          <CalendarPlus className="h-3 w-3" /> {prettyDate(t.suggestedDate)}?
                        </button>
                      )}
                      {includedGoals.length > 0 && (
                        <Select
                          value={t.goalKey && includedGoals.some((g) => g.key === t.goalKey) ? t.goalKey : "none"}
                          onValueChange={(v) => patchTask(t.key, { goalKey: v === "none" ? null : v })}
                        >
                          <SelectTrigger className="h-7 max-w-[180px] text-[11px]">
                            <Target className="mr-1 h-3 w-3 shrink-0" />
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none" className="text-xs">No goal</SelectItem>
                            {includedGoals.map((g) => (
                              <SelectItem key={g.key} value={g.key} className="text-xs">
                                {g.title || "Untitled goal"}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>

                    {t.subtasks.length > 0 && (
                      <ul className="space-y-1 pl-7">
                        {t.subtasks.map((s, i) => (
                          <li key={i} className="group flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
                            <span className="min-w-0 flex-1 truncate">{s}</span>
                            <button
                              type="button"
                              onClick={() => patchTask(t.key, { subtasks: t.subtasks.filter((_, j) => j !== i) })}
                              className="rounded p-0.5 opacity-60 hover:text-destructive hover:opacity-100"
                              aria-label="Remove step"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </section>
            )}
          </div>
        )}

        {/* ── Footer ── */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/60 px-5 py-3">
          {step === "review" ? (
            <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={saving} className="gap-1.5 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" /> Edit text
            </Button>
          ) : (
            <span className="hidden text-[11px] text-muted-foreground sm:inline">Ctrl + Enter to analyze</span>
          )}
          <div className="ml-auto flex items-center gap-2">
            {step === "thinking" && (
              <Button type="button" variant="ghost" size="sm" onClick={reset} className="text-xs">
                Cancel
              </Button>
            )}
            {step === "review" ? (
              <Button type="button" size="sm" onClick={addAll} disabled={!total || saving} className="gap-1.5 text-xs font-semibold">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {total ? `Add ${total} item${total === 1 ? "" : "s"}` : "Nothing selected"}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={analyze}
                disabled={step === "thinking" || text.trim().length < 3}
                className="gap-1.5 text-xs font-semibold"
              >
                {step === "thinking" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {step === "thinking" ? "Making your plan…" : "Make my plan"}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
