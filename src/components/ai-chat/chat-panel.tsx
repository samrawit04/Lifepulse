import { useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import { formatDistanceToNow } from "date-fns";
import {
  X,
  Send,
  AlertCircle,
  Maximize2,
  Minimize2,
  History,
  SquarePen,
  Trash2,
  CalendarCheck,
  Loader2,
  Square,
  Mic,
  Volume2,
  StickyNote,
  NotebookText,
  CheckSquare,
  CalendarDays,
  Pencil,
  Undo2,
  ArrowUpRight,
  Check,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { format, parse } from "date-fns";
import type { ActionFields, AiAction } from "@/lib/ai-actions";
import { useDictation } from "@/lib/use-dictation";
import { cn } from "@/lib/utils";
import { WEEKLY_REVIEW_PROMPT, type ChatMessage } from "@/lib/gemini";
import type { ChatConversation } from "@/integrations/api/client";

/** A chat message as shown (saved messages have an id). */
export type DisplayMessage = ChatMessage & { id?: string };

interface ChatPanelProps {
  expanded: boolean;
  /** Small screen: always full screen, no expand toggle. */
  mobile?: boolean;
  conversations: ChatConversation[];
  conversationsLoading: boolean;
  activeId: string | null;
  messages: DisplayMessage[];
  messagesLoading: boolean;
  input: string;
  loading: boolean;
  /** The reply has started streaming in. */
  replyStarted?: boolean;
  onStop?: () => void;
  error: string | null;
  onInputChange: (v: string) => void;
  onSend: (text?: string, opts?: { voice?: boolean }) => void;
  /** Items the assistant offered to create, by reply id */
  actionsByMsg: Record<string, AiAction[]>;
  onCreateAction: (msgId: string, a: AiAction) => void;
  onCreateAll: (msgId: string) => void;
  onSkipAction: (msgId: string, a: AiAction) => void;
  onUndoAction: (msgId: string, a: AiAction) => void;
  onEditAction: (msgId: string, a: AiAction, fields: ActionFields) => void;
  /** A reply is being read aloud */
  speaking: boolean;
  onStopSpeaking: () => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
  onToggleExpand: () => void;
  onClose: () => void;
}

const SUGGESTIONS = [
  "What should I focus on today?",
  "Am I spending too much?",
  "Summarize my open notes",
];

/** Render the assistant's Markdown safely (raw HTML is escaped, links limited to http/mailto). */
function renderMarkdown(text: string): string {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = marked.parse(escaped, { async: false, gfm: true, breaks: true }) as string;
  return html.replace(/<a href="([^"]*)"/g, (_m, href: string) =>
    /^(https?:|mailto:)/i.test(href) ? `<a href="${href}" target="_blank" rel="noopener noreferrer"` : "<a"
  );
}

