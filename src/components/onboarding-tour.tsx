import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useUserSetting } from "@/hooks/use-user-setting";
import { deriveDefaultName, useUserProfile } from "@/hooks/use-user-profile";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Step = { target?: string; title: string; text: string };

/** Elements are marked with data-tour="…" (or matched by id) in the app shell. */
const STEPS: Step[] = [
  { title: "Welcome to LifePulse, {name}!", text: "Let me show you around. It takes about 30 seconds." },
  { target: '[data-tour="nav"]', title: "Everything in one place", text: "Notes, tasks, calendar, money, watch, books and reflections. Pick any page here." },
  { target: '[data-tour="search"]', title: "Find anything fast", text: "Search all your notes, tasks and pages. Shortcut: Ctrl + K." },
  { target: "#notification-bell-btn", title: "Reminders", text: "Your reminders and alerts show up here, before things are due." },
  { target: '[data-tour="settings"]', title: "Dark or light mode", text: "Open Settings to switch between dark and light mode and choose which pages show in the sidebar." },
  { target: "#ai-chat-bubble", title: "Your AI assistant", text: "Ask what to focus on, plan your day, or review your week. It knows your tasks, notes and budget." },
  { title: "You're all set", text: "Each day a question will pop up to help you reflect. Enjoy LifePulse!" },
];

/** Finds the first visible element for a selector. */
function findVisible(selector: string): HTMLElement | null {
  const els = Array.from(document.querySelectorAll<HTMLElement>(selector));
  return (
    els.find((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
    }) ?? null
  );
}

/** A short guided tour the first time someone uses the app. */
export function OnboardingTour() {
  const { value: done, save, isLoading, hasSavedValue } = useUserSetting<boolean>("onboarding-tour-done", false);
  const { data: profile } = useUserProfile();
  const name = (profile?.display_name?.trim() || deriveDefaultName(profile?.email)).split(" ")[0] || "there";
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // Steps whose target isn't on screen (e.g. sidebar hidden on a phone) are skipped
  const steps = STEPS.filter((s) => !s.target || typeof document === "undefined" || !!findVisible(s.target));
  const step = steps[Math.min(index, steps.length - 1)];

  useEffect(() => {
    if (isLoading || hasSavedValue || done) return;
    const t = window.setTimeout(() => setStarted(true), 900);
    return () => window.clearTimeout(t);
  }, [isLoading, hasSavedValue, done]);

  const measure = useCallback(() => {
    if (!step?.target) return setRect(null);
    const el = findVisible(step.target);
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useLayoutEffect(() => {
    if (!started) return;
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [started, index, measure]);

  if (!started || isLoading || done || hasSavedValue) return null;

  const finish = () => {
    save(true);
    setStarted(false);
  };
  const next = () => (index >= steps.length - 1 ? finish() : setIndex((i) => i + 1));
  const back = () => setIndex((i) => Math.max(0, i - 1));

  // Place the tooltip next to the highlighted element, inside the window
  const pad = 8;
  const cardW = Math.min(320, window.innerWidth - 24);
  let cardStyle: React.CSSProperties = { left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
  if (rect) {
    const spaceRight = window.innerWidth - rect.right;
    if (spaceRight > cardW + 24) {
      cardStyle = { left: rect.right + 16, top: Math.min(Math.max(12, rect.top), window.innerHeight - 220) };
    } else if (rect.left > cardW + 24) {
      cardStyle = { left: rect.left - cardW - 16, top: Math.min(Math.max(12, rect.top), window.innerHeight - 220) };
    } else {
      const below = rect.bottom + 16;
      cardStyle = {
        left: Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), window.innerWidth - cardW - 12),
        top: below + 200 < window.innerHeight ? below : Math.max(12, rect.top - 216),
      };
    }
  }

  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label="Welcome tour">
      {/* Dim everything except the highlighted element */}
      {rect ? (
        <div
          className="tour-spot pointer-events-none fixed rounded-2xl ring-2 ring-primary transition-all duration-300"
          style={{
            left: rect.left - pad,
            top: rect.top - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: "0 0 0 9999px rgba(0,0,0,.62)",
          }}
        />
      ) : (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px]" />
      )}

      <div key={index} className="tour-card fixed rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-2xl" style={{ width: cardW, ...cardStyle }}>
        <div className="mb-3 flex items-center gap-1">
          {steps.map((_, i) => (
            <span key={i} className={cn("h-1.5 rounded-full transition-all", i === index ? "w-5 bg-primary" : "w-1.5 bg-muted-foreground/30")} />
          ))}
        </div>
        <p className="font-display text-base font-semibold text-foreground">{step.title.replace("{name}", name)}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
        <div className="mt-5 flex items-center justify-between gap-2">
          <button onClick={finish} className="text-xs text-muted-foreground transition hover:text-foreground">
            Skip tour
          </button>
          <div className="flex items-center gap-2">
            {index > 0 && (
              <Button variant="ghost" size="sm" onClick={back} className="h-8 rounded-full px-3 text-xs">
                Back
              </Button>
            )}
            <Button size="sm" onClick={next} className="h-8 rounded-full px-4 text-xs font-semibold">
              {index === 0 ? "Show me" : index >= steps.length - 1 ? "Let's go" : "Next"}
            </Button>
          </div>
        </div>
      </div>
      <style>{`
        .tour-card { animation: tour-in .35s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes tour-in { from { opacity: 0; transform: translateY(8px) ${rect ? "" : "translate(-50%, -50%)"}; } to { opacity: 1; } }
        .tour-spot { animation: tour-pulse 2s ease-in-out infinite; }
        @keyframes tour-pulse { 0%,100% { outline: 0 solid transparent; } 50% { outline: 6px solid color-mix(in oklch, var(--primary) 25%, transparent); } }
      `}</style>
    </div>
  );
}
