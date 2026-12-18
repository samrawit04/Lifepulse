import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { apiClient } from "@/integrations/api/client";
import { cn } from "@/lib/utils";
import {
  ArrowRight,
  Bell,
  BookOpen,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Images,
  LayoutDashboard,
  Menu,
  NotebookText,
  Search,
  Smartphone,
  StickyNote,
  Wallet,
  X,
  Zap,
} from "lucide-react";

export const Route = createFileRoute("/")({
  component: Landing,
  head: () => ({
    meta: [
      { title: "LifePulse · Your whole life, in one calm workspace" },
      {
        name: "description",
        content:
          "Notes, tasks, calendar, budget, books and an AI assistant that knows your week. LifePulse replaces the six apps you juggle every day.",
      },
    ],
  }),
});

// ─── Small helpers ───────────────────────────────────────────────────────────

/** Fades/slides children in the first time they scroll into view. */
function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setShown(true);
          obs.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={cn(
        "transition-all duration-700 ease-out motion-reduce:transition-none",
        shown ? "translate-y-0 opacity-100" : "translate-y-8 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100",
        className
      )}
    >
      {children}
    </div>
  );
}

function PrimaryCta({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Link
      to="/auth"
      search={{ mode: "signup" }}
      className={cn(
        "group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-[0_10px_40px_-10px_var(--primary)] transition hover:-translate-y-0.5 hover:shadow-[0_16px_50px_-12px_var(--primary)]",
        className
      )}
    >
      <span className="lp-shine pointer-events-none absolute inset-0" />
      <span className="relative">{children}</span>
      <ArrowRight className="relative h-4 w-4 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

const MODULES: { icon: typeof Bot; title: string; text: string }[] = [
  { icon: NotebookText, title: "Notebooks", text: "Rich pages with tables, checklists, photos and voice notes." },
  { icon: StickyNote, title: "Sticky notes", text: "A board for quick thoughts you can drag, color and pin." },
  { icon: CheckCircle2, title: "Tasks & goals", text: "A task board plus daily, weekly, monthly and yearly goals." },
  { icon: CalendarDays, title: "Calendar", text: "Events and time blocks, with reminders before they start." },
  { icon: Wallet, title: "Expenses", text: "Log spending and income, set budgets, track who owes whom." },
  { icon: Bot, title: "AI assistant", text: "Ask about your week. It knows your tasks, notes and budget." },
  { icon: Clapperboard, title: "Watch", text: "Podcasts, talks and documentaries on topics you choose." },
  { icon: BookOpen, title: "Books", text: "Free classics in a built-in reader, with shelves to save more." },
];

// ─── Page ────────────────────────────────────────────────────────────────────

function Landing() {
  const navigate = useNavigate();
  const [checked, setChecked] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    apiClient.auth.getUser().then((user) => {
      if (!mounted) return;
      if (user) navigate({ to: "/dashboard", replace: true });
      else setChecked(true);
    });
    return () => {
      mounted = false;
    };
  }, [navigate]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!checked) return <div className="min-h-screen bg-background" />;

  const nav = [
    { href: "#features", label: "Features" },
    { href: "#ai", label: "AI assistant" },
  ];

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-background text-foreground">
      <LandingStyles />

      {/* Background: soft aurora + grid */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[1100px] overflow-hidden">
        <div className="lp-blob absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full bg-primary/25 blur-[120px]" />
        <div className="lp-blob lp-blob-2 absolute -right-32 top-20 h-[460px] w-[460px] rounded-full bg-emerald-300/15 blur-[120px]" />
        <div className="lp-blob lp-blob-3 absolute left-1/3 top-[420px] h-[380px] w-[380px] rounded-full bg-teal-400/15 blur-[120px]" />
        <div className="lp-grid absolute inset-0" />
      </div>

      {/* Nav */}
      <header
        className={cn(
          "fixed inset-x-0 top-0 z-50 transition-all duration-300",
          scrolled ? "border-b border-border/60 bg-background/75 backdrop-blur-xl" : "bg-transparent"
        )}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-6">
          <a href="#top" className="flex items-center gap-2.5">
            <img src="/logo.png" alt="" className="h-8 w-8 rounded-xl border border-white/10 object-cover" />
            <span className="font-display text-lg font-semibold">LifePulse</span>
          </a>
          <nav className="hidden items-center gap-1 md:flex">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="rounded-full px-3.5 py-2 text-sm text-muted-foreground transition hover:text-foreground">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/auth" className="hidden rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition hover:text-foreground sm:inline-flex">
              Sign in
            </Link>
            <Link
              to="/auth"
              search={{ mode: "signup" }}
              className="hidden rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background transition hover:opacity-90 sm:inline-flex"
            >
              Get started
            </Link>
            <button onClick={() => setMenuOpen((v) => !v)} className="grid h-10 w-10 place-items-center rounded-full md:hidden" aria-label="Menu">
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <div className="border-t border-border/60 bg-background/95 px-5 pb-5 pt-2 backdrop-blur-xl md:hidden">
            {nav.map((n) => (
              <a key={n.href} href={n.href} onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-3 text-base text-foreground">
                {n.label}
              </a>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Link to="/auth" className="rounded-full border border-border px-4 py-2.5 text-center text-sm font-medium">Sign in</Link>
              <Link to="/auth" search={{ mode: "signup" }} className="rounded-full bg-primary px-4 py-2.5 text-center text-sm font-semibold text-primary-foreground">
                Get started
              </Link>
            </div>
          </div>
        )}
      </header>

      <main id="top" className="relative">
        {/* ── Hero ── */}
        {/* Fills the first screen; everything else appears as you scroll */}
        <section className="mx-auto flex min-h-[100svh] max-w-6xl flex-col items-center justify-center px-5 pb-16 pt-24 text-center sm:px-6">
          <Reveal delay={80}>
            <h1 className="mx-auto max-w-4xl font-display text-[2.6rem] font-semibold leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl">
              Your whole life,
              <br />
              <span className="lp-gradient-text">in one calm workspace.</span>
            </h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg">
              Notes, tasks, calendar, money and books, with an AI assistant that actually knows your week.
              Stop switching between six apps. Start getting things done.
            </p>
          </Reveal>
          <Reveal delay={240}>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <PrimaryCta>Get started, it's free</PrimaryCta>
              <Link
                to="/auth"
                className="inline-flex items-center justify-center rounded-full border border-border bg-card/60 px-6 py-3 text-sm font-semibold text-foreground backdrop-blur transition hover:-translate-y-0.5 hover:border-primary/50 hover:text-primary"
              >
                Sign in
              </Link>
            </div>
          </Reveal>
        </section>

        {/* ── App preview ── */}
        <section className="mx-auto max-w-6xl px-5 pb-20 sm:px-6">
          <Reveal className="relative mx-auto max-w-5xl">
            <HeroMockup />
          </Reveal>
        </section>

        {/* ── What's inside ── */}
        <section aria-label="What's inside" className="mx-auto max-w-6xl px-5 pb-24 sm:px-6">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">What's inside</p>
            <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">Eight tools, one place</h2>
          </Reveal>
          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {MODULES.map(({ icon: Icon, title, text }, i) => (
              <Reveal key={title} delay={(i % 4) * 70}>
                <div className="flex h-full gap-3.5 rounded-2xl border border-border bg-card/40 p-4 transition hover:border-primary/40 hover:bg-card/70">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-foreground">{title}</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{text}</p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ── Problem → solution ── */}
        <section className="mx-auto max-w-6xl px-5 py-24 sm:px-6">
          <Reveal className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">One app instead of six</p>
            <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-5xl">
              Your day is scattered. <span className="text-muted-foreground">It doesn't have to be.</span>
            </h2>
          </Reveal>
          <div className="mt-14 grid gap-4 md:grid-cols-2">
            <Reveal>
              <div className="h-full rounded-3xl border border-border bg-card/40 p-6 sm:p-8">
                <p className="text-sm font-semibold text-muted-foreground">Before</p>
                <ul className="mt-5 space-y-3">
                  {["A notes app for ideas", "A to-do app for tasks", "A calendar for meetings", "A spreadsheet for money", "A reading app for books", "A chatbot that knows nothing about you"].map((t) => (
                    <li key={t} className="flex items-center gap-3 text-sm text-muted-foreground">
                      <X className="h-4 w-4 shrink-0 text-destructive/70" />
                      <span className="line-through decoration-muted-foreground/40">{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
            <Reveal delay={120}>
              <div className="relative h-full overflow-hidden rounded-3xl border border-primary/30 bg-primary/[0.06] p-6 sm:p-8">
                <div className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full bg-primary/20 blur-3xl" />
                <p className="relative text-sm font-semibold text-primary">With LifePulse</p>
                <ul className="relative mt-5 space-y-3">
                  {["Every note, task and event in one place", "Budget, income and debts next to your plans", "Reminders before things are due", "Free books to read right in the app", "An assistant that knows your week", "Synced on every device"].map((t) => (
                    <li key={t} className="flex items-center gap-3 text-sm text-foreground">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                        <Check className="h-3 w-3" />
                      </span>
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ── Bento features ── */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 pb-24 sm:px-6">
          <Reveal className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Features</p>
            <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-5xl">A closer look</h2>
            <p className="mt-4 text-muted-foreground">Tools that share one brain, so your notes know about your tasks and your budget knows about your plans.</p>
          </Reveal>

          <div className="mt-14 grid gap-4 md:grid-cols-6">
            <Bento className="md:col-span-4" icon={NotebookText} title="Notebooks that feel like paper" text="Rich pages with headings, tables, checklists, photos, voice notes and video. Paste from anywhere and the formatting stays.">
              <NotebookArt />
            </Bento>
            <Bento className="md:col-span-2" icon={StickyNote} title="A sticky board" text="Drop a thought anywhere. Drag, color and pin it.">
              <StickyArt />
            </Bento>
            <Bento className="md:col-span-2" icon={CheckCircle2} title="Tasks that move" text="Board or list, with priorities, time blocks and sub-tasks.">
              <TasksArt />
            </Bento>
            <Bento className="md:col-span-2" icon={CalendarDays} title="Your week at a glance" text="Events and time blocks with a live now-line.">
              <CalendarArt />
            </Bento>
            <Bento className="md:col-span-2" icon={Wallet} title="Money, sorted" text="Spending, income, budgets and who owes whom.">
              <MoneyArt />
            </Bento>
            <Bento className="md:col-span-3" icon={Clapperboard} title="Watch to grow" text="Podcasts, talks and documentaries picked around the topics you choose.">
              <WatchArt />
            </Bento>
            <Bento className="md:col-span-3" icon={BookOpen} title="Books to read" text="Free classics in a built-in reader, and shelves to save books for later.">
              <BooksArt />
            </Bento>
          </div>

        </section>

        {/* ── AI spotlight ── */}
        <section id="ai" className="relative scroll-mt-20 overflow-hidden border-y border-border/60 bg-muted/20 py-24">
          <div aria-hidden className="pointer-events-none absolute right-0 top-1/2 h-[500px] w-[500px] -translate-y-1/2 rounded-full bg-primary/15 blur-[120px]" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 sm:px-6 lg:grid-cols-2">
            <Reveal>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">AI assistant</p>
              <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-5xl">An assistant that has read your week.</h2>
              <p className="mt-5 text-muted-foreground">
                Ask what to focus on, whether you're overspending, or what you promised someone on Tuesday. It sees your tasks, notes, events
                and budget, and it remembers your past conversations.
              </p>
              <ul className="mt-7 space-y-3 text-sm">
                {["Weekly review with honest, specific feedback", "Plans your day around what's due", "Remembers past chats across devices", "Full-screen mode when you want to think"].map((t) => (
                  <li key={t} className="flex items-center gap-3">
                    <Zap className="h-4 w-4 shrink-0 text-primary" /> {t}
                  </li>
                ))}
              </ul>
              <div className="mt-8">
                <PrimaryCta>Try the assistant</PrimaryCta>
              </div>
            </Reveal>
            <Reveal delay={150}>
              <ChatMock />
            </Reveal>
          </div>
        </section>

      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="" className="h-6 w-6 rounded-lg object-cover" />
            <span className="font-display font-semibold text-foreground">LifePulse</span>
            <span>· {new Date().getFullYear()}</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#features" className="hover:text-foreground">Features</a>
            <Link to="/auth" className="hover:text-foreground">Sign in</Link>
            <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

// ─── Hero product mockup ─────────────────────────────────────────────────────

function HeroMockup() {
  const nav = [
    { i: LayoutDashboard, l: "Dashboard", a: true },
    { i: StickyNote, l: "Sticky Notes" },
    { i: NotebookText, l: "Notebooks" },
    { i: CalendarDays, l: "Calendar" },
    { i: CheckCircle2, l: "Tasks" },
    { i: Wallet, l: "Expenses" },
    { i: Clapperboard, l: "Watch" },
    { i: BookOpen, l: "Books" },
    { i: Images, l: "Reflections" },
  ];
  const todo = [
    { t: "Send proposal to Lina", m: "Overdue · was due Mar 8", p: "High", over: true },
    { t: "Team standup", m: "Today · 9:30 AM", p: "Medium" },
    { t: "Review March budget", m: "Due today", p: "Low" },
  ];
  return (
    <div className="relative">
      <div aria-hidden className="absolute -inset-x-10 -bottom-10 top-10 rounded-[3rem] bg-primary/20 blur-3xl" />
      <div className="lp-tilt relative overflow-hidden rounded-2xl border border-white/10 bg-background/95 text-left shadow-2xl backdrop-blur-xl sm:rounded-3xl">
        <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] lg:grid-cols-[200px_1fr]">
          {/* Sidebar */}
          <aside className="hidden flex-col border-r border-border/70 bg-sidebar/60 p-3 sm:flex">
            <div className="mb-3 flex items-center gap-2 px-1">
              <img src="/logo.png" alt="" className="h-6 w-6 rounded-lg object-cover" />
              <span className="font-display text-xs font-semibold">LifePulse</span>
              <Bell className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
            </div>
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-border/60 bg-muted/40 px-2 py-1.5 text-[10px] text-muted-foreground">
              <Search className="h-3 w-3" /> Search everything…
            </div>
            {nav.map(({ i: I, l, a }) => (
              <div key={l} className={cn("mb-0.5 flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px]", a ? "bg-primary/10 font-semibold text-foreground" : "text-muted-foreground")}>
                <I className={cn("h-3.5 w-3.5", a && "text-primary")} /> {l}
              </div>
            ))}
            <div className="mt-auto flex items-center gap-2 border-t border-border/60 px-1 pt-3">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/20 text-[9px] font-bold text-primary">SA</span>
              <span className="text-[10px] font-medium">Sara</span>
            </div>
          </aside>

          {/* Dashboard */}
          <div className="p-4 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] text-muted-foreground sm:text-xs">Monday, March 9, 2026</p>
                <p className="mt-1 font-display text-lg font-semibold sm:text-2xl">
                  Good morning, <span className="text-primary">Sara</span>
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[10px] font-semibold text-primary">5-day streak</span>
            </div>

            <div className="mt-3 flex items-center gap-3 rounded-xl border border-primary/25 bg-card/60 px-3 py-2.5">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-primary to-emerald-600 font-serif text-sm font-bold text-primary-foreground">"</span>
              <div className="min-w-0">
                <p className="text-[8px] font-bold uppercase tracking-[0.2em] text-primary">My slogan</p>
                <p className="truncate text-[12px] text-foreground sm:text-sm" style={{ fontFamily: "Georgia, serif" }}>Small steps every day add up 🌱</p>
              </div>
            </div>

            <div className="mt-3 grid gap-3 lg:grid-cols-3">
              <div className="rounded-xl border border-border/70 bg-card/50 p-3 lg:col-span-2">
                <p className="text-[12px] font-semibold">Today's focus</p>
                <p className="text-[10px] text-muted-foreground">3 tasks to do · 2 things on your schedule</p>
                <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-semibold">To do <span className="ml-1 rounded-full bg-muted px-1.5 text-[9px] text-muted-foreground">3</span></p>
                    {todo.map((r) => (
                      <div key={r.t} className="flex items-center gap-2 rounded-lg border border-border/70 bg-background/50 px-2 py-1.5">
                        <span className="h-3 w-3 shrink-0 rounded border-2 border-muted-foreground/40" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11px] font-medium">{r.t}</p>
                          <p className={cn("text-[9px]", r.over ? "text-destructive" : "text-muted-foreground")}>{r.m}</p>
                        </div>
                        <span className={cn("rounded px-1 py-0.5 text-[8px] font-semibold", r.p === "High" ? "bg-destructive/15 text-destructive" : r.p === "Medium" ? "bg-amber-500/15 text-amber-500" : "bg-muted text-muted-foreground")}>{r.p}</span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-semibold">Schedule <span className="ml-1 rounded-full bg-muted px-1.5 text-[9px] text-muted-foreground">2</span></p>
                    <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/[0.07] px-2 py-2">
                      <span className="w-12 text-[10px] font-semibold text-primary">10:30 AM</span>
                      <span className="flex-1 truncate text-[11px] font-medium">Team sync</span>
                      <span className="text-[8px] font-semibold uppercase text-primary">in 15 min</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-background/50 px-2 py-2">
                      <span className="w-12 text-[10px] font-semibold text-muted-foreground">2:00 PM</span>
                      <span className="flex-1 truncate text-[11px] font-medium">Coffee with Abebe</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border/70 bg-card/50 p-3">
                <p className="text-[12px] font-semibold">This week</p>
                <div className="mt-2 flex items-center gap-3">
                  <svg viewBox="0 0 36 36" className="h-14 w-14 -rotate-90">
                    <circle cx="18" cy="18" r="15" fill="none" className="stroke-muted" strokeWidth="4" />
                    <circle cx="18" cy="18" r="15" fill="none" className="lp-grow stroke-primary" strokeWidth="4" strokeLinecap="round" strokeDasharray="94.2" strokeDashoffset="31" />
                  </svg>
                  <div>
                    <p className="font-display text-xl font-semibold">14</p>
                    <p className="text-[10px] text-muted-foreground">tasks done</p>
                    <p className="text-[10px] font-medium text-emerald-500">+4 vs last week</p>
                  </div>
                </div>
                <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
                  {[["5d", "Streak"], ["6/7", "Active"], ["9d", "Best"]].map(([v, l]) => (
                    <div key={l} className="rounded-lg border border-border/60 bg-background/40 py-1.5">
                      <p className="text-[12px] font-semibold">{v}</p>
                      <p className="text-[8px] text-muted-foreground">{l}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <p className="mt-4 text-[11px] font-semibold">Pinned notes</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {[
                ["bg-note-yellow", "Call the insurer before Friday"],
                ["bg-note-blue", "Ideas: landing hero, testimonials"],
                ["bg-note-green", "Gym 6pm"],
              ].map(([c, t]) => (
                <div key={t} className={cn("h-16 rounded-xl p-2 text-[10px] font-medium text-black/75 shadow-note", c)}>{t}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Bento card + illustrations ──────────────────────────────────────────────

function Bento({ className, icon: Icon, title, text, children }: { className?: string; icon: typeof Bot; title: string; text: string; children: ReactNode }) {
  return (
    <Reveal className={cn("h-full", className)}>
      <div className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-border bg-card/50 p-6 transition duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-[0_20px_60px_-25px_var(--primary)]">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
            <Icon className="h-[18px] w-[18px]" />
          </div>
          <h3 className="font-display text-base font-semibold">{title}</h3>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">{text}</p>
        <div className="mt-5 flex-1">{children}</div>
      </div>
    </Reveal>
  );
}

function NotebookArt() {
  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 bg-background/60">
      {/* toolbar, like the real editor */}
      <div className="flex items-center gap-1 border-b border-border/60 px-3 py-2 text-muted-foreground">
        <span className="rounded-md border border-border/70 px-2 py-0.5 text-[10px]">Normal text</span>
        {["B", "I", "U"].map((t) => (
          <span key={t} className={cn("grid h-6 w-6 place-items-center rounded-md text-[11px]", t === "B" && "font-bold", t === "I" && "italic", t === "U" && "underline")}>{t}</span>
        ))}
        <span className="mx-1 h-4 w-px bg-border" />
        <span className="grid h-6 w-6 place-items-center rounded-md"><CheckCircle2 className="h-3.5 w-3.5" /></span>
        <span className="grid h-6 w-6 place-items-center rounded-md text-[11px]">≡</span>
      </div>
      {/* the page */}
      <div className="px-5 py-4">
        <p className="font-display text-lg font-semibold">Monday planning</p>
        <p className="text-[9px] uppercase tracking-widest text-muted-foreground">Monday, Mar 9 · 2026</p>
        <p className="mt-3 text-[13px] font-semibold">This week</p>
        <ul className="mt-1.5 space-y-1.5 text-[12px]">
          {[
            ["Finish the client proposal", true],
            ["Read 20 pages every evening", true],
            ["Plan Sunday family lunch", false],
          ].map(([t, done]) => (
            <li key={t as string} className="flex items-center gap-2">
              <span className={cn("grid h-3.5 w-3.5 place-items-center rounded border", done ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50")}>
                {done && <Check className="h-2.5 w-2.5" />}
              </span>
              <span className={cn(done && "text-muted-foreground line-through")}>{t}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
          Mornings are for deep work. Keep afternoons for calls and errands.
        </p>
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/15 text-primary">▶</span>
          <div className="h-1 flex-1 rounded-full bg-muted"><div className="h-full w-1/3 rounded-full bg-primary" /></div>
          <span className="text-[10px] text-muted-foreground">Voice note · 0:42</span>
        </div>
      </div>
    </div>
  );
}

function StickyArt() {
  return (
    <div className="relative h-36">
      <div className="lp-float absolute left-2 top-2 w-28 rotate-[-6deg] rounded-xl bg-note-pink p-2.5 text-[11px] text-black/80 shadow-note">Call mom on Sunday</div>
      <div className="lp-float lp-float-2 absolute right-2 top-6 w-28 rotate-[5deg] rounded-xl bg-note-blue p-2.5 text-[11px] text-black/80 shadow-note">Book flights</div>
      <div className="lp-float lp-float-3 absolute bottom-0 left-10 w-32 rotate-[-2deg] rounded-xl bg-note-yellow p-2.5 text-[11px] text-black/80 shadow-note">Read 20 pages a day</div>
    </div>
  );
}

function TasksArt() {
  return (
    <div className="grid grid-cols-2 gap-2 text-[10px]">
      {[["To do", ["Write intro", "Pay rent"]], ["Done", ["Plan week"]]].map(([col, items]) => (
        <div key={col as string} className="rounded-xl border border-border/70 bg-background/50 p-2">
          <p className="mb-1.5 font-semibold text-muted-foreground">{col as string}</p>
          {(items as string[]).map((t) => (
            <div key={t} className={cn("mb-1 rounded-lg border border-border/60 bg-card px-2 py-1.5", col === "Done" && "text-muted-foreground line-through")}>{t}</div>
          ))}
        </div>
      ))}
    </div>
  );
}

function CalendarArt() {
  return (
    <div className="relative grid h-32 grid-cols-5 gap-1 rounded-xl border border-border/70 bg-background/50 p-2">
      {["M", "T", "W", "T", "F"].map((d, i) => (
        <div key={i} className="relative rounded-md bg-muted/40">
          <span className="absolute left-1 top-0.5 text-[9px] text-muted-foreground">{d}</span>
          {i === 1 && <div className="absolute inset-x-0.5 top-6 h-8 rounded bg-primary/60" />}
          {i === 3 && <div className="absolute inset-x-0.5 top-12 h-10 rounded bg-amber-400/60" />}
          {i === 0 && <div className="absolute inset-x-0.5 top-16 h-6 rounded bg-sky-400/60" />}
        </div>
      ))}
      <div className="lp-nowline pointer-events-none absolute inset-x-2 top-[58%] h-px bg-red-500">
        <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-red-500" />
      </div>
    </div>
  );
}

function MoneyArt() {
  return (
    <div className="space-y-2 text-[11px]">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-border/70 bg-background/50 p-2.5">
          <p className="text-muted-foreground">Income</p>
          <p className="font-display text-sm font-semibold text-emerald-500">+25,000</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-background/50 p-2.5">
          <p className="text-muted-foreground">Spent</p>
          <p className="font-display text-sm font-semibold">12,480</p>
        </div>
      </div>
      <div className="rounded-xl border border-border/70 bg-background/50 p-2.5">
        <div className="flex justify-between"><span>Food</span><span className="text-muted-foreground">68%</span></div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="lp-grow h-full rounded-full bg-primary" style={{ width: "68%" }} /></div>
      </div>
    </div>
  );
}

function WatchArt() {
  return (
    <div className="flex gap-2 overflow-hidden">
      {["Documentaries", "Learning", "Podcasts", "Focus music"].map((t, i) => (
        <div key={t} className="w-36 shrink-0">
          <div className="relative aspect-video overflow-hidden rounded-xl" style={{ background: `linear-gradient(135deg, oklch(0.6 0.12 ${150 + i * 30}), oklch(0.35 0.08 ${180 + i * 30}))` }}>
            <div className="absolute inset-0 grid place-items-center">
              <div className="grid h-8 w-8 place-items-center rounded-full bg-white/90">
                <div className="ml-0.5 h-0 w-0 border-y-[6px] border-l-[9px] border-y-transparent border-l-black/80" />
              </div>
            </div>
          </div>
          <p className="mt-1.5 truncate text-[11px] font-medium">{t}</p>
        </div>
      ))}
    </div>
  );
}

function BooksArt() {
  const books = [
    ["Meditations", "Marcus Aurelius", 160],
    ["The Art of War", "Sun Tzu", 30],
    ["Walden", "Thoreau", 220],
    ["As a Man Thinketh", "James Allen", 280],
  ] as const;
  return (
    <div className="flex gap-3 overflow-hidden">
      {books.map(([t, a, hue]) => (
        <div
          key={t}
          className="relative flex aspect-[2/3] w-24 shrink-0 flex-col justify-between overflow-hidden rounded-md p-2.5 text-center shadow-[0_6px_18px_-6px_rgba(0,0,0,.5)]"
          style={{ background: `linear-gradient(155deg, oklch(0.42 0.09 ${hue}), oklch(0.27 0.06 ${(hue + 25) % 360}))` }}
        >
          <div className="pointer-events-none absolute inset-y-0 left-0 w-[7%] bg-gradient-to-r from-black/35 to-transparent" />
          <div className="pointer-events-none absolute inset-[6%] rounded-sm border border-white/25" />
          <p className="relative mt-4 text-[11px] font-semibold leading-snug text-white" style={{ fontFamily: "Georgia, serif" }}>{t}</p>
          <p className="relative text-[7px] uppercase tracking-widest text-white/70">{a}</p>
        </div>
      ))}
    </div>
  );
}

// ─── Chat mock with typing animation ─────────────────────────────────────────

const CHAT_REPLY =
  "You have 3 things due today. Start with the proposal for Lina (high priority, due at 2 PM), then the budget review. You've spent 68% of your food budget with 10 days left, so maybe cook at home this week.";

function ChatMock() {
  const ref = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState(0);
  const [start, setStart] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => e.isIntersecting && setStart(true), { threshold: 0.4 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!start) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setTyped(CHAT_REPLY.length);
      return;
    }
    let i = 0;
    const id = window.setInterval(() => {
      i += 2;
      setTyped(Math.min(i, CHAT_REPLY.length));
      if (i >= CHAT_REPLY.length) window.clearInterval(id);
    }, 22);
    return () => window.clearInterval(id);
  }, [start]);

  return (
    <div ref={ref} className="overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
      <div className="flex items-center gap-2.5 bg-gradient-to-r from-emerald-700 to-emerald-500 px-4 py-3 text-white">
        <div className="grid h-8 w-8 place-items-center rounded-xl bg-white/20">
          <Bot className="h-4 w-4" />
        </div>
        <div>
          <p className="text-sm font-semibold">LifePulse AI</p>
          <p className="text-[10px] text-white/80">{typed < CHAT_REPLY.length && start ? "Thinking…" : "Knows your week"}</p>
        </div>
      </div>
      <div className="space-y-3 bg-muted/30 p-4 sm:p-5">
        <div className="flex justify-end">
          <div className="max-w-[80%] rounded-2xl rounded-tr-sm bg-emerald-600 px-3.5 py-2.5 text-sm text-white">What should I focus on today?</div>
        </div>
        <div className="flex gap-2">
          <div className="mt-1 grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
            <Bot className="h-3.5 w-3.5" />
          </div>
          <div className="min-h-[96px] max-w-[85%] rounded-2xl rounded-tl-sm border border-border bg-card px-3.5 py-2.5 text-sm leading-relaxed">
            {CHAT_REPLY.slice(0, typed)}
            {typed < CHAT_REPLY.length && <span className="lp-caret ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 bg-primary" />}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          {["Review my week", "Am I spending too much?", "Summarize my notes"].map((s) => (
            <span key={s} className="rounded-full border border-border bg-card px-3 py-1.5 text-[11px] text-muted-foreground">{s}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Animations (scoped to the landing page) ─────────────────────────────────

function LandingStyles() {
  return (
    <style>{`
      .lp-gradient-text {
        background: linear-gradient(100deg, var(--primary), oklch(0.85 0.12 140), var(--primary));
        background-size: 200% auto;
        -webkit-background-clip: text; background-clip: text; color: transparent;
        animation: lp-gradient 6s linear infinite;
      }
      @keyframes lp-gradient { to { background-position: 200% center; } }

      .lp-grid {
        background-image: linear-gradient(to right, color-mix(in oklab, var(--foreground) 6%, transparent) 1px, transparent 1px),
          linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 6%, transparent) 1px, transparent 1px);
        background-size: 56px 56px;
        mask-image: radial-gradient(ellipse 70% 60% at 50% 30%, #000 40%, transparent 100%);
        -webkit-mask-image: radial-gradient(ellipse 70% 60% at 50% 30%, #000 40%, transparent 100%);
      }

      .lp-blob { animation: lp-blob 18s ease-in-out infinite; }
      .lp-blob-2 { animation-delay: -6s; animation-duration: 22s; }
      .lp-blob-3 { animation-delay: -12s; animation-duration: 26s; }
      @keyframes lp-blob {
        0%, 100% { transform: translate(0, 0) scale(1); }
        33% { transform: translate(40px, -30px) scale(1.08); }
        66% { transform: translate(-30px, 20px) scale(0.95); }
      }

      .lp-float { animation: lp-float 7s ease-in-out infinite; }
      .lp-float-2 { animation-delay: -2.5s; }
      .lp-float-3 { animation-delay: -5s; }
      @keyframes lp-float {
        0%, 100% { translate: 0 0; }
        50% { translate: 0 -12px; }
      }

      .lp-tilt { transform: perspective(1600px) rotateX(8deg); transform-origin: top center; transition: transform .8s cubic-bezier(.2,.8,.2,1); }
      .lp-tilt:hover { transform: perspective(1600px) rotateX(0deg); }

      .lp-bar { transform-origin: bottom; animation: lp-bar 1.2s cubic-bezier(.2,.8,.2,1) both; }
      @keyframes lp-bar { from { transform: scaleY(0); } }
      .lp-grow { animation: lp-grow 1.6s cubic-bezier(.2,.8,.2,1) both; }
      @keyframes lp-grow { from { width: 0 !important; } }

      .lp-nowline { animation: lp-now 6s ease-in-out infinite alternate; }
      @keyframes lp-now { from { top: 40%; } to { top: 70%; } }

      .lp-marquee-mask {
        mask-image: linear-gradient(to right, transparent, #000 10%, #000 90%, transparent);
        -webkit-mask-image: linear-gradient(to right, transparent, #000 10%, #000 90%, transparent);
      }

      .lp-shine::after {
        content: ""; position: absolute; inset: 0; transform: translateX(-120%);
        background: linear-gradient(110deg, transparent 30%, rgba(255,255,255,.35) 50%, transparent 70%);
        animation: lp-shine 3.5s ease-in-out infinite;
      }
      @keyframes lp-shine { 60%, 100% { transform: translateX(120%); } }

      .lp-caret { animation: lp-caret 1s steps(1) infinite; }
      @keyframes lp-caret { 50% { opacity: 0; } }

      @media (prefers-reduced-motion: reduce) {
        .lp-gradient-text, .lp-blob, .lp-float, .lp-bar, .lp-grow, .lp-nowline, .lp-marquee, .lp-shine::after, .lp-caret { animation: none !important; }
        .lp-tilt { transform: none; }
      }
      html { scroll-behavior: smooth; }
    `}</style>
  );
}