function Message({ msg, typing }: { msg: ChatMessage; typing?: boolean }) {
  const html = useMemo(() => (msg.role === "model" ? renderMarkdown(msg.text) : ""), [msg]);
  return (
    <div className={cn("flex gap-2", msg.role === "user" ? "justify-end" : "justify-start")}>
      {msg.role === "model" && (
        <img src="/logo.png" alt="AI" className="mt-1 h-6 w-6 flex-shrink-0 rounded-lg border border-emerald-500/20 object-cover shadow-sm" />
      )}
      {msg.role === "user" ? (
        <div
          className="max-w-[80%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-sm leading-relaxed text-white shadow-[0_4px_16px_rgba(21,128,61,0.35)]"
          style={{ background: "linear-gradient(135deg, #15803d, #16a34a)" }}
        >
          {msg.text}
        </div>
      ) : (
        <div
          className={cn("chat-md min-w-0 max-w-[85%] overflow-x-auto break-words rounded-2xl rounded-tl-sm border border-green-100 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-800 shadow-sm", typing && "chat-typing")}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </div>
  );
}

// ─── Things the assistant offers to create ──────────────────────────────────

const KIND_META = {
  sticky: { icon: StickyNote, label: "Sticky note" },
  page: { icon: NotebookText, label: "Notebook page" },
  task: { icon: CheckSquare, label: "Task" },
  event: { icon: CalendarDays, label: "Event" },
} as const;

const fmtDay = (d?: string) => (d ? format(parse(d, "yyyy-MM-dd", new Date()), "EEE, MMM d") : "");
const fmtTime = (t?: string) => (t ? format(parse(t, "HH:mm", new Date()), "h:mm a") : "");

function actionDetail(a: AiAction): string {
  const f = a.fields;
  if (a.kind === "page") return `In "${f.notebook}"`;
  if (a.kind === "task")
    return [f.date ? `Due ${fmtDay(f.date)}${f.time ? ` · ${fmtTime(f.time)}` : ""}` : "No date", f.priority && f.priority !== "medium" ? `${f.priority} priority` : "", f.subtasks?.length ? `${f.subtasks.length} steps` : ""]
      .filter(Boolean)
      .join(" · ");
  if (a.kind === "event") return `${fmtDay(f.date)} · ${fmtTime(f.time)}${f.endTime ? ` – ${fmtTime(f.endTime)}` : ""}${f.eventType ? ` · ${f.eventType}` : ""}`;
  return "On your sticky board";
}

function ActionCard({
  a,
  onCreate,
  onSkip,
  onUndo,
  onEdit,
}: {
  a: AiAction;
  onCreate: () => void;
  onSkip: () => void;
  onUndo: () => void;
  onEdit: (f: ActionFields) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ActionFields>(a.fields);
  const meta = KIND_META[a.kind];
  const Icon = meta.icon;
  const done = a.status === "done";
  const skipped = a.status === "skipped";
  const input = "w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none focus:border-green-400";

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onEdit(draft);
          setEditing(false);
        }}
        className="space-y-2 rounded-xl border border-green-200 bg-green-50/40 p-2.5"
      >
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-green-800">
          <Icon className="h-3.5 w-3.5" /> Edit {meta.label.toLowerCase()}
        </p>
        {a.kind === "sticky" ? (
          <textarea
            value={draft.body}
            onChange={(e) => setDraft({ ...draft, body: e.target.value, title: e.target.value.split("\n")[0].slice(0, 80) })}
            rows={3}
            className={cn(input, "resize-none")}
          />
        ) : (
          <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={input} placeholder="Title" />
        )}
        {a.kind === "page" && (
          <>
            <input value={draft.notebook ?? ""} onChange={(e) => setDraft({ ...draft, notebook: e.target.value })} className={input} placeholder="Notebook" />
            <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={6} className={cn(input, "resize-y font-mono text-[11px]")} />
          </>
        )}
        {(a.kind === "task" || a.kind === "event") && (
          <div className="flex flex-wrap gap-1.5">
            <input type="date" value={draft.date ?? ""} onChange={(e) => setDraft({ ...draft, date: e.target.value || undefined })} className={cn(input, "w-auto")} required={a.kind === "event"} />
            <input type="time" value={draft.time ?? ""} onChange={(e) => setDraft({ ...draft, time: e.target.value || undefined })} className={cn(input, "w-auto")} required={a.kind === "event"} />
            {a.kind === "event" && (
              <input type="time" value={draft.endTime ?? ""} onChange={(e) => setDraft({ ...draft, endTime: e.target.value || undefined })} className={cn(input, "w-auto")} title="Ends" />
            )}
          </div>
        )}
        <div className="flex justify-end gap-1.5">
          <button type="button" onClick={() => { setDraft(a.fields); setEditing(false); }} className="rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:text-slate-800">
            Cancel
          </button>
          <button type="submit" className="rounded-lg bg-green-600 px-3 py-1 text-xs font-semibold text-white hover:bg-green-700">
            Save
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className={cn("rounded-xl border bg-white p-2.5 shadow-sm transition", done ? "border-green-300 bg-green-50/60" : "border-slate-200", skipped && "opacity-50")}>
      <div className="flex items-start gap-2">
        <span className={cn("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg", done ? "bg-green-600 text-white" : "bg-green-100 text-green-700")}>
          {done ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{meta.label}</p>
          <p className={cn("break-words text-sm font-medium leading-snug text-slate-800", skipped && "line-through")}>{a.fields.title}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">{actionDetail(a)}</p>
          {a.kind === "page" && a.fields.body && !done && (
            <p className="mt-1 line-clamp-3 whitespace-pre-line text-[11px] text-slate-500">{a.fields.body.replace(/^#+\s*/gm, "").replace(/\*\*/g, "")}</p>
          )}
          {a.status === "error" && <p className="mt-1 text-[11px] text-red-600">{a.error}</p>}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
        {done ? (
          <>
            <button onClick={onUndo} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-800">
              <Undo2 className="h-3 w-3" /> Undo
            </button>
            {a.link && (
              <Link
                to={a.link.to as never}
                search={a.link.search as never}
                className="flex items-center gap-1 rounded-lg bg-green-100 px-2.5 py-1 text-[11px] font-semibold text-green-800 hover:bg-green-200"
              >
                Open <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}
          </>
        ) : skipped ? (
          <span className="text-[11px] text-slate-400">Skipped</span>
        ) : (
          <>
            <button onClick={onSkip} disabled={a.status === "working"} className="rounded-lg px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-800">
              Skip
            </button>
            <button
              onClick={() => { setDraft(a.fields); setEditing(true); }}
              disabled={a.status === "working"}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <Pencil className="h-3 w-3" /> Edit
            </button>
            <button
              onClick={onCreate}
              disabled={a.status === "working"}
              className="flex items-center gap-1 rounded-lg bg-green-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-green-700 disabled:opacity-60"
            >
              {a.status === "working" && <Loader2 className="h-3 w-3 animate-spin" />}
              {a.status === "error" ? "Try again" : "Create"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ActionList({
  msgId,
  actions,
  props,
}: {
  msgId: string;
  actions: AiAction[];
  props: Pick<ChatPanelProps, "onCreateAction" | "onCreateAll" | "onSkipAction" | "onUndoAction" | "onEditAction">;
}) {
  const open = actions.filter((a) => a.status === "pending" || a.status === "error").length;
  return (
    <div className="ml-8 max-w-[85%] space-y-1.5">
      {actions.map((a) => (
        <ActionCard
          key={a.id}
          a={a}
          onCreate={() => props.onCreateAction(msgId, a)}
          onSkip={() => props.onSkipAction(msgId, a)}
          onUndo={() => props.onUndoAction(msgId, a)}
          onEdit={(f) => props.onEditAction(msgId, a, f)}
        />
      ))}
      {open > 1 && (
        <button
          onClick={() => props.onCreateAll(msgId)}
          className="w-full rounded-xl border border-green-300 bg-green-50 py-1.5 text-xs font-semibold text-green-800 transition hover:bg-green-100"
        >
          Create all {open}
        </button>
      )}
    </div>
  );
}

function ConversationList({
  conversations,
  loading,
  activeId,
  onSelect,
  onDelete,
}: {
  conversations: ChatConversation[];
  loading: boolean;
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-8 text-xs text-slate-400">
        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Loading chats…
      </div>
    );
  }
  if (conversations.length === 0) {
    return <p className="px-3 py-8 text-center text-xs text-slate-400">No past chats yet.</p>;
  }
  return (
    <ul className="space-y-0.5 p-2">
      {conversations.map((c) => (
        <li key={c.id}>
          <div
            className={cn(
              "group flex items-center gap-2 rounded-xl px-2.5 py-2 transition",
              activeId === c.id ? "bg-green-100 text-green-900" : "text-slate-700 hover:bg-slate-100"
            )}
          >
            <button type="button" onClick={() => onSelect(c.id)} className="min-w-0 flex-1 text-left">
              <p className="truncate text-xs font-medium">{c.title}</p>
              <p className="text-[10px] text-slate-400">
                {formatDistanceToNow(new Date(c.updated_at), { addSuffix: true })} · {c.message_count} messages
              </p>
            </button>
            <button
              type="button"
              onClick={() => onDelete(c.id)}
              title="Delete chat"
              className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-red-50 hover:text-red-500 sm:opacity-0 sm:group-hover:opacity-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ChatPanel({
  expanded,
  mobile = false,
  conversations,
  conversationsLoading,
  activeId,
  messages,
  messagesLoading,
  input,
  loading,
  replyStarted = false,
  onStop,
  error,
  onInputChange,
  onSend,
  actionsByMsg,
  onCreateAction,
  onCreateAll,
  onSkipAction,
  onUndoAction,
  onEditAction,
  speaking,
  onStopSpeaking,
  onSelect,
  onNewChat,
  onDelete,
  onToggleExpand,
  onClose,
}: ChatPanelProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [showHistory, setShowHistory] = useState(false);

  // Talk to the assistant: speech fills the box; tap stop to send
  const baseRef = useRef("");
  const heardRef = useRef("");
  const joinVoice = (heard: string) => [baseRef.current, heard].filter(Boolean).join(" ");
  const dictation = useDictation((heard) => {
    heardRef.current = heard;
    onInputChange(joinVoice(heard));
  });
  const toggleMic = () => {
    if (dictation.listening) {
      dictation.stop();
      const text = joinVoice(heardRef.current).trim();
      if (text) onSend(text, { voice: true });
      return;
    }
    onStopSpeaking();
    baseRef.current = input.trim();
    heardRef.current = "";
    dictation.start();
  };

  useEffect(() => {
    // Instant scroll while words stream in (smooth scrolling on every piece feels jumpy)
    bottomRef.current?.scrollIntoView({ behavior: loading ? "auto" : "smooth", block: "end" });
  }, [messages, loading]);

  useEffect(() => {
    // Don't pop the keyboard open on phones just because the panel opened
    if (!mobile) inputRef.current?.focus();
  }, [expanded, activeId, mobile]);

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  };

  const activeTitle = conversations.find((c) => c.id === activeId)?.title;
  const isEmpty = messages.length === 0 && !messagesLoading;

  const headerBtn = "grid h-9 w-9 shrink-0 place-items-center rounded-lg text-green-100 transition hover:bg-white/20 hover:text-white sm:h-7 sm:w-7";

  return (
    <div
      id="ai-chat-panel"
      className={cn(
        "flex overflow-hidden bg-white shadow-[0_24px_80px_-12px_rgba(22,163,74,0.3),0_0_0_1px_rgba(22,163,74,0.12)]",
        expanded
          ? "h-full w-full max-w-6xl rounded-none md:rounded-3xl"
          : "h-[calc(100vh-6.5rem)] max-h-[600px] min-h-[350px] w-[calc(100vw-1.5rem)] max-w-[400px] rounded-3xl"
      )}
    >
      {/* Sidebar with past chats (full-window mode) */}
      {expanded && (
        <aside className="hidden w-64 shrink-0 flex-col border-r border-green-100 bg-slate-50 md:flex">
          <div className="flex items-center justify-between border-b border-green-100 px-3 py-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Your chats</p>
            <button onClick={onNewChat} title="New chat" className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-green-700">
              <SquarePen className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            <ConversationList conversations={conversations} loading={conversationsLoading} activeId={activeId} onSelect={onSelect} onDelete={onDelete} />
          </div>
        </aside>
      )}

      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <div
          className="relative flex items-center gap-1.5 px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:gap-2.5 sm:px-4 sm:py-3"
          style={{ background: "linear-gradient(135deg, #15803d 0%, #16a34a 50%, #22c55e 100%)" }}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/30" />
          <img src="/logo.png" alt="LifePulse AI" className="h-8 w-8 shrink-0 rounded-xl border border-white/20 object-cover shadow-sm" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate font-display text-sm font-bold text-white">{activeTitle ?? "LifePulse AI"}</p>
            <p className="truncate text-[10px] text-green-100">{loading ? (replyStarted ? "Writing…" : "Thinking…") : "Remembers your chats · knows your week"}</p>
          </div>

          <button onClick={() => onSend(WEEKLY_REVIEW_PROMPT)} title="Review my week" className={headerBtn} disabled={loading}>
            <CalendarCheck className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setShowHistory((v) => !v)}
            title="Past chats"
            className={cn(headerBtn, expanded && "md:hidden", showHistory && "bg-white/20 text-white")}
          >
            <History className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => {
              onNewChat();
              setShowHistory(false);
            }}
            title="New chat"
            className={cn(headerBtn, expanded && "md:hidden")}
          >
            <SquarePen className="h-3.5 w-3.5" />
          </button>
          <button onClick={onToggleExpand} title={expanded ? "Exit full window" : "Full window"} className={cn(headerBtn, mobile && "hidden")}>
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button onClick={onClose} title="Close" className={headerBtn}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Past chats overlay (compact mode / small screens) */}
        {showHistory && (
          <div className={cn("absolute inset-x-0 bottom-0 top-[56px] z-10 overflow-y-auto overscroll-contain bg-white", expanded && "md:hidden")}>
            <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Your chats</p>
            <ConversationList
              conversations={conversations}
              loading={conversationsLoading}
              activeId={activeId}
              onSelect={(id) => {
                onSelect(id);
                setShowHistory(false);
              }}
              onDelete={onDelete}
            />
          </div>
        )}

        {/* Messages */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4" style={{ background: "#f0faf4" }}>
          <div className={cn("space-y-3", expanded && "mx-auto max-w-3xl")}>
            {messagesLoading && (
              <div className="flex items-center justify-center py-10 text-xs text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading conversation…
              </div>
            )}

            {isEmpty && (
              <div className="flex flex-col items-center gap-5 pb-2 pt-6 text-center">
                <img
                  src="/logo.png"
                  alt="LifePulse AI"
                  className="h-16 w-16 rounded-3xl border border-emerald-500/20 object-cover shadow-[0_8px_24px_rgba(22,163,74,0.25)]"
                />
                <div>
                  <p className="font-display text-base font-bold text-slate-800">Hey, I'm your assistant</p>
                  <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-slate-500">
                    I know your tasks, notes, events and spending, and I remember what we talked about before.
                  </p>
                </div>
                <button
                  onClick={() => onSend(WEEKLY_REVIEW_PROMPT)}
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(21,128,61,0.35)] transition hover:opacity-95"
                  style={{ background: "linear-gradient(135deg, #15803d, #16a34a)" }}
                >
                  <CalendarCheck className="h-4 w-4" /> Review my week
                </button>
                <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        onInputChange(s);
                        setTimeout(() => inputRef.current?.focus(), 0);
                      }}
                      className="rounded-xl border border-green-200 bg-white px-3 py-2 text-left text-xs text-slate-600 shadow-sm transition hover:border-green-400 hover:bg-green-50 hover:text-green-800"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, i) => (
              <div key={msg.id ?? `live-${i}`} className="space-y-2">
                <Message msg={msg} typing={loading && replyStarted && i === messages.length - 1 && msg.role === "model"} />
                {msg.id && actionsByMsg[msg.id]?.length ? (
                  <ActionList
                    msgId={msg.id}
                    actions={actionsByMsg[msg.id]}
                    props={{ onCreateAction, onCreateAll, onSkipAction, onUndoAction, onEditAction }}
                  />
                ) : null}
              </div>
            ))}

            {loading && !replyStarted && (
              <div className="flex items-center gap-2">
                <img src="/logo.png" alt="AI" className="mt-1 h-6 w-6 flex-shrink-0 rounded-lg border border-emerald-500/20 object-cover shadow-sm" />
                <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm border border-green-100 bg-white px-4 py-3 shadow-sm">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-green-500 [animation-delay:0ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-green-500 [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-green-500 [animation-delay:300ms]" />
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-600">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Input */}
        <div className="border-t border-green-100 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          {(speaking || dictation.listening || dictation.error) && (
            <div className={cn("mb-2 flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs", dictation.error ? "bg-red-50 text-red-600" : "bg-green-50 text-green-800", expanded && "mx-auto max-w-3xl")}>
              {dictation.error ? (
                <span>{dictation.error}</span>
              ) : dictation.listening ? (
                <span className="flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
                  </span>
                  Listening… tap the mic again to send
                </span>
              ) : (
                <>
                  <span className="flex items-center gap-1.5"><Volume2 className="h-3.5 w-3.5" /> Reading the answer aloud</span>
                  <button onClick={onStopSpeaking} className="rounded-md px-2 py-0.5 font-semibold hover:bg-green-100">Stop</button>
                </>
              )}
            </div>
          )}
          <div
            className={cn(
              "flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 transition focus-within:border-green-400 focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(22,163,74,0.12)]",
              expanded && "mx-auto max-w-3xl"
            )}
          >
            <textarea
              ref={inputRef}
              id="ai-chat-input"
              rows={1}
              value={input}
              onChange={(e) => {
                onInputChange(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
              }}
              onKeyDown={handleKey}
              placeholder={dictation.listening ? "Listening…" : loading ? "You can type your next question…" : "Ask anything, or say \"make a note…\""}
              className="min-w-0 flex-1 resize-none bg-transparent text-base text-slate-800 outline-none placeholder:text-slate-400 disabled:opacity-50 sm:text-sm"
              style={{ maxHeight: 160 }}
            />
            {dictation.supported && !loading && (
              <button
                type="button"
                id="ai-chat-mic"
                onClick={toggleMic}
                title={dictation.listening ? "Stop and send" : "Talk to the assistant"}
                aria-label={dictation.listening ? "Stop and send" : "Talk to the assistant"}
                className={cn(
                  "grid h-8 w-8 flex-shrink-0 place-items-center rounded-xl transition",
                  dictation.listening ? "bg-red-500 text-white shadow-[0_0_0_4px_rgba(239,68,68,0.2)]" : "text-slate-500 hover:bg-slate-200 hover:text-green-700"
                )}
              >
                {dictation.listening ? <Square className="h-3 w-3 fill-current" /> : <Mic className="h-4 w-4" />}
              </button>
            )}
            {loading ? (
              <button
                id="ai-chat-stop"
                onClick={() => onStop?.()}
                title="Stop answering"
                className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-xl bg-slate-800 text-white transition hover:bg-slate-700"
              >
                <Square className="h-3 w-3 fill-current" />
              </button>
            ) : (
              <button
                id="ai-chat-send"
                onClick={() => onSend()}
                disabled={!input.trim()}
                className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-xl text-white shadow-[0_4px_12px_rgba(21,128,61,0.4)] transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
                style={{ background: "linear-gradient(135deg, #15803d, #16a34a)" }}
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <p className="mt-1.5 hidden text-center text-[10px] text-slate-400 sm:block">Powered by Gemini · Enter to send · Shift+Enter for new line</p>
        </div>
      </div>
    </div>
  );
}
