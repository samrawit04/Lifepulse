import { addMinutes, format, isValid, parse } from "date-fns";
import { apiClient } from "@/integrations/api/client";
import { serializeNotebookContent, type JSONNode } from "@/lib/notebook-content";
import { NOTE_COLORS, TASK_ACTIVE_TAG, TASK_CALENDAR_TAG, type Folder, type Item } from "@/lib/lifeos-types";
import type { EventKind } from "@/lib/calendar-kinds";
import type { FunctionCall } from "@/lib/gemini";

/**
 * Things the AI assistant can create when you ask it to.
 * The assistant only *suggests* them; each one is created after you press Create.
 */
export type ActionKind = "sticky" | "page" | "task" | "event";
export type ActionStatus = "pending" | "working" | "done" | "skipped" | "error";

export type AiAction = {
  id: string;
  kind: ActionKind;
  /** Editable details (title, text, date…) */
  fields: ActionFields;
  status: ActionStatus;
  error?: string;
  /** Where to open the created item */
  link?: { to: string; search?: Record<string, string> };
  /** Removes what was created */
  undo?: () => Promise<void>;
};

export type ActionFields = {
  title: string;
  /** Sticky note text, task/event notes, or the notebook page in Markdown */
  body: string;
  /** Notebook name (pages) */
  notebook?: string;
  /** Sticky note colour */
  color?: string;
  priority?: "low" | "medium" | "high";
  /** yyyy-MM-dd */
  date?: string;
  /** HH:mm */
  time?: string;
  /** HH:mm (events) */
  endTime?: string;
  /** Event type label from the calendar legend */
  eventType?: string;
  subtasks?: string[];
};

const STICKY_COLORS = NOTE_COLORS.map((c) => c.value);

/** Gemini function declarations. */
export const ACTION_TOOLS: Record<string, unknown>[] = [
  {
    name: "create_sticky_note",
    description: "Put a short sticky note on the user's sticky board: quick thoughts, reminders without a time, ideas.",
    parameters: {
      type: "OBJECT",
      properties: {
        text: { type: "STRING", description: "The note text, short (under 200 characters). Can have a few lines." },
        color: { type: "STRING", enum: STICKY_COLORS, description: "Note colour" },
      },
      required: ["text"],
    },
  },
  {
    name: "create_notebook_page",
    description:
      "Write a notebook page: longer notes, plans, ideas worked out in detail, meeting notes, lists. Write the full, well organised content.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Page title" },
        content: {
          type: "STRING",
          description:
            "The page in Markdown: '## ' and '### ' headings, '- ' bullets, '1. ' numbered items, '- [ ] ' checklist items, **bold**. No title line (the title is separate).",
        },
        notebook: {
          type: "STRING",
          description: "Name of the notebook to put it in: one of the user's notebooks, or a short new name if none fits.",
        },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "create_task",
    description: "Add a task (a concrete action) to the user's task board.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Short task title starting with a verb" },
        notes: { type: "STRING", description: "Optional one-line detail" },
        priority: { type: "STRING", enum: ["low", "medium", "high"] },
        due_date: { type: "STRING", description: "yyyy-MM-dd, only if the user gave or clearly implied a day" },
        time: { type: "STRING", description: "HH:mm 24h, only if the user gave a time" },
        subtasks: { type: "ARRAY", items: { type: "STRING" }, description: "Optional small steps (max 5)" },
      },
      required: ["title"],
    },
  },
  {
    name: "create_event",
    description: "Put an event on the user's calendar (something at a specific day and time).",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING" },
        date: { type: "STRING", description: "yyyy-MM-dd" },
        start_time: { type: "STRING", description: "HH:mm 24h" },
        end_time: { type: "STRING", description: "HH:mm 24h, optional" },
        notes: { type: "STRING" },
        type: { type: "STRING", description: "Optional event type from the user's calendar legend" },
      },
      required: ["title", "date", "start_time"],
    },
  },
];

