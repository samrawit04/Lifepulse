import { differenceInCalendarDays, format, startOfDay, subDays } from "date-fns";
import { apiClient } from "@/integrations/api/client";
import type { Item, Expense } from "@/lib/lifeos-types";
import { notebookPlainText } from "@/lib/notebook-content";


export type ChatMessage = {
  role: "user" | "model";
  text: string;
};

/** Sent when the user taps "Review my week". */
export const WEEKLY_REVIEW_PROMPT =
  "Please review my last 7 days using the weekly routine data you have. " +
  "Tell me: 1) what went well, 2) patterns you notice in how I plan and spend my time and money " +
  "(busy vs. empty days, morning vs. evening work, overdue tasks, spending spikes), " +
  "3) what's slipping, and 4) three concrete, realistic suggestions for next week. " +
  "Be honest but kind, and keep it short and specific to my data.";

// ─── Weekly routine digest ───────────────────────────────────────────────────

function dayKey(d: Date) {
  return format(d, "yyyy-MM-dd");
}

/**
 * A compact, factual summary of the user's last 7 days (and how it compares to
 * the week before), so the assistant can analyse their routine.
 */
export function buildWeeklyDigest(items: Item[], expenses: Expense[], now = new Date()): string {
  const today = startOfDay(now);
  const weekStart = subDays(today, 6);
  const prevStart = subDays(today, 13);
  const inWeek = (iso: string | null | undefined) => {
    if (!iso) return false;
    const d = new Date(iso);
    return d >= weekStart && d <= now;
  };
  const inPrevWeek = (iso: string | null | undefined) => {
    if (!iso) return false;
    const d = new Date(iso);
    return d >= prevStart && d < weekStart;
  };

  const tasks = items.filter((i) => i.type === "task" && !i.archived);
  // Completion time isn't stored separately; the last update of a completed task is a close proxy.
  const completedThisWeek = tasks.filter((t) => t.completed && inWeek(t.updated_at));
  const completedPrevWeek = tasks.filter((t) => t.completed && inPrevWeek(t.updated_at));
  const createdThisWeek = tasks.filter((t) => inWeek(t.created_at));
  const dueThisWeek = tasks.filter((t) => inWeek(t.due_date));
  const dueDoneThisWeek = dueThisWeek.filter((t) => t.completed);
  const overdue = tasks.filter((t) => !t.completed && t.due_date && new Date(t.due_date) < today);
  const pinnedOpen = tasks.filter((t) => t.pinned && !t.completed);

  const days = Array.from({ length: 7 }, (_, i) => subDays(today, 6 - i));
  const perDay = days.map((d) => {
    const k = dayKey(d);
    const done = completedThisWeek.filter((t) => dayKey(new Date(t.updated_at)) === k).length;
    const scheduled = tasks.filter((t) => t.start_at && dayKey(new Date(t.start_at)) === k);
    const events = items.filter((i) => i.type === "event" && !i.archived && i.event_date && dayKey(new Date(i.event_date)) === k);
    const spent = expenses.filter((e) => dayKey(new Date(e.occurred_at)) === k).reduce((s, e) => s + Number(e.amount), 0);
    const scheduledMinutes = scheduled.reduce((s, t) => {
      if (!t.start_at || !t.end_at) return s;
      return s + Math.max(0, (new Date(t.end_at).getTime() - new Date(t.start_at).getTime()) / 60000);
    }, 0);
    return {
      label: format(d, "EEE MMM d"),
      done,
      scheduled: scheduled.length,
      scheduledHours: Math.round((scheduledMinutes / 60) * 10) / 10,
      events: events.length,
      spent,
    };
  });

  // When does the user schedule work?
  const slots = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  for (const t of tasks) {
    if (!t.start_at || !inWeek(t.start_at)) continue;
    const h = new Date(t.start_at).getHours();
    if (h >= 5 && h < 12) slots.morning++;
    else if (h < 17 && h >= 12) slots.afternoon++;
    else if (h < 22 && h >= 17) slots.evening++;
    else slots.night++;
  }

  const spendWeek = expenses.filter((e) => inWeek(e.occurred_at));
  const spendPrev = expenses.filter((e) => inPrevWeek(e.occurred_at));
  const sum = (list: Expense[]) => list.reduce((s, e) => s + Number(e.amount), 0);
  const byCat: Record<string, number> = {};
  for (const e of spendWeek) byCat[e.category] = (byCat[e.category] ?? 0) + Number(e.amount);

  const pagesEdited = items.filter((i) => i.type === "notebook_page" && !i.archived && inWeek(i.updated_at)).length;
  const notesCreated = items.filter((i) => i.type === "sticky" && inWeek(i.created_at)).length;

  const lines: string[] = [];
  lines.push(`Period: ${format(weekStart, "EEE MMM d")} – ${format(today, "EEE MMM d")} (compared with the 7 days before).`);
  lines.push(
    `Tasks: ${completedThisWeek.length} completed (previous week ${completedPrevWeek.length}), ${createdThisWeek.length} created, ` +
      `${dueDoneThisWeek.length}/${dueThisWeek.length} of tasks due this week done, ${overdue.length} overdue now, ${pinnedOpen.length} pinned as urgent and still open.`
  );
  if (overdue.length) {
    lines.push(
      `Overdue: ${overdue
        .slice(0, 6)
        .map((t) => `"${t.title ?? "Untitled"}" (${differenceInCalendarDays(today, new Date(t.due_date!))}d late)`)
        .join(", ")}.`
    );
  }
  lines.push("Day by day:");
  for (const d of perDay) {
    lines.push(
      `- ${d.label}: ${d.done} tasks done, ${d.scheduled} time-blocked tasks (${d.scheduledHours}h), ${d.events} events, spent ${Math.round(d.spent)}`
    );
  }
  lines.push(
    `Time-blocked tasks start: morning ${slots.morning}, afternoon ${slots.afternoon}, evening ${slots.evening}, late night ${slots.night}.`
  );
  lines.push(
    `Spending: ${Math.round(sum(spendWeek))} this week vs ${Math.round(sum(spendPrev))} the week before. By category: ${
      Object.entries(byCat)
        .sort((a, b) => b[1] - a[1])
        .map(([c, v]) => `${c} ${Math.round(v)}`)
        .join(", ") || "none"
    }.`
  );
  lines.push(`Notebook pages edited: ${pagesEdited}. Sticky notes added: ${notesCreated}.`);
  return lines.join("\n");
}

