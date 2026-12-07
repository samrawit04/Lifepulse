import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useItems } from "@/hooks/use-lifeos";
import { useExpenses } from "@/hooks/use-expenses";
import { apiClient, type ChatConversation, type StoredChatMessage } from "@/integrations/api/client";
import { WEEKLY_REVIEW_PROMPT, buildSystemPrompt, streamGemini, type ChatMessage } from "@/lib/gemini";
import { format } from "date-fns";
import { ChatBubbleButton } from "./chat-bubble";
import { ChatPanel } from "./chat-panel";
import { useIsMobile } from "@/hooks/use-mobile";

const CHATS_KEY = ["ai-chats"] as const;
const messagesKey = (id: string) => ["ai-chat-messages", id] as const;
const MEMORY_KEY = ["ai-chat-memory"] as const;

function titleFrom(text: string) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t || "New chat";
}

/**
 * Floating AI assistant. Conversations and messages are stored in the database
 * (/api/chats), so the assistant remembers past chats across reloads and devices.
 */
export function AiChat() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  // The turn being answered right now: shown instantly, saved once the reply is done
  const [liveTurn, setLiveTurn] = useState<{ user: string; reply: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Typewriter: the stream fills `target`, and the screen catches up a few letters per frame
  const targetRef = useRef("");
  const typedRef = useRef(0);
  const typingDone = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);

  const startTyping = (user: string) => {
    targetRef.current = "";
    typedRef.current = 0;
    let frame = 0;
    const tick = () => {
      const target = targetRef.current;
      frame++;
      // Word by word, about 30 words a second (a little faster when far behind)
      if (frame % 2 === 0 && typedRef.current < target.length) {
        const backlogWords = (target.length - typedRef.current) / 6;
        const words = Math.min(4, Math.max(1, Math.ceil(backlogWords / 60)));
        let n = typedRef.current;
        for (let w = 0; w < words && n < target.length; w++) {
          while (n < target.length && /\s/.test(target[n])) n++; // spaces / new lines
          while (n < target.length && !/\s/.test(target[n])) n++; // the word
        }
        typedRef.current = n;
        setLiveTurn({ user, reply: target.slice(0, n) });
      } else if (typedRef.current >= target.length && typingDone.current) {
        typingDone.current();
        typingDone.current = null;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };
  const stopTyping = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    typingDone.current = null;
  };
  /** Resolves once everything received so far is on screen. */
  const waitForTyping = () =>
    new Promise<void>((resolve) => {
      if (typedRef.current >= targetRef.current.length) resolve();
      else typingDone.current = resolve;
    });
  useEffect(() => stopTyping, []);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasUnread, setHasUnread] = useState(false);
  // Phones and small tablets always get the full-screen layout.
  const isMobile = useIsMobile();
  const fullScreen = expanded || isMobile;

  const { data: items = [] } = useItems();
  const { data: expenses = [] } = useExpenses();

  const conversations = useQuery({
    queryKey: CHATS_KEY,
    queryFn: () => apiClient.chats.list(),
    enabled: open,
    staleTime: 60_000,
  });

  const activeMessages = useQuery({
    queryKey: messagesKey(activeId ?? "none"),
    queryFn: () => apiClient.chats.messages(activeId!),
    enabled: open && !!activeId,
    staleTime: Infinity,
  });

  // Memory from other conversations: loaded once when the panel opens, not on every message
  const memoryQuery = useQuery({
    queryKey: MEMORY_KEY,
    queryFn: () => apiClient.chats.recentMessages(40),
    enabled: open,
    staleTime: 5 * 60_000,
  });

  // Esc leaves full-window mode (or closes the assistant on small screens)
  useEffect(() => {
    if (!fullScreen || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isMobile) setOpen(false);
      else setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullScreen, open, isMobile]);

  // Lock page scroll behind the full-screen assistant on phones
  useEffect(() => {
    if (!(open && isMobile)) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, isMobile]);

  const savedMessages: ChatMessage[] = activeId ? (activeMessages.data ?? []).map((m) => ({ role: m.role, text: m.text })) : [];
  const messages: ChatMessage[] = liveTurn
    ? [...savedMessages, { role: "user", text: liveTurn.user }, ...(liveTurn.reply ? [{ role: "model" as const, text: liveTurn.reply }] : [])]
    : savedMessages;

  const appendLocal = (convId: string, ...msgs: StoredChatMessage[]) => {
    qc.setQueryData<StoredChatMessage[]>(messagesKey(convId), (old = []) => [...old, ...msgs]);
  };

  const send = useCallback(
    async (textArg?: string) => {
      const text = (textArg ?? input).trim();
      if (!text || loading) return;
      // The weekly review sends a detailed instruction but shows/stores a short label
      const isReview = text === WEEKLY_REVIEW_PROMPT;
      const shown = isReview ? "Review my week" : text;
      setInput("");
      setError(null);
      setLoading(true);
      setLiveTurn({ user: shown, reply: "" }); // show the message right away

      const history: ChatMessage[] = [...savedMessages, { role: "user", text }];
      const memory = (memoryQuery.data ?? [])
        .filter((m) => m.conversation_id !== activeId)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));

      // Save in the background while Gemini answers
      const saving = (async () => {
        let convId = activeId;
        if (!convId) {
          const conv = await apiClient.chats.create(isReview ? `Weekly review · ${format(new Date(), "MMM d")}` : titleFrom(text));
          convId = conv.id;
          qc.setQueryData<StoredChatMessage[]>(messagesKey(conv.id), []);
          qc.setQueryData<ChatConversation[]>(CHATS_KEY, (old = []) => [conv, ...old]);
          setActiveId(conv.id);
        }
        const savedUser = await apiClient.chats.addMessage(convId, "user", shown);
        return { convId, savedUser };
      })();
      saving.catch(() => {}); // handled below

      const abort = new AbortController();
      abortRef.current = abort;
      let reply = "";
      startTyping(shown);
      try {
        reply = await streamGemini(
          history,
          buildSystemPrompt(items, expenses, memory),
          (soFar) => {
            reply = soFar;
            targetRef.current = soFar;
          },
          abort.signal
        );
      } catch (err: unknown) {
        if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
      if (abort.signal.aborted) {
        // Stopped: keep only what was already written on screen
        reply = targetRef.current.slice(0, typedRef.current);
      } else {
        targetRef.current = reply;
        await waitForTyping();
      }
      stopTyping();

      try {
        const { convId, savedUser } = await saving;
        if (reply.trim()) {
          const savedReply = await apiClient.chats.addMessage(convId, "model", reply);
          appendLocal(convId, savedUser, savedReply);
        } else {
          appendLocal(convId, savedUser);
        }
        qc.invalidateQueries({ queryKey: CHATS_KEY });
        qc.invalidateQueries({ queryKey: MEMORY_KEY });
        if (!open) setHasUnread(true);
      } catch (err: unknown) {
        setError((prev) => prev ?? (err instanceof Error ? `Couldn't save this chat: ${err.message}` : "Couldn't save this chat."));
      } finally {
        setLiveTurn(null);
        setLoading(false);
        abortRef.current = null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [input, loading, activeId, savedMessages, items, expenses, open, memoryQuery.data]
  );

  const stop = () => abortRef.current?.abort();

  const newChat = () => {
    if (loading) return;
    setActiveId(null);
    setError(null);
    setInput("");
  };

  const deleteChat = async (id: string) => {
    try {
      await apiClient.chats.delete(id);
      qc.setQueryData<ChatConversation[]>(CHATS_KEY, (old = []) => old.filter((c) => c.id !== id));
      qc.removeQueries({ queryKey: messagesKey(id) });
      if (activeId === id) newChat();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Couldn't delete the conversation.");
    }
  };

  const panel = (
    <ChatPanel
      expanded={fullScreen}
      mobile={isMobile}
      conversations={conversations.data ?? []}
      conversationsLoading={conversations.isLoading}
      activeId={activeId}
      messages={messages}
      messagesLoading={!!activeId && activeMessages.isLoading}
      input={input}
      loading={loading}
      replyStarted={!!liveTurn?.reply}
      onStop={stop}
      error={error}
      onInputChange={setInput}
      onSend={send}
      onSelect={(id) => {
        if (loading) return;
        setActiveId(id);
        setError(null);
      }}
      onNewChat={newChat}
      onDelete={deleteChat}
      onToggleExpand={() => setExpanded((v) => !v)}
      onClose={() => {
        setOpen(false);
        setExpanded(false);
      }}
    />
  );

  return (
    <>
      {open && fullScreen && (
        <div className="fixed inset-0 z-[60] flex h-dvh items-stretch justify-center bg-background/70 p-0 backdrop-blur-sm md:p-6">
          {panel}
        </div>
      )}

      <div className="pointer-events-none fixed bottom-16 right-3 z-50 flex flex-col items-end gap-2.5 sm:bottom-6 sm:right-6">
        {!fullScreen && (
          <div
            className="origin-bottom-right transition-all duration-300"
            style={{
              opacity: open ? 1 : 0,
              transform: open ? "scale(1) translateY(0)" : "scale(0.92) translateY(16px)",
              pointerEvents: open ? "auto" : "none",
            }}
          >
            {panel}
          </div>
        )}

        {!(open && fullScreen) && (
          <div className="pointer-events-auto">
            <ChatBubbleButton
              open={open}
              onClick={() => {
                if (open) setOpen(false);
                else {
                  setOpen(true);
                  setHasUnread(false);
                }
              }}
              hasUnread={hasUnread}
            />
          </div>
        )}
      </div>
    </>
  );
}