/** Extra instructions added to the assistant's system prompt. */
export function actionRules(folders: Folder[], kinds: EventKind[]): string {
  const notebooks = folders.filter((f) => !f.parent_folder_id).map((f) => f.name);
  return `

## Creating things in LifePulse
You can create sticky notes, notebook pages, tasks and calendar events with your tools.
- Use them ONLY when the user asks you to make, save, note down, add, remind or schedule something, or clearly wants their idea kept.
  For normal questions, just answer.
- The ONLY way to make something is to call one of these tools. Each call shows the user a card, and the item is created when they press Create.
  So never say you "added", "saved" or "created" anything yourself. Say you've prepared it and they can press Create on the card below.
  If you did not call a tool in this reply, don't claim anything was prepared.
- If you can't do what they asked (for example deleting or changing existing items), say so plainly instead of pretending.
- The user reviews every item and presses Create, so suggest freely, but don't repeat items you suggested earlier in this chat
  unless they ask again (earlier cards may be gone after a reload).
- Always also write a short, friendly reply (one or two sentences) saying what you prepared.
- Pick the right kind: quick thought → sticky note; longer idea, plan or notes → notebook page (write the full content, well organised);
  an action to do → task; something at a set day and time → event.
- Dates: today is ${format(new Date(), "EEEE, yyyy-MM-dd")}. Weeks start on Monday. Never invent dates or times the user didn't give or imply.
- Keep the user's language (English, Amharic or a mix).
- The user's notebooks: ${notebooks.length ? notebooks.map((n) => `"${n}"`).join(", ") : "(none yet)"}.
- Calendar event types: ${kinds.length ? kinds.map((k) => `"${k.label}"`).join(", ") : "(none)"}.`;
}

// ─── From the AI's call to editable fields ──────────────────────────────────

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const validDate = (v: unknown) => {
  const s = str(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && isValid(parse(s, "yyyy-MM-dd", new Date())) ? s : undefined;
};
const validTime = (v: unknown) => {
  const s = str(v, 5);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : undefined;
};
const newKey = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Turns the assistant's calls into action cards (unknown or empty calls are dropped). */
export function toActions(calls: FunctionCall[]): AiAction[] {
  const out: AiAction[] = [];
  for (const { name, args } of calls.slice(0, 12)) {
    if (name === "create_sticky_note") {
      const text = str(args.text, 500);
      if (!text) continue;
      const color = STICKY_COLORS.includes(str(args.color) as never) ? str(args.color) : "peach";
      out.push({ id: newKey(), kind: "sticky", status: "pending", fields: { title: text.split("\n")[0].slice(0, 80), body: text, color } });
    } else if (name === "create_notebook_page") {
      const title = str(args.title, 120);
      if (!title) continue;
      out.push({ id: newKey(), kind: "page", status: "pending", fields: { title, body: str(args.content, 20000), notebook: str(args.notebook, 60) || "Notes" } });
    } else if (name === "create_task") {
      const title = str(args.title, 200);
      if (!title) continue;
      const date = validDate(args.due_date);
      const p = str(args.priority);
      out.push({
        id: newKey(),
        kind: "task",
        status: "pending",
        fields: {
          title,
          body: str(args.notes, 500),
          priority: p === "low" || p === "high" ? p : "medium",
          date,
          time: date ? validTime(args.time) : undefined,
          subtasks: (Array.isArray(args.subtasks) ? args.subtasks : []).map((s) => str(s, 200)).filter(Boolean).slice(0, 5),
        },
      });
    } else if (name === "create_event") {
      const title = str(args.title, 200);
      const date = validDate(args.date);
      if (!title || !date) continue;
      out.push({
        id: newKey(),
        kind: "event",
        status: "pending",
        fields: {
          title,
          body: str(args.notes, 500),
          date,
          time: validTime(args.start_time) ?? "09:00",
          endTime: validTime(args.end_time),
          eventType: str(args.type, 40) || undefined,
        },
      });
    }
  }
  return out;
}

// ─── Markdown → notebook page ───────────────────────────────────────────────

function inline(text: string): JSONNode[] {
  const nodes: JSONNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) nodes.push({ type: "text", text: text.slice(last, m.index) });
    const raw = m[0];
    const bold = raw.startsWith("**");
    const inner = bold ? raw.slice(2, -2) : raw.slice(1, -1);
    if (inner) nodes.push({ type: "text", text: inner, marks: [{ type: bold ? "bold" : "italic" }] });
    last = m.index! + raw.length;
  }
  if (last < text.length) nodes.push({ type: "text", text: text.slice(last) });
  return nodes.filter((n) => n.text);
}
const para = (text: string): JSONNode => {
  const content = inline(text);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
};

/** A small Markdown reader for headings, lists, checklists and paragraphs. */
export function markdownToDoc(md: string): JSONNode {
  const content: JSONNode[] = [];
  let list: JSONNode | null = null;
  const flush = () => {
    if (list) content.push(list);
    list = null;
  };
  const addToList = (type: string, item: JSONNode) => {
    if (!list || list.type !== type) {
      flush();
      list = { type, content: [] };
    }
    (list.content as JSONNode[]).push(item);
  };

  for (const rawLine of md.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = trimmed.match(/^(#{1,3})\s+(.*)$/))) {
      flush();
      // "#" becomes a level 2 heading: the page already has its own title
      content.push({ type: "heading", attrs: { level: Math.min(3, Math.max(2, m[1].length)) }, content: inline(m[2]) });
    } else if ((m = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/))) {
      addToList("taskList", { type: "taskItem", attrs: { checked: m[1] !== " " }, content: [para(m[2])] });
    } else if ((m = trimmed.match(/^[-*•]\s+(.*)$/))) {
      addToList("bulletList", { type: "listItem", content: [para(m[1])] });
    } else if ((m = trimmed.match(/^\d+[.)]\s+(.*)$/))) {
      addToList("orderedList", { type: "listItem", content: [para(m[1])] });
    } else {
      flush();
      content.push(para(trimmed));
    }
  }
  flush();
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

