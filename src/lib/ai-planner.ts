import { format, isValid, parse } from "date-fns";
import { streamGemini } from "@/lib/gemini";
import type { Item } from "@/lib/lifeos-types";
import type { PlanHorizon } from "@/components/tasks/plan-board";

/** Longest text the planner accepts. */
export const PLANNER_MAX_CHARS = 5000;
/** Most suggestions in one go, so the review stays manageable. */
const MAX_ITEMS = 15;

export type Priority = "low" | "medium" | "high";

export type PlannedGoal = {
  key: string;
  title: string;
  horizon: PlanHorizon;
};

export type PlannedTask = {
  key: string;
  title: string;
  notes: string;
  priority: Priority;
  /** yyyy-MM-dd, only when the user mentioned a date */
  date: string | null;
  /** HH:mm, only when the user mentioned a time */
  time: string | null;
  /** A date the AI thinks makes sense; shown as a chip, not applied */
  suggestedDate: string | null;
  goalKey: string | null;
  subtasks: string[];
  /** Title of an existing open task this probably repeats */
  duplicateOf: string | null;
};

export type PlannerResult = {
  summary: string;
  goals: PlannedGoal[];
  tasks: PlannedTask[];
};

function buildPrompt(now: Date, openTasks: Item[]): string {
  const existing = openTasks
    .slice(0, 60)
    .map((t) => `- ${t.title ?? "Untitled"}${t.due_date ? ` (due ${format(new Date(t.due_date), "yyyy-MM-dd")})` : ""}`)
    .join("\n");
  return `You turn someone's messy plans and thoughts into a clear plan for the LifePulse app.

Today is ${format(now, "EEEE, yyyy-MM-dd")} and the time is ${format(now, "HH:mm")} (the user's local time).
Weeks start on Monday.

Their open tasks right now (do not create these again; if something they wrote matches one, set "duplicate_of" to that task's title):
${existing || "(none)"}

RULES
- A TASK is a concrete action that can be done in one sitting ("Renew car insurance", "Call mom").
- A GOAL is an outcome they are working towards ("Finish the LifePulse app", "Gain 1 kg").
  Pick its horizon: "day" (today), "week" (this week), "month" (this month), "year" (this year).
  Habits ("gym 3 times a week", "read 20 pages daily") become a "week" goal.
- When a goal needs steps, add those steps as tasks with "goal_ref" pointing to the goal. Give 2 to 4 first steps for big or vague goals.
- Use "subtasks" only for small checklist steps inside one task (max 5).
- Dates: set "date" (yyyy-MM-dd) ONLY when the user said or clearly implied a day ("by Friday", "tomorrow", "on the 25th").
  Set "time" (HH:mm, 24h) ONLY when they gave a time. Never invent dates or times.
  If no date was given but one would clearly help, put it in "suggested_date" instead and leave "date" null.
- "priority": "high" for urgent or deadline-driven, "low" for nice-to-have, otherwise "medium".
- "notes": one short helpful line, or "".
- Write titles short, clear and starting with a verb for tasks. Keep the user's language (English, Amharic or a mix).
- At most ${MAX_ITEMS} goals and tasks together. Ignore text that isn't a plan (feelings, venting) unless an action follows from it.
- "summary": one friendly sentence about what you made.

Answer with JSON only, exactly in this shape:
{
  "summary": "string",
  "goals": [{ "ref": "g1", "title": "string", "horizon": "day|week|month|year" }],
  "tasks": [{
    "title": "string", "notes": "string", "priority": "low|medium|high",
    "date": "yyyy-MM-dd or null", "time": "HH:mm or null", "suggested_date": "yyyy-MM-dd or null",
    "goal_ref": "g1 or null", "subtasks": ["string"], "duplicate_of": "string or null"
  }]
}`;
}

const HORIZONS: PlanHorizon[] = ["day", "week", "month", "year"];
const PRIORITIES: Priority[] = ["low", "medium", "high"];

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const validDate = (v: unknown) => {
  const s = str(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && isValid(parse(s, "yyyy-MM-dd", new Date())) ? s : null;
};
const validTime = (v: unknown) => {
  const s = str(v, 5);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null;
};

/** Reads the AI's JSON, tolerating code fences and missing fields. */
export function parsePlannerJson(text: string): PlannerResult {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The AI's answer couldn't be read. Please try again.");
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new Error("The AI's answer couldn't be read. Please try again.");
  }

  const goalsIn = Array.isArray(data.goals) ? data.goals : [];
  const refToKey = new Map<string, string>();
  const goals: PlannedGoal[] = [];
  goalsIn.forEach((g: Record<string, unknown>, i: number) => {
    const title = str(g?.title);
    if (!title) return;
    const key = `g${i}-${Math.random().toString(36).slice(2, 7)}`;
    refToKey.set(str(g?.ref, 20) || `g${i + 1}`, key);
    const horizon = HORIZONS.includes(g?.horizon as PlanHorizon) ? (g.horizon as PlanHorizon) : "week";
    goals.push({ key, title, horizon });
  });

  const tasksIn = Array.isArray(data.tasks) ? data.tasks : [];
  const tasks: PlannedTask[] = [];
  tasksIn.forEach((t: Record<string, unknown>, i: number) => {
    const title = str(t?.title);
    if (!title) return;
    const date = validDate(t?.date);
    tasks.push({
      key: `t${i}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      notes: str(t?.notes, 300),
      priority: PRIORITIES.includes(t?.priority as Priority) ? (t.priority as Priority) : "medium",
      date,
      time: date ? validTime(t?.time) : null,
      suggestedDate: date ? null : validDate(t?.suggested_date),
      goalKey: refToKey.get(str(t?.goal_ref, 20)) ?? null,
      subtasks: (Array.isArray(t?.subtasks) ? t.subtasks : []).map((s: unknown) => str(s)).filter(Boolean).slice(0, 5),
      duplicateOf: str(t?.duplicate_of) || null,
    });
  });

  const total = goals.length + tasks.length;
  if (total === 0) throw new Error("No tasks or goals were found in that text. Try writing what you want to do.");
  return {
    summary: str(data.summary, 300),
    goals: goals.slice(0, MAX_ITEMS),
    tasks: tasks.slice(0, Math.max(0, MAX_ITEMS - Math.min(goals.length, MAX_ITEMS))),
  };
}

/** Sends the text to the AI and returns suggested goals and tasks (nothing is saved). */
export async function planFromText(text: string, openTasks: Item[], signal?: AbortSignal): Promise<PlannerResult> {
  const reply = await streamGemini(
    [{ role: "user", text: text.slice(0, PLANNER_MAX_CHARS) }],
    buildPrompt(new Date(), openTasks),
    () => {},
    signal,
    { extraConfig: { responseMimeType: "application/json", temperature: 0.3 }, firstTokenTimeoutMs: 20000 }
  );
  return parsePlannerJson(reply);
}