// ─── System prompt ───────────────────────────────────────────────────────────

export function buildSystemPrompt(items: Item[], expenses: Expense[], memory: ChatMessage[] = []): string {
  const now = new Date();
  const active = items.filter((i) => !i.archived);

  // Keep the prompt small: a shorter prompt means the first words arrive sooner.
  const rank = (t: Item) => (t.pinned ? 0 : 1) * 1e13 + (t.due_date ? new Date(t.due_date).getTime() : 9e12);
  const tasks =
    active
      .filter((i) => i.type === "task" && !i.completed)
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 20)
      .map(
        (t) =>
          `- ${t.title ?? "Untitled"}${t.due_date ? ` (due ${t.due_date.slice(0, 10)})` : ""}${
            t.start_at ? ` [${format(new Date(t.start_at), "HH:mm")}${t.end_at ? `–${format(new Date(t.end_at), "HH:mm")}` : ""}]` : ""
          }${t.priority ? ` [${t.priority} priority]` : ""}${t.pinned ? " [pinned/urgent]" : ""}${t.parent_id ? " (sub-task)" : ""}`
      )
      .join("\n") || "No open tasks.";

  const events =
    active
      .filter((i) => i.type === "event" && i.event_date && new Date(i.event_date) >= now)
      .sort((a, b) => (a.event_date! < b.event_date! ? -1 : 1))
      .slice(0, 6)
      .map((e) => `- ${e.title ?? "Untitled"} on ${format(new Date(e.event_date!), "EEE MMM d, HH:mm")}`)
      .join("\n") || "No upcoming events.";

  const notes =
    active
      .filter((i) => i.type === "sticky")
      .slice(0, 5)
      .map((n) => `- ${n.title ? `[${n.title}] ` : ""}${(n.content ?? "").slice(0, 100)}`)
      .join("\n") || "No sticky notes.";

  const notebooks =
    active
      .filter((i) => i.type === "notebook_page")
      .slice(0, 3)
      .map((p) => `- ${p.title ?? "Untitled"}: ${notebookPlainText(p.content).slice(0, 120)}`)
      .join("\n") || "No notebook pages.";

  const memoryText = memory.length
    ? memory.slice(-12).map((m) => `- ${m.role === "user" ? "User" : "You"}: ${m.text.replace(/\s+/g, " ").slice(0, 200)}`).join("\n")
    : "No earlier conversations yet.";

  return `You are a warm, empathetic, and insightful life assistant built into LifePulse — a personal productivity app. Today is ${format(now, "EEEE, MMMM d, yyyy, HH:mm")}.

You have access to the user's personal data and remember your earlier conversations with them. Use both naturally to give personalized advice. Reference specific tasks, events, routines or spending patterns when relevant — but don't dump data; weave it in conversationally.

You can help with anything: planning, routines, productivity, budgeting, emotional support, relationships, career, goals, or just a friendly chat.

Be warm, concise and human. Use short paragraphs; use Markdown lists or bold only when it genuinely helps. Speak like a brilliant friend, not a corporate assistant.

--- WHAT YOU REMEMBER FROM RECENT CONVERSATIONS (oldest first) ---
${memoryText}

--- USER'S WEEKLY ROUTINE (last 7 days) ---
${buildWeeklyDigest(items, expenses, now)}

--- USER'S CURRENT DATA ---

Open tasks:
${tasks}

Upcoming events:
${events}

Sticky notes (recent):
${notes}

Notebook pages (recent):
${notebooks}

---

Remember: you know the user's life. Make them feel heard, understood and supported.`;
}