// ─── Creating ───────────────────────────────────────────────────────────────

export type ActionContext = { items: Item[]; folders: Folder[]; kinds: EventKind[] };

/** Creates one item. Returns where to open it and how to undo it. */
export async function runAction(
  a: AiAction,
  ctx: ActionContext
): Promise<{ link: AiAction["link"]; undo: () => Promise<void>; created: Item[] }> {
  const f = a.fields;
  const del = async (id: string) => {
    await apiClient.delete(`/api/items/${id}`).catch(() => {});
  };

  if (a.kind === "sticky") {
    // Below the lowest note on the board, so it doesn't cover anything
    const stickies = ctx.items.filter((i) => i.type === "sticky" && !i.archived);
    const bottom = stickies.reduce((m, n) => Math.max(m, (n.pos_y ?? 0) + (n.height ?? 220)), 50);
    const note = await apiClient.post<Item>("/api/items", {
      type: "sticky",
      content: f.body || f.title,
      color: f.color ?? "peach",
      pos_x: 60,
      pos_y: stickies.length ? bottom + 30 : 90,
      width: 240,
      height: 220,
    });
    return { link: { to: "/sticky" }, undo: () => del(note.id), created: [note] };
  }

  if (a.kind === "page") {
    const name = (f.notebook || "Notes").trim();
    let folder = ctx.folders.find((x) => !x.parent_folder_id && x.name.trim().toLowerCase() === name.toLowerCase());
    let createdFolder: Folder | null = null;
    if (!folder) {
      createdFolder = await apiClient.post<Folder>("/api/folders", { name, parent_folder_id: null });
      folder = createdFolder;
    }
    const page = await apiClient.post<Item>("/api/items", {
      type: "notebook_page",
      title: f.title,
      content: serializeNotebookContent(markdownToDoc(f.body)),
      folder_id: folder.id,
    });
    return {
      created: [page],
      link: { to: "/notebooks", search: { folderId: folder.id, pageId: page.id } },
      undo: async () => {
        await del(page.id);
        if (createdFolder) await apiClient.delete(`/api/folders/${createdFolder.id}`).catch(() => {});
      },
    };
  }

  if (a.kind === "task") {
    const start = f.date && f.time ? new Date(`${f.date}T${f.time}:00`) : null;
    const due = f.date ? (start ?? new Date(`${f.date}T12:00:00`)) : null;
    const isToday = f.date === format(new Date(), "yyyy-MM-dd");
    const task = await apiClient.post<Item>("/api/items", {
      type: "task",
      title: f.title,
      content: f.body || null,
      priority: f.priority ?? "medium",
      due_date: due ? due.toISOString() : null,
      start_at: start ? start.toISOString() : null,
      end_at: start ? addMinutes(start, 30).toISOString() : null,
      completed: false,
      pinned: false,
      tags: [...(isToday ? [TASK_ACTIVE_TAG] : []), ...(start ? [TASK_CALENDAR_TAG] : [])],
    });
    const ids = [task.id];
    for (const s of f.subtasks ?? []) {
      const sub = await apiClient.post<Item>("/api/items", {
        type: "task",
        title: s,
        parent_id: task.id,
        priority: f.priority ?? "medium",
        completed: false,
      });
      ids.push(sub.id);
    }
    return {
      link: { to: "/tasks" },
      undo: async () => {
        for (const id of [...ids].reverse()) await del(id);
      },
      created: [task],
    };
  }

  // event
  const start = new Date(`${f.date}T${f.time ?? "09:00"}:00`);
  let end = f.endTime ? new Date(`${f.date}T${f.endTime}:00`) : null;
  if (end && end <= start) end = null;
  const kind = ctx.kinds.find((k) => k.label.toLowerCase() === (f.eventType ?? "").toLowerCase());
  const ev = await apiClient.post<Item>("/api/items", {
    type: "event",
    title: f.title,
    content: f.body || null,
    event_date: start.toISOString(),
    end_at: end ? end.toISOString() : null,
    color: kind?.color ?? ctx.kinds[0]?.color ?? "#d8b4fe",
  });
  return { link: { to: "/calendar" }, undo: () => del(ev.id), created: [ev] };
}