// ─── Gemini call ─────────────────────────────────────────────────────────────

/** Tried in order. Google retires old names (2.0 Flash is gone), so newer ones come first. */
const MODELS = [
  "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
];

/**
 * Ways to make a model answer without a long "thinking" pause. Models differ in
 * which setting they accept (older ones: thinkingBudget, newer ones: thinkingLevel),
 * so we try them in order and remember what worked for each model.
 */
const THINKING_OPTIONS: (Record<string, unknown> | null)[] = [
  { thinkingConfig: { thinkingLevel: "minimal" } }, // Gemini 3: fastest start
  { thinkingConfig: { thinkingBudget: 0 } }, // Gemini 2.5
  { thinkingConfig: { thinkingLevel: "low" } },
  null, // no setting at all
];
const workingThinkingOption = new Map<string, number>();
/** Only the latest turns are sent; older context comes from the memory section of the prompt. */
const MAX_TURNS_SENT = 14;
/** If a model hasn't started answering by then, move on to the next one. */
const FIRST_TOKEN_TIMEOUT_MS = 8000;

class RetryNextModel extends Error {}
/** The free-tier limit was hit: worth telling the user even if another model fails differently. */
class QuotaReached extends RetryNextModel {}

const QUOTA_MESSAGE =
  "Gemini's free-tier limit was reached. Please wait a minute and try again, or use a fresh key from https://aistudio.google.com/app/apikey.";

/** "Model not found", "no longer available", "not supported", "deprecated"… → try the next model. */
function isModelUnavailable(status: number, msg: string) {
  const m = msg.toLowerCase();
  return (
    status === 404 ||
    m.includes("no longer available") ||
    m.includes("not found") ||
    m.includes("is not supported") ||
    m.includes("deprecated") ||
    m.includes("not available") ||
    (status === 403 && m.includes("model"))
  );
}

/**
 * Stream a reply from Gemini. `onText` receives the full text so far each time
 * a new piece arrives, so the UI can show the answer while it's being written.
 * Resolves with the complete reply.
 */
export async function streamGemini(
  history: ChatMessage[],
  systemPrompt: string,
  onText: (textSoFar: string) => void,
  signal?: AbortSignal,
  /** Actions the assistant may ask the app to do, and where to send them. */
  options: StreamOptions = {}
): Promise<string> {
  const contents = history.slice(-MAX_TURNS_SENT).map((msg) => ({ role: msg.role, parts: [{ text: msg.text }] }));
  let lastError: Error | null = null;
  let quotaHit = false;

  for (const model of MODELS) {
    // Thinking makes answers start much later; turn it down for chat.
    // If a model rejects a setting (HTTP 400), try the next one.
    const startAt = workingThinkingOption.get(model) ?? 0;
    for (let opt = startAt; opt < THINKING_OPTIONS.length; opt++) {
      try {
        const reply = await streamFromModel(model, contents, systemPrompt, THINKING_OPTIONS[opt], onText, signal, options);
        workingThinkingOption.set(model, opt);
        return reply;
      } catch (err) {
        if (signal?.aborted) throw err;
        if (err instanceof ThinkingConfigRejected) {
          lastError = new Error(err.message);
          continue;
        }
        if (err instanceof RetryNextModel) {
          if (err instanceof QuotaReached) quotaHit = true;
          lastError = err;
          break;
        }
        throw err;
      }
    }
  }

  if (quotaHit) throw new Error(QUOTA_MESSAGE);
  throw lastError ?? new Error("The AI assistant couldn't answer right now. Please try again in a moment.");
}

class ThinkingConfigRejected extends Error {}

/** An action the assistant asked for, e.g. { name: "create_task", args: { title: "…" } }. */
export type FunctionCall = { name: string; args: Record<string, unknown> };

export type StreamOptions = {
  /** Gemini function declarations the assistant may use. */
  tools?: Record<string, unknown>[];
  /** Receives the actions once the answer is complete. */
  onCalls?: (calls: FunctionCall[]) => void;
};

async function streamFromModel(
  model: string,
  contents: { role: string; parts: { text: string }[] }[],
  systemPrompt: string,
  generationConfig: Record<string, unknown> | null,
  onText: (textSoFar: string) => void,
  signal?: AbortSignal,
  options: StreamOptions = {}
): Promise<string> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort);
  // Give up on this model if it doesn't start answering in time
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, FIRST_TOKEN_TIMEOUT_MS);

  try {
    // Goes through our backend, which holds the Gemini key (it never reaches the browser)
    let res: Response;
    try {
      res = await apiClient.rawFetch(`/api/ai/stream/${encodeURIComponent(model)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents,
          systemInstruction: { parts: [{ text: systemPrompt }] },
          ...(generationConfig ? { generationConfig } : {}),
          ...(options.tools?.length ? { tools: [{ functionDeclarations: options.tools }] } : {}),
        }),
        signal: ctrl.signal,
      });
    } catch (err) {
      if (timedOut) throw new RetryNextModel("Gemini is taking too long to respond. Please try again in a moment.");
      throw err;
    }

    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      const errMsg: string = errData?.error?.message || errData?.message || `HTTP ${res.status} ${res.statusText}`;
      // Our own server's answers: today's limit, not set up, or too many requests
      const errStatus: string | undefined = errData?.error?.status;
      if (errStatus === "DAILY_LIMIT" || errStatus === "NOT_CONFIGURED") throw new Error(errMsg);
      if (res.status === 429 && !errData?.error) throw new Error(errMsg);
      if (res.status === 401) throw new Error("Please sign in again to use the AI assistant.");
      if (res.status === 429 || errMsg.includes("RESOURCE_EXHAUSTED") || errMsg.toLowerCase().includes("quota")) {
        throw new QuotaReached(QUOTA_MESSAGE);
      }
      // Retired or renamed model: try the next one
      if (isModelUnavailable(res.status, errMsg)) throw new RetryNextModel(errMsg);
      // A 400 with a thinking setting usually means this model doesn't accept that setting
      if (res.status === 400 && generationConfig) throw new ThinkingConfigRejected(errMsg);
      // 500/503 = Google's servers are busy or overloaded: try the next model instead of failing.
      if (res.status >= 500 || errMsg.toLowerCase().includes("overloaded") || errMsg.includes("UNAVAILABLE")) {
        throw new RetryNextModel("Gemini is busy right now (Google's servers are overloaded). Please try again in a moment.");
      }
      throw new Error(errMsg);
    }

    // Read the server-sent events as they arrive
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    const calls: FunctionCall[] = [];
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (err) {
        if (timedOut && !text) throw new RetryNextModel("Gemini is taking too long to respond. Please try again in a moment.");
        if (text && !signal?.aborted) return text; // connection dropped mid-answer: keep what we have
        throw err;
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";
      for (const ev of events) {
        for (const line of ev.split(/\r?\n/)) {
          if (!line.startsWith("data:")) continue;
          const json = line.slice(5).trim();
          if (!json || json === "[DONE]") continue;
          try {
            const data = JSON.parse(json);
            const parts = data.candidates?.[0]?.content?.parts ?? [];
            // Actions the assistant wants the app to do
            for (const p of parts as { functionCall?: { name?: string; args?: Record<string, unknown> } }[]) {
              if (p.functionCall?.name) {
                calls.push({ name: p.functionCall.name, args: p.functionCall.args ?? {} });
                window.clearTimeout(timer);
              }
            }
            const piece: string = parts
              .filter((p: { thought?: boolean }) => !p.thought)
              .map((p: { text?: string }) => p.text ?? "")
              .join("");
            if (piece) {
              if (!text) window.clearTimeout(timer); // it started answering; no more time limit
              text += piece;
              onText(text);
            }
          } catch {
            /* ignore a malformed event */
          }
        }
      }
    }
    if (!text && !calls.length) throw new RetryNextModel("No response content received from Gemini.");
    if (calls.length) options.onCalls?.(calls);
    return text;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
