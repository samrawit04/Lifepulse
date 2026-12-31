import { createFileRoute } from "@tanstack/react-router";
import { createContext, useContext, useMemo, useState } from "react";
import {
  format, startOfMonth, isSameMonth, subMonths,
  startOfDay, endOfDay, startOfWeek, endOfWeek,
  isWithinInterval, eachDayOfInterval, subDays, isToday, isYesterday, differenceInCalendarDays,
} from "date-fns";
import { Plus, Trash2, Pencil, ChevronLeft, ChevronRight, Search, X, ShoppingBag, Check, Loader2, ArrowDownLeft, ArrowUpRight, HandCoins } from "lucide-react";
import { toast } from "sonner";
import {
  useCreateExpense,
  useDeleteExpense,
  useExpenses,
  useCategoryBudgets,
  useUpsertCategoryBudgets,
  useUpdateExpense,
} from "@/hooks/use-expenses";
import { useUserSetting } from "@/hooks/use-user-setting";
import {
  useAddDebtPayment,
  useCreateDebt,
  useCreateIncome,
  useDebts,
  useDeleteDebt,
  useDeleteDebtPayment,
  useDeleteIncome,
  useIncomes,
  useUpdateDebt,
  useUpdateIncome,
  type Debt,
  type DebtDirection,
  type Income,
} from "@/hooks/use-money";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  usePlannedPurchases,
  useCreatePlannedPurchase,
  useUpdatePlannedPurchase,
  useDeletePlannedPurchase,
  type PlannedPurchase,
} from "@/hooks/use-planned-purchases";
import { EXPENSE_CATEGORIES, type Expense } from "@/lib/lifeos-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";

export const Route = createFileRoute("/_authenticated/expenses")({
  component: ExpensesPage,
});

type Tab = "log" | "insights" | "plan";
type PlanPeriod = "month" | "week";
const WEEK_OPTS = { weekStartsOn: 1 as const }; // weeks run Monday to Sunday

const CURRENCY = "Birr";
const NO_BUDGETS: Record<string, number> = {};
const NO_CUSTOM: string[] = [];
/** Built-in categories (the old catch-all "Other" is replaced by user-made categories). */
const BUILT_IN_CATEGORIES = EXPENSE_CATEGORIES.map((c) => c.value as string).filter((c) => c !== "Other");

type ExpenseUi = {
  categories: string[];
  customCategories: string[];
  addCategory: (name: string) => string | null;
  removeCategory: (name: string) => void;
  renameCategory: (from: string, to: string) => Promise<string | null>;
  onEdit: (e: Expense) => void;
};
const ExpenseUiCtx = createContext<ExpenseUi | null>(null);
const useExpenseUi = () => useContext(ExpenseUiCtx)!;

function money(n: number, decimals = 2) {
  return n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function dayLabel(d: Date) {
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  return format(d, "EEE, MMM d");
}

function ExpensesPage() {
  const { data: expenses = [] } = useExpenses();
  const create = useCreateExpense();
  const del = useDeleteExpense();
  const { data: plannedPurchases = [] } = usePlannedPurchases();
  const createPurchase = useCreatePlannedPurchase();
  const updatePurchase = useUpdatePlannedPurchase();
  const deletePurchase = useDeletePlannedPurchase();
  const { data: budgetData } = useCategoryBudgets();
  const upsertBudgets = useUpsertCategoryBudgets();
  const updateExpense = useUpdateExpense();

  // Categories: the user's own list (add, rename, delete). Until they change it,
  // it starts as the built-ins plus any they added earlier.
  const { value: legacyCustom } = useUserSetting<string[]>("expense-categories", NO_CUSTOM);
  const { value: savedList, save: saveList, hasSavedValue: hasList } = useUserSetting<string[] | null>("expense-category-list", null);
  const categories = useMemo(() => {
    if (hasList && savedList) return savedList;
    const out = [...BUILT_IN_CATEGORIES];
    for (const c of legacyCustom) if (!out.some((x) => x.toLowerCase() === c.toLowerCase())) out.push(c);
    return out;
  }, [hasList, savedList, legacyCustom]);
  // Every category can now be removed or renamed
  const customCategories = categories;

  const addCategory = (raw: string): string | null => {
    const name = raw.trim().replace(/\s+/g, " ");
    if (!name) return null;
    if (name.length > 40) {
      toast.error("Keep category names under 40 characters");
      return null;
    }
    const existing = categories.find((c) => c.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    saveList([...categories, name]);
    toast.success(`Category "${name}" added`);
    return name;
  };

  /** Budgets (monthly and weekly) follow a renamed or deleted category. */
  const moveBudgets = (from: string, to: string | null) => {
    const shift = (b: Record<string, number>) => {
      if (!(from in b)) return null;
      const next = { ...b };
      const v = next[from];
      delete next[from];
      if (to) next[to] = (next[to] ?? 0) + v;
      return next;
    };
    const m = shift(categoryBudgets);
    if (m) upsertBudgets.mutate(m);
    const w = shift(weeklyRaw);
    if (w) saveWeeklyBudgets(w);
  };

  const removeCategory = (name: string) => {
    saveList(categories.filter((c) => c !== name));
    moveBudgets(name, null);
    toast.success(`Category "${name}" deleted. Past expenses keep their label.`);
  };

  const renameCategory = async (from: string, raw: string): Promise<string | null> => {
    const to = raw.trim().replace(/\s+/g, " ");
    if (!to || to === from) return from;
    if (to.length > 40) {
      toast.error("Keep category names under 40 characters");
      return null;
    }
    if (categories.some((c) => c !== from && c.toLowerCase() === to.toLowerCase())) {
      toast.error(`You already have a category called "${to}"`);
      return null;
    }
    saveList(categories.map((c) => (c === from ? to : c)));
    moveBudgets(from, to);
    // Move past expenses and planned purchases to the new name
    const exps = expenses.filter((e) => e.category === from);
    const buys = plannedPurchases.filter((p) => p.category === from);
    await Promise.all([
      ...exps.map((e) => updateExpense.mutateAsync({ id: e.id, patch: { category: to } }).catch(() => {})),
      ...buys.map((b) => updatePurchase.mutateAsync({ id: b.id, patch: { category: to } }).catch(() => {})),
    ]);
    toast.success(`Renamed to "${to}"${exps.length ? ` · ${exps.length} expense${exps.length === 1 ? "" : "s"} updated` : ""}`);
    return to;
  };

  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>("log");
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);
  const [confirmDeleteWishlistId, setConfirmDeleteWishlistId] = useState<string | null>(null);

  // Category budgets come only from the API (no made-up defaults)
  const categoryBudgets = useMemo(() => {
    const raw = budgetData ?? NO_BUDGETS;
    return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v)])) as Record<string, number>;
  }, [budgetData]);
  const monthlyBudget = useMemo(() => Object.values(categoryBudgets).reduce((s, v) => s + v, 0), [categoryBudgets]);

  // Weekly plan: its own limits per category, saved on the user's account
  const { value: weeklyRaw, save: saveWeeklyBudgets } = useUserSetting<Record<string, number>>("weekly-category-budgets", NO_BUDGETS);
  const weeklyBudgets = useMemo(
    () => Object.fromEntries(Object.entries(weeklyRaw).map(([k, v]) => [k, Number(v)]).filter(([, v]) => (v as number) > 0)) as Record<string, number>,
    [weeklyRaw]
  );
  // Which plan the Plan tab shows (so "Edit plan" from pacing opens the right one)
  const [planPeriod, setPlanPeriod] = useState<PlanPeriod>("month");

  const now = useMemo(() => new Date(), []);
  const monthStart = startOfMonth(now);
  const lastMonthStart = startOfMonth(subMonths(now, 1));

  const thisMonthExpenses = useMemo(
    () => expenses.filter((e) => isSameMonth(new Date(e.occurred_at), monthStart)),
    [expenses, monthStart]
  );
  const spentByCategoryThisMonth = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of thisMonthExpenses) m[e.category] = (m[e.category] ?? 0) + Number(e.amount);
    return m;
  }, [thisMonthExpenses]);

  const weekStart = useMemo(() => startOfWeek(now, WEEK_OPTS), [now]);
  const spentByCategoryThisWeek = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of expenses) {
      const d = new Date(e.occurred_at);
      if (d >= weekStart && d <= endOfDay(now)) m[e.category] = (m[e.category] ?? 0) + Number(e.amount);
    }
    return m;
  }, [expenses, weekStart, now]);

  const handleDeleteExpense = (id: string) => {
    del.mutate(id, {
      onSuccess: () => toast.success("Expense deleted"),
      onError: (err) => toast.error(err.message || "Failed to delete expense"),
    });
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "log", label: "Log" },
    { id: "insights", label: "Insights" },
    { id: "plan", label: "Plan" },
  ];

  return (
    <ExpenseUiCtx.Provider value={{ categories, customCategories, addCategory, removeCategory, renameCategory, onEdit: setEditingExpense }}>
    <div className="mx-auto max-w-6xl px-3 sm:px-6 py-3 sm:py-10">
      <header className="mb-4 sm:mb-8 flex flex-wrap items-center justify-between gap-4 sm:gap-6">
        <h1 className="mt-1.5 sm:mt-3 font-display text-xl sm:text-3xl font-semibold text-foreground">Expenses</h1>
        <div className="flex border border-white/10 bg-white/[0.02] p-1 rounded-xl text-xs gap-1 overflow-x-auto scrollbar-none max-w-full">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={cn(
                "px-3.5 py-1.5 rounded-lg font-semibold transition-all whitespace-nowrap",
                activeTab === t.id ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      {activeTab === "log" && (
        <LogTab expenses={expenses} onCreate={create} onDelete={(id) => setConfirmDeleteExpenseId(id)} deleting={del.isPending} />
      )}

      {activeTab === "insights" && (
        <InsightsTab
          now={now}
          expenses={expenses}
          monthStart={monthStart}
          lastMonthStart={lastMonthStart}
          weekStart={weekStart}
          categoryBudgets={categoryBudgets}
          weeklyBudgets={weeklyBudgets}
          onEditPlan={(period) => {
            setPlanPeriod(period);
            setActiveTab("plan");
          }}
          onDelete={(id) => setConfirmDeleteExpenseId(id)}
        />
      )}

      {activeTab === "plan" && (
        <PlannedTab
          categoryBudgets={categoryBudgets}
          monthlyBudget={monthlyBudget}
          spentByCategory={spentByCategoryThisMonth}
          weeklyBudgets={weeklyBudgets}
          spentByCategoryWeek={spentByCategoryThisWeek}
          period={planPeriod}
          onPeriodChange={setPlanPeriod}
          onSaveWeekly={(next, done) => {
            saveWeeklyBudgets(next);
            toast.success("Weekly plan saved");
            done();
          }}
          plannedPurchases={plannedPurchases}
          savingBudgets={upsertBudgets.isPending}
          onSaveBudgets={(next, done) =>
            upsertBudgets.mutate(next, {
              onSuccess: () => {
                toast.success("Budget plan saved");
                done();
              },
              onError: (err) => toast.error(err.message || "Failed to save budget plan"),
            })
          }
          onAddPurchase={(input, done) =>
            createPurchase.mutate(input, {
              onSuccess: () => {
                toast.success("Planned purchase added");
                done();
              },
              onError: (err) => toast.error(err.message),
            })
          }
          onBuy={(item) =>
            create.mutate(
              { amount: item.amount, category: item.category, note: item.name },
              {
                onSuccess: () => {
                  updatePurchase.mutate({ id: item.id, patch: { purchased: true } }, { onError: (err) => toast.error(err.message) });
                  toast.success(`Bought "${item.name}" — added to today's expenses`);
                },
                onError: (err) => toast.error(err.message),
              }
            )
          }
          onDelete={(id) => setConfirmDeleteWishlistId(id)}
        />
      )}

      <ConfirmDeleteDialog
        open={confirmDeleteExpenseId !== null}
        onOpenChange={(o) => !o && setConfirmDeleteExpenseId(null)}
        title="Delete this expense?"
        description="This expense record will be permanently deleted."
        confirmLabel="Delete Expense"
        onConfirm={() => {
          if (confirmDeleteExpenseId) {
            handleDeleteExpense(confirmDeleteExpenseId);
            setConfirmDeleteExpenseId(null);
          }
        }}
      />

      <ConfirmDeleteDialog
        open={confirmDeleteWishlistId !== null}
        onOpenChange={(o) => !o && setConfirmDeleteWishlistId(null)}
        title="Delete planned purchase?"
        description="This item will be permanently removed from your list."
        confirmLabel="Remove Item"
        onConfirm={() => {
          if (confirmDeleteWishlistId) {
            deletePurchase.mutate(confirmDeleteWishlistId, {
              onSuccess: () => toast.success("Item removed"),
              onError: (err) => toast.error(err.message),
            });
            setConfirmDeleteWishlistId(null);
          }
        }}
      />

      <EditExpenseDialog
        expense={editingExpense}
        saving={updateExpense.isPending}
        onClose={() => setEditingExpense(null)}
        onSave={(patch) => {
          if (!editingExpense) return;
          updateExpense.mutate(
            { id: editingExpense.id, patch },
            {
              onSuccess: () => {
                toast.success("Expense updated");
                setEditingExpense(null);
              },
              onError: (err) => toast.error(err.message || "Couldn't update expense"),
            }
          );
        }}
      />
    </div>
    </ExpenseUiCtx.Provider>
  );
}

// ─── Tab 1: Log spend ────────────────────────────────────────────────────────

type LogMode = "spent" | "income" | "debt";

const BUILT_IN_SOURCES = ["Salary", "Freelance", "Business", "Gift", "Refund"];
const NO_SOURCES: string[] = [];

function LogTab({
  expenses,
  onCreate,
  onDelete,
  deleting,
}: {
  expenses: Expense[];
  onCreate: ReturnType<typeof useCreateExpense>;
  onDelete: (id: string) => void;
  deleting: boolean;
}) {
  const [mode, setMode] = useState<LogMode>("spent");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string>("Food");
  const [source, setSource] = useState<string>("Salary");
  const [note, setNote] = useState("");
  const [direction, setDirection] = useState<DebtDirection>("i_owe");
  const [person, setPerson] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [selectedDate, setSelectedDate] = useState<Date>(() => startOfDay(new Date()));

  const { data: incomes = [] } = useIncomes();
  const { data: debts = [] } = useDebts();
  const createIncome = useCreateIncome();
  const createDebt = useCreateDebt();
  const deleteIncome = useDeleteIncome();
  const [editingIncome, setEditingIncome] = useState<Income | null>(null);
  const [openDebt, setOpenDebt] = useState<Debt | null>(null);
  const [confirmIncomeId, setConfirmIncomeId] = useState<string | null>(null);

  const isSelectedToday = startOfDay(selectedDate).getTime() === startOfDay(new Date()).getTime();
  const selectedDateLabel = dayLabel(selectedDate);

  const inDay = (iso: string) => isWithinInterval(new Date(iso), { start: startOfDay(selectedDate), end: endOfDay(selectedDate) });
  const dayExpenses = useMemo(
    () => expenses.filter((x) => inDay(x.occurred_at)).sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expenses, selectedDate]
  );
  const dayIncomes = useMemo(
    () => incomes.filter((x) => inDay(x.received_at)).sort((a, b) => (a.received_at < b.received_at ? 1 : -1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [incomes, selectedDate]
  );
  const daySpent = dayExpenses.reduce((s, e) => s + Number(e.amount), 0);
  const dayIn = dayIncomes.reduce((s, e) => s + Number(e.amount), 0);

  const goToNextDay = () => {
    const next = new Date(selectedDate);
    next.setDate(next.getDate() + 1);
    if (startOfDay(next) <= startOfDay(new Date())) setSelectedDate(startOfDay(next));
  };

  const atSelectedDay = () => {
    const d = new Date(selectedDate);
    const t = new Date();
    d.setHours(t.getHours(), t.getMinutes(), t.getSeconds(), t.getMilliseconds());
    return d.toISOString();
  };

  const reset = () => {
    setAmount("");
    setNote("");
    setPerson("");
    setDueDate("");
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseFloat(amount);
    if (!n || n <= 0) {
      toast.error("Enter a valid amount");
      return;
    }
    if (mode === "spent") {
      onCreate.mutate(
        { amount: n, category, note: note || null, occurred_at: atSelectedDay() },
        { onSuccess: () => { reset(); toast.success("Expense saved"); }, onError: (err) => toast.error(err.message) }
      );
    } else if (mode === "income") {
      createIncome.mutate(
        { amount: n, source, note: note || null, received_at: atSelectedDay() },
        { onSuccess: () => { reset(); toast.success("Income saved"); }, onError: (err) => toast.error(err.message) }
      );
    } else {
      if (!person.trim()) {
        toast.error(direction === "i_owe" ? "Who do you owe?" : "Who owes you?");
        return;
      }
      createDebt.mutate(
        {
          direction,
          person: person.trim(),
          amount: n,
          note: note || null,
          due_date: dueDate ? new Date(dueDate + "T12:00:00").toISOString() : null,
        },
        { onSuccess: () => { reset(); toast.success("Debt saved"); }, onError: (err) => toast.error(err.message) }
      );
    }
  };

  const saving = onCreate.isPending || createIncome.isPending || createDebt.isPending;
  const modeTabs: { id: LogMode; label: string }[] = [
    { id: "spent", label: "Spent" },
    { id: "income", label: "Income" },
    { id: "debt", label: "Debt" },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
        <form onSubmit={submit} className="glass-card space-y-4 rounded-3xl p-5 sm:p-6">
          {/* Spent / Income / Debt */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-white/[0.02] p-1 text-xs">
            {modeTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                className={cn(
                  "rounded-lg py-1.5 font-semibold transition",
                  mode === t.id ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {mode !== "debt" && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => subDays(d, 1))}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-muted-foreground transition-colors hover:bg-white/[0.10] hover:text-foreground"
                title="Previous day"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <select
                value={format(selectedDate, "yyyy-MM-dd")}
                onChange={(e) => setSelectedDate(startOfDay(new Date(e.target.value + "T00:00:00")))}
                className="flex-1 cursor-pointer appearance-none rounded-xl border border-white/10 bg-white/[0.06] px-3 py-1.5 text-center text-sm font-semibold text-foreground transition-colors hover:bg-white/[0.10] focus:outline-none focus:ring-1 focus:ring-primary/50"
                style={{ colorScheme: "light" }}
              >
                {eachDayOfInterval({ start: startOfMonth(selectedDate), end: new Date() })
                  .reverse()
                  .map((day) => {
                    const val = format(day, "yyyy-MM-dd");
                    const label = isToday(day)
                      ? "Today — " + format(day, "MMM d")
                      : isYesterday(day)
                        ? "Yesterday — " + format(day, "MMM d")
                        : format(day, "EEE, MMM d");
                    return <option key={val} value={val} style={{ color: "#111", backgroundColor: "#fff" }}>{label}</option>;
                  })}
              </select>
              <button
                type="button"
                onClick={goToNextDay}
                disabled={isSelectedToday}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-muted-foreground transition-colors hover:bg-white/[0.10] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
                title="Next day"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          <h2 className="font-display text-base font-semibold text-lagoon">
            {mode === "spent"
              ? isSelectedToday ? "Log Spent Today" : `Spent on ${selectedDateLabel}`
              : mode === "income"
                ? isSelectedToday ? "Log Income Today" : `Income on ${selectedDateLabel}`
                : "Add a Debt"}
          </h2>

          {mode === "debt" && (
            <div className="grid grid-cols-2 gap-2">
              {([
                { id: "i_owe", label: "I owe someone", icon: <ArrowUpRight className="h-4 w-4" /> },
                { id: "owed_to_me", label: "Someone owes me", icon: <ArrowDownLeft className="h-4 w-4" /> },
              ] as const).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDirection(d.id)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition",
                    direction === d.id
                      ? d.id === "i_owe"
                        ? "border-destructive/40 bg-destructive/10 text-destructive"
                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                      : "border-white/10 text-muted-foreground hover:text-foreground"
                  )}
                >
                  {d.icon} {d.label}
                </button>
              ))}
            </div>
          )}

          {mode === "debt" && (
            <Input
              placeholder={direction === "i_owe" ? "Who do you owe? (person or bank)" : "Who owes you?"}
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              maxLength={100}
              className="h-10 border-white/10 bg-white/[0.03]"
            />
          )}

          <div className="grid grid-cols-[1fr_auto] gap-3">
            <Input
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              placeholder={mode === "spent" ? "Amount spent…" : mode === "income" ? "Amount received…" : "Amount…"}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-12 border-white/10 bg-white/[0.03] text-lg"
              autoFocus
            />
            <div className="grid h-12 place-items-center rounded-md border border-white/10 bg-white/[0.03] px-4 text-sm font-semibold text-muted-foreground">
              {CURRENCY}
            </div>
          </div>

          {mode === "spent" && (
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Category</label>
              <CategoryPicker value={category} onChange={setCategory} />
            </div>
          )}

          {mode === "income" && (
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Source</label>
              <SourcePicker value={source} onChange={setSource} />
            </div>
          )}

          {mode === "debt" && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Due date (optional)</label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-10 border-white/10 bg-white/[0.03]" />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Note</label>
            <Input
              placeholder={mode === "spent" ? "What did you buy? (optional)" : mode === "income" ? "e.g. November salary (optional)" : "What is it for? (optional)"}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="h-10 border-white/10 bg-white/[0.03]"
            />
          </div>

          <Button type="submit" className="h-11 w-full gap-2 bg-lagoon font-semibold text-cream hover:bg-lagoon/90" disabled={saving}>
            <Plus className="h-4 w-4" /> {mode === "spent" ? "Save Expense" : mode === "income" ? "Save Income" : "Save Debt"}
          </Button>
        </form>

        <div className="space-y-6">
          {/* Selected day */}
          <div className="glass-card space-y-4 rounded-3xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
              <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">{selectedDateLabel}</h2>
              <span className="text-sm font-bold text-foreground">
                {dayIn > 0 && <span className="mr-2 text-emerald-500">+{money(dayIn)}</span>}
                −{money(daySpent)} {CURRENCY}
              </span>
            </div>

            {dayExpenses.length === 0 && dayIncomes.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">Nothing logged for {selectedDateLabel.toLowerCase()} yet.</p>
            ) : (
              <ul className="mini-scroll -mr-2 max-h-[26rem] divide-y divide-white/5 overflow-y-auto overscroll-contain pr-2">
                {dayIncomes.map((i) => (
                  <IncomeRow key={i.id} income={i} onEdit={() => setEditingIncome(i)} onDelete={() => setConfirmIncomeId(i.id)} />
                ))}
                {dayExpenses.map((e) => (
                  <ExpenseRow key={e.id} e={e} showTime onDelete={() => onDelete(e.id)} disabled={deleting} />
                ))}
              </ul>
            )}
            <p className="text-[11px] text-muted-foreground/70">Looking for older entries? Open Insights for your full history.</p>
          </div>

          {/* Debts */}
          <DebtsCard debts={debts} onOpen={setOpenDebt} onAdd={() => setMode("debt")} />
        </div>
      </div>

      <EditIncomeDialog income={editingIncome} onClose={() => setEditingIncome(null)} />
      <DebtDialog debt={openDebt ? debts.find((d) => d.id === openDebt.id) ?? null : null} onClose={() => setOpenDebt(null)} onLogExpense={onCreate} />
      <ConfirmDeleteDialog
        open={confirmIncomeId !== null}
        onOpenChange={(o) => !o && setConfirmIncomeId(null)}
        title="Delete this income?"
        description="This income record will be permanently deleted."
        confirmLabel="Delete Income"
        onConfirm={() => {
          if (confirmIncomeId) {
            deleteIncome.mutate(confirmIncomeId, {
              onSuccess: () => toast.success("Income deleted"),
              onError: (err) => toast.error(err.message),
            });
            setConfirmIncomeId(null);
          }
        }}
      />
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: number; tone?: "good" | "bad" }) {
  return (
    <div className="glass-card rounded-2xl p-3.5 sm:p-4">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground sm:text-[11px]">{label}</p>
      <p
        className={cn(
          "mt-1 font-display text-lg font-semibold tabular-nums sm:text-xl",
          tone === "good" && "text-emerald-500",
          tone === "bad" && "text-destructive",
          !tone && "text-foreground"
        )}
      >
        {money(value, 0)} <span className="text-xs font-normal text-muted-foreground">{CURRENCY}</span>
      </p>
    </div>
  );
}

function ExpenseRow({ e, showTime, showDate, onDelete, disabled }: { e: Expense; showTime?: boolean; showDate?: boolean; onDelete: () => void; disabled?: boolean }) {
  const { onEdit } = useExpenseUi();
  const d = new Date(e.occurred_at);
  return (
    <li className="group flex items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1 cursor-pointer" onClick={() => onEdit(e)}>
        <p className="truncate text-sm font-medium text-foreground">{e.note || e.category}</p>
        <p className="text-[11px] text-muted-foreground">
          {e.category}
          {showDate && ` · ${dayLabel(d)}`}
          {showTime && ` · ${format(d, "p")}`}
        </p>
      </div>
      <p className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
        {money(Number(e.amount))} <span className="text-[11px] font-normal text-muted-foreground">{CURRENCY}</span>
      </p>
      <button
        type="button"
        onClick={() => onEdit(e)}
        className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-primary/10 hover:text-primary sm:opacity-0 sm:group-hover:opacity-100"
        title="Edit expense"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        disabled={disabled}
        className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-destructive/15 hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100"
        title="Delete expense"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

// ─── Shared ────────────────────────────────────────────────────

function PeriodSwitch({ value, onChange, labels }: { value: PlanPeriod; onChange: (p: PlanPeriod) => void; labels: [string, string] }) {
  return (
    <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.02] p-1 text-xs">
      {(["month", "week"] as const).map((p, i) => (
        <button
          key={p}
          onClick={() => onChange(p)}
          className={cn(
            "rounded-lg px-3 py-1.5 font-semibold transition",
            value === p ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {labels[i]}
        </button>
      ))}
    </div>
  );
}

// ─── Tab 2: Insights (budget pacing + spend analytics) ───────────────────────

type InsightPeriod = "week" | "month" | "last_month" | "all";
const INSIGHT_LABELS: Record<InsightPeriod, string> = {
  week: "This week",
  month: "This month",
  last_month: "Last month",
  all: "All time",
};

function InsightsTab(props: {
  now: Date;
  expenses: Expense[];
  monthStart: Date;
  lastMonthStart: Date;
  weekStart: Date;
  categoryBudgets: Record<string, number>;
  weeklyBudgets: Record<string, number>;
  onEditPlan: (period: PlanPeriod) => void;
  onDelete: (id: string) => void;
}) {
  const { now, expenses, monthStart, lastMonthStart, weekStart } = props;
  const [period, setPeriod] = useState<InsightPeriod>("month");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const { data: incomes = [] } = useIncomes();
  const { data: debts = [] } = useDebts();

  // Date range for the chosen period (null start = all time)
  const range = useMemo(() => {
    if (period === "week") return { start: weekStart, end: endOfWeek(now, WEEK_OPTS) };
    if (period === "month") return { start: monthStart, end: endOfDay(now) };
    if (period === "last_month")
      return { start: lastMonthStart, end: endOfDay(new Date(lastMonthStart.getFullYear(), lastMonthStart.getMonth() + 1, 0)) };
    return { start: null as Date | null, end: endOfDay(now) };
  }, [period, now, weekStart, monthStart, lastMonthStart]);

  const within = (iso: string) => {
    const d = new Date(iso);
    return (!range.start || d >= range.start) && d <= range.end;
  };

  const inPeriod = useMemo(
    () => expenses.filter((e) => within(e.occurred_at)).sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expenses, range]
  );
  const spent = inPeriod.reduce((s, e) => s + Number(e.amount), 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const income = useMemo(() => incomes.filter((i) => within(i.received_at)).reduce((s, i) => s + Number(i.amount), 0), [incomes, range]);
  const openDebts = debts.filter((d) => !d.settled);
  const iOwe = openDebts.filter((d) => d.direction === "i_owe").reduce((s, d) => s + d.remaining, 0);
  const owedToMe = openDebts.filter((d) => d.direction === "owed_to_me").reduce((s, d) => s + d.remaining, 0);

  const spentByCat = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of inPeriod) m[e.category] = (m[e.category] ?? 0) + Number(e.amount);
    return m;
  }, [inPeriod]);

  // Budget only applies to the current week or month
  const budgets = period === "week" ? props.weeklyBudgets : period === "month" ? props.categoryBudgets : null;
  const budgetTotal = budgets ? Object.values(budgets).reduce((s, v) => s + v, 0) : 0;
  const hasPlan = budgetTotal > 0;
  const planPeriod: PlanPeriod = period === "week" ? "week" : "month";
  const periodWord = period === "week" ? "week" : "month";

  const daysInPeriod = period === "week" ? 7 : new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const currentDay = period === "week" ? differenceInCalendarDays(now, weekStart) + 1 : now.getDate();
  const elapsedPct = (currentDay / daysInPeriod) * 100;

  // Daily bars
  const days = useMemo(() => {
    const start = range.start ?? subDays(now, 29);
    const end = period === "last_month" ? range.end : now;
    return eachDayOfInterval({ start, end: period === "week" ? range.end : end }).map((d) => {
      const s = startOfDay(d);
      const e = endOfDay(d);
      return {
        date: d,
        total: expenses.filter((x) => isWithinInterval(new Date(x.occurred_at), { start: s, end: e })).reduce((t, x) => t + Number(x.amount), 0),
      };
    });
  }, [expenses, range, period, now]);
  const maxDay = Math.max(1, ...days.map((d) => d.total));
  const dayCount =
    period === "all"
      ? Math.max(1, new Set(inPeriod.map((e) => format(new Date(e.occurred_at), "yyyy-MM-dd"))).size)
      : days.filter((d) => d.date <= now).length || 1;
  const avgPerDay = spent / dayCount;

  // Categories: budgeted ones first (even if nothing spent yet), then the rest
  const categoryRows = useMemo(() => {
    const names = new Set<string>([...Object.keys(spentByCat), ...(budgets ? Object.keys(budgets) : [])]);
    return [...names]
      .map((cat) => {
        const used = spentByCat[cat] ?? 0;
        const limit = budgets?.[cat] ?? 0;
        return { cat, used, limit, pct: limit > 0 ? (used / limit) * 100 : spent > 0 ? (used / spent) * 100 : 0 };
      })
      .sort((a, b) => b.used - a.used || b.limit - a.limit);
  }, [spentByCat, budgets, spent]);

  const history = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = inPeriod.filter(
      (e) =>
        (!categoryFilter || e.category === categoryFilter) &&
        (!q || (e.note ?? "").toLowerCase().includes(q) || e.category.toLowerCase().includes(q))
    );
    const groups: { key: string; date: Date; items: Expense[]; total: number }[] = [];
    for (const e of list) {
      const d = new Date(e.occurred_at);
      const key = format(d, "yyyy-MM-dd");
      let g = groups[groups.length - 1];
      if (!g || g.key !== key) {
        g = { key, date: d, items: [], total: 0 };
        groups.push(g);
      }
      g.items.push(e);
      g.total += Number(e.amount);
    }
    return groups;
  }, [inPeriod, categoryFilter, query]);

  return (
    <div className="space-y-6">
      {/* Period */}
      <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
        {(Object.keys(INSIGHT_LABELS) as InsightPeriod[]).map((p) => (
          <button
            key={p}
            onClick={() => {
              setPeriod(p);
              setCategoryFilter(null);
            }}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition",
              period === p ? "border-primary bg-primary text-primary-foreground" : "border-white/10 text-muted-foreground hover:text-foreground"
            )}
          >
            {INSIGHT_LABELS[p]}
          </button>
        ))}
      </div>

      {/* At a glance */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Income" value={income} tone="good" />
        <MiniStat label="Spent" value={spent} />
        <MiniStat label="You owe" value={iOwe} tone={iOwe > 0 ? "bad" : undefined} />
        <MiniStat label="Owed to you" value={owedToMe} tone={owedToMe > 0 ? "good" : undefined} />
      </div>

      {/* Budget */}
      {budgets && (budgetTotal > 0 ? (
        <BudgetCard
          spent={spent}
          budget={budgetTotal}
          daysInPeriod={daysInPeriod}
          currentDay={currentDay}
          periodWord={periodWord}
          periodName={period === "week" ? "the week" : format(now, "MMMM")}
          onEditPlan={() => props.onEditPlan(planPeriod)}
        />
      ) : (
        <div className="glass-card flex flex-col gap-3 rounded-3xl p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-foreground">No {period === "week" ? "weekly" : "monthly"} budget yet</p>
            <p className="text-xs text-muted-foreground">Set limits per category and you'll see how much you can safely spend each day.</p>
          </div>
          <Button size="sm" onClick={() => props.onEditPlan(planPeriod)}>Set a budget</Button>
        </div>
      ))}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Daily chart */}
        <div className="glass-card rounded-3xl p-5 sm:p-6 lg:col-span-3">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Daily spending{period === "all" && <span className="font-normal text-muted-foreground"> · last 30 days</span>}
            </h3>
            <span className="text-xs text-muted-foreground">
              avg <strong className="text-foreground">{money(avgPerDay, 0)}</strong> {CURRENCY}/day
            </span>
          </div>
          {days.every((d) => d.total === 0) ? (
            <p className="py-12 text-center text-xs text-muted-foreground">No spending in this period.</p>
          ) : (
            <div className="flex h-44 items-end gap-[3px]">
              {days.map((d) => (
                <div key={d.date.toISOString()} className="group relative flex h-full flex-1 flex-col justify-end">
                  <div
                    className={cn("w-full rounded-t-md transition-colors", d.total > 0 ? "bg-primary/70 group-hover:bg-primary" : "bg-muted")}
                    style={{ height: d.total > 0 ? `${Math.max((d.total / maxDay) * 100, 3)}%` : "3px" }}
                  />
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border border-border bg-card px-2 py-1 text-[11px] text-card-foreground shadow-lg group-hover:block">
                    {format(d.date, "EEE, MMM d")}: <strong>{money(d.total)}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
          {days.length > 1 && (
            <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
              <span>{format(days[0].date, "MMM d")}</span>
              <span>{format(days[days.length - 1].date, "MMM d")}</span>
            </div>
          )}
        </div>

        {/* Categories (with budget limits when there is a plan) */}
        <div className="glass-card rounded-3xl p-5 sm:p-6 lg:col-span-2">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">By category</h3>
            {budgets && budgetTotal > 0 && (
              <button onClick={() => props.onEditPlan(planPeriod)} className="text-xs font-medium text-primary hover:underline">
                Edit plan
              </button>
            )}
          </div>
          {categoryRows.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">No spending in this period.</p>
          ) : (
            <ul className="space-y-1.5">
              {categoryRows.map(({ cat, used, limit, pct }) => {
                const active = categoryFilter === cat;
                const over = limit > 0 && used > limit;
                const fast = limit > 0 && !over && pct > elapsedPct + 10;
                return (
                  <li key={cat}>
                    <button
                      onClick={() => setCategoryFilter(active ? null : cat)}
                      className={cn("w-full rounded-xl px-2 py-1.5 text-left transition", active ? "bg-primary/15" : "hover:bg-white/[0.04]")}
                    >
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-foreground">{cat}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {money(used, 0)}
                          {limit > 0 ? ` / ${money(limit, 0)}` : hasPlan ? " · no limit" : ` · ${pct.toFixed(0)}%`}
                          {over && <span className="ml-1.5 font-semibold text-destructive">over</span>}
                        </span>
                      </div>
                      <div className="relative mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn("h-full rounded-full", over ? "bg-destructive" : fast ? "bg-amber-500" : hasPlan && limit === 0 ? "bg-muted-foreground/40" : "bg-primary/80")}
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                        {limit > 0 && <div className="absolute inset-y-0 w-px bg-foreground/50" style={{ left: `${elapsedPct}%` }} />}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-[11px] text-muted-foreground/70">Tap a category to filter the history.</p>
        </div>
      </div>

      {/* History */}
      <div className="glass-card space-y-4 rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground">History</h3>
            <p className="text-[11px] text-muted-foreground">
              {INSIGHT_LABELS[period]}
              {categoryFilter && ` · ${categoryFilter}`} · {inPeriod.length} {inPeriod.length === 1 ? "entry" : "entries"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {categoryFilter && (
              <button onClick={() => setCategoryFilter(null)} className="flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs text-primary">
                {categoryFilter} <X className="h-3 w-3" />
              </button>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search notes…"
                className="h-8 w-full border-white/10 bg-white/[0.03] pl-8 text-xs sm:w-48"
              />
            </div>
          </div>
        </div>

        {history.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">No entries match.</p>
        ) : (
          <div className="max-h-[32rem] space-y-4 overflow-y-auto pr-1">
            {history.map((g) => (
              <div key={g.key}>
                <div className="flex items-center justify-between border-b border-white/5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span>{dayLabel(g.date)}</span>
                  <span className="tabular-nums">
                    {money(g.total)} {CURRENCY}
                  </span>
                </div>
                <ul className="divide-y divide-white/5">
                  {g.items.map((e) => (
                    <ExpenseRow key={e.id} e={e} showTime onDelete={() => props.onDelete(e.id)} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function BudgetCard(props: {
  spent: number;
  budget: number;
  daysInPeriod: number;
  currentDay: number;
  periodWord: string;
  periodName: string;
  onEditPlan: () => void;
}) {
  const { spent, budget, daysInPeriod, currentDay, periodWord, periodName } = props;
  const remaining = budget - spent;
  const daysLeft = daysInPeriod - currentDay + 1;
  const elapsedPct = (currentDay / daysInPeriod) * 100;
  const spentPct = (spent / budget) * 100;
  const perDayLeft = daysLeft > 0 ? Math.max(remaining, 0) / daysLeft : 0;
  const projected = (spent / currentDay) * daysInPeriod;

  const status: "on_track" | "high" | "over" =
    remaining < 0 ? "over" : spentPct <= elapsedPct ? "on_track" : spentPct <= elapsedPct + 10 ? "high" : "over";

  const headline =
    remaining < 0
      ? `You're ${money(Math.abs(remaining), 0)} ${CURRENCY} over this ${periodWord}'s budget.`
      : `You can spend about ${money(perDayLeft, 0)} ${CURRENCY} a day for the rest of ${periodName}.`;

  return (
    <div
      className={cn(
        "glass-card rounded-3xl border p-5 sm:p-6",
        status === "on_track" && "border-emerald-500/25",
        status === "high" && "border-amber-500/30",
        status === "over" && "border-destructive/30"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
            status === "on_track" && "bg-emerald-500/15 text-emerald-500",
            status === "high" && "bg-amber-500/15 text-amber-500",
            status === "over" && "bg-destructive/15 text-destructive"
          )}
        >
          {status === "on_track" ? "On track" : status === "high" ? "A bit fast" : remaining < 0 ? "Over budget" : "Spending fast"}
        </span>
        <span className="text-[11px] text-muted-foreground">
          Day {currentDay} of {daysInPeriod}
        </span>
      </div>
      <h2 className="mt-3 font-display text-lg font-semibold leading-snug text-foreground sm:text-xl">{headline}</h2>

      <div className="mt-4">
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-500",
              status === "on_track" && "bg-emerald-500",
              status === "high" && "bg-amber-500",
              status === "over" && "bg-destructive"
            )}
            style={{ width: `${Math.min(spentPct, 100)}%` }}
          />
          <div className="absolute inset-y-0 w-0.5 bg-foreground/70" style={{ left: `${elapsedPct}%` }} title="Today" />
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Spent <strong className="text-foreground">{money(spent, 0)}</strong> of {money(budget, 0)} {CURRENCY}
        </p>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/5 pt-4 text-xs">
        <div>
          <p className="text-muted-foreground">Left to spend</p>
          <p className={cn("mt-0.5 font-semibold tabular-nums", remaining < 0 ? "text-destructive" : "text-foreground")}>
            {money(Math.max(remaining, 0), 0)} {CURRENCY}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">At this pace</p>
          <p className={cn("mt-0.5 font-semibold tabular-nums", projected <= budget ? "text-emerald-500" : "text-destructive")}>
            {money(projected, 0)} {CURRENCY}
          </p>
        </div>
      </div>
    </div>
  );
}

// ─── Tab 3: Plan (budgets + planned purchases) ────────────────────────────────

function PlannedTab({
  categoryBudgets: monthlyBudgets,
  monthlyBudget: monthlyTotal,
  spentByCategory: spentThisMonth,
  weeklyBudgets,
  spentByCategoryWeek,
  period,
  onPeriodChange,
  onSaveWeekly,
  plannedPurchases,
  savingBudgets,
  onSaveBudgets,
  onAddPurchase,
  onBuy,
  onDelete,
}: {
  categoryBudgets: Record<string, number>;
  monthlyBudget: number;
  spentByCategory: Record<string, number>;
  weeklyBudgets: Record<string, number>;
  spentByCategoryWeek: Record<string, number>;
  period: PlanPeriod;
  onPeriodChange: (p: PlanPeriod) => void;
  onSaveWeekly: (next: Record<string, number>, done: () => void) => void;
  plannedPurchases: PlannedPurchase[];
  savingBudgets: boolean;
  onSaveBudgets: (next: Record<string, number>, done: () => void) => void;
  onAddPurchase: (input: { name: string; amount: number; category: string }, done: () => void) => void;
  onBuy: (item: PlannedPurchase) => void;
  onDelete: (id: string) => void;
}) {
  const isWeek = period === "week";
  // The card shows (and edits) whichever plan is selected
  const categoryBudgets = isWeek ? weeklyBudgets : monthlyBudgets;
  const monthlyBudget = Object.values(categoryBudgets).reduce((s, v) => s + v, 0);
  const spentByCategory = isWeek ? spentByCategoryWeek : spentThisMonth;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [cat, setCat] = useState("Shopping");
  const { categories, addCategory, removeCategory, renameCategory } = useExpenseUi();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [newCat, setNewCat] = useState("");

  const finishRename = async (from: string) => {
    const to = await renameCategory(from, renameText);
    if (!to) return;
    if (to !== from) {
      setDraft((d) => {
        const next = { ...d, [to]: d[from] ?? "" };
        delete next[from];
        return next;
      });
    }
    setRenaming(null);
  };
  const deleteCat = (c: string) => {
    removeCategory(c);
    setDraft((d) => {
      const next = { ...d };
      delete next[c];
      return next;
    });
    setConfirmDelete(null);
  };
  const addCat = (e: React.FormEvent) => {
    e.preventDefault();
    const made = addCategory(newCat);
    if (made) {
      setDraft((d) => ({ ...d, [made]: d[made] ?? "" }));
      setNewCat("");
    }
  };
  // Every category the user can budget: built-in + their own + any that already has a budget
  const budgetCategories = useMemo(() => {
    const out = [...categories];
    for (const c of [...Object.keys(monthlyBudgets), ...Object.keys(weeklyBudgets)]) if (!out.includes(c)) out.push(c);
    return out;
  }, [categories, monthlyBudgets, weeklyBudgets]);

  const startEdit = () => {
    const d: Record<string, string> = {};
    budgetCategories.forEach((c) => (d[c] = categoryBudgets[c] ? String(categoryBudgets[c]) : ""));
    setDraft(d);
    setEditing(true);
  };

  const draftTotal = Object.values(draft).reduce((s, v) => s + (parseFloat(v) || 0), 0);

  const save = () => {
    const next: Record<string, number> = {};
    for (const [k, v] of Object.entries(draft)) {
      const n = parseFloat(v);
      if (!isNaN(n) && n > 0) next[k] = n;
    }
    if (isWeek) onSaveWeekly(next, () => setEditing(false));
    else onSaveBudgets(next, () => setEditing(false));
  };

  /** A month is about 4.35 weeks: split each monthly limit into a weekly one. */
  const fillFromMonthly = () => {
    const d: Record<string, string> = {};
    budgetCategories.forEach((c) => (d[c] = monthlyBudgets[c] ? String(Math.round((monthlyBudgets[c] * 12) / 52)) : draft[c] ?? ""));
    setDraft(d);
  };

  const switchPeriod = (p: PlanPeriod) => {
    setEditing(false);
    onPeriodChange(p);
  };

  const addPurchase = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(price);
    if (!name.trim() || isNaN(amt) || amt <= 0) return toast.error("Enter an item name and a valid price");
    onAddPurchase({ name: name.trim(), amount: amt, category: cat }, () => {
      setName("");
      setPrice("");
    });
  };

  const pending = plannedPurchases.filter((p) => !p.purchased);
  const bought = plannedPurchases.filter((p) => p.purchased);
  const pendingTotal = pending.reduce((s, p) => s + Number(p.amount), 0);
  const spentTotal = Object.values(spentByCategory).reduce((s, v) => s + v, 0);
  const leftThisMonth = monthlyTotal - Object.values(spentThisMonth).reduce((s, v) => s + v, 0);

  return (
    <div className="grid gap-6 lg:grid-cols-2 items-start">
      {/* Category plan */}
      <div className="glass-card rounded-3xl p-5 sm:p-6 space-y-4">
        <PeriodSwitch value={period} onChange={switchPeriod} labels={["Monthly", "Weekly"]} />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-foreground">{isWeek ? "Weekly" : "Monthly"} category plan</h2>
            <p className="text-xs text-muted-foreground">
              {editing ? (
                <>New total: <strong className="text-foreground">{money(draftTotal)} {CURRENCY}</strong></>
              ) : monthlyBudget > 0 ? (
                <>Total budget: <strong className="text-foreground">{money(monthlyBudget)} {CURRENCY}</strong> a {isWeek ? "week" : "month"}</>
              ) : (
                isWeek ? "No weekly budget yet. Set a limit per week for the categories you want to track." : "No budget yet — set a limit for the categories you want to track."
              )}
            </p>
          </div>
          {!editing && (
            <Button size="sm" variant="outline" onClick={startEdit} className="h-8 shrink-0 gap-1.5 border-white/10 text-xs">
              <Pencil className="h-3.5 w-3.5" /> {monthlyBudget > 0 ? "Edit" : "Set up"}
            </Button>
          )}
        </div>

        {editing ? (
          <div className="space-y-3">
            {isWeek && Object.keys(monthlyBudgets).length > 0 && (
              <button onClick={fillFromMonthly} className="text-xs font-medium text-primary hover:underline">
                Fill from monthly plan (monthly limit ÷ 4.33)
              </button>
            )}
            <div className="divide-y divide-white/5">
              {budgetCategories.map((c) => (
                <div key={c} className="group flex items-center justify-between gap-3 py-2">
                  {renaming === c ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void finishRename(c);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1"
                    >
                      <Input
                        autoFocus
                        value={renameText}
                        maxLength={40}
                        onChange={(e) => setRenameText(e.target.value)}
                        onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                        className="h-8 min-w-0 flex-1 text-sm"
                        aria-label={`New name for ${c}`}
                      />
                      <button type="submit" className="rounded-md p-1.5 text-primary hover:bg-primary/10" aria-label="Save name">
                        <Check className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => setRenaming(null)} className="rounded-md p-1.5 text-muted-foreground hover:text-foreground" aria-label="Cancel">
                        <X className="h-4 w-4" />
                      </button>
                    </form>
                  ) : confirmDelete === c ? (
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
                      <span className="text-foreground">Delete <strong>{c}</strong>? Its limit is removed; past expenses keep the label.</span>
                      <button onClick={() => deleteCat(c)} className="rounded-md bg-destructive px-2 py-1 font-semibold text-destructive-foreground hover:bg-destructive/90">Delete</button>
                      <button onClick={() => setConfirmDelete(null)} className="rounded-md px-2 py-1 text-muted-foreground hover:text-foreground">Cancel</button>
                    </div>
                  ) : (
                  <div className="flex min-w-0 items-start gap-1">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{c}</p>
                      <p className="text-[11px] text-muted-foreground">Spent this {isWeek ? "week" : "month"}: {money(spentByCategory[c] ?? 0, 0)}</p>
                    </div>
                    <div className="flex shrink-0 items-center opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                      <button
                        onClick={() => { setRenaming(c); setRenameText(c); setConfirmDelete(null); }}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title={`Rename ${c}`}
                        aria-label={`Rename ${c}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => { setConfirmDelete(c); setRenaming(null); }}
                        className="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        title={`Delete ${c}`}
                        aria-label={`Delete ${c}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  )}
                  {renaming !== c && confirmDelete !== c && (
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="decimal"
                      value={draft[c] ?? ""}
                      onChange={(e) => setDraft({ ...draft, [c]: e.target.value })}
                      placeholder="No limit"
                      className="h-9 w-28 text-right text-sm"
                    />
                    <span className="text-[11px] text-muted-foreground">{CURRENCY}</span>
                  </div>
                  )}
                </div>
              ))}
            </div>
            <form onSubmit={addCat} className="flex items-center gap-2">
              <Input
                value={newCat}
                maxLength={40}
                onChange={(e) => setNewCat(e.target.value)}
                placeholder="New category, e.g. Gifts"
                className="h-9 flex-1 text-sm"
                aria-label="New category name"
              />
              <Button type="submit" size="sm" variant="outline" disabled={!newCat.trim()} className="h-9 gap-1 text-xs">
                <Plus className="h-3.5 w-3.5" /> Add category
              </Button>
            </form>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(false)} className="h-9 text-xs">Cancel</Button>
              <Button size="sm" onClick={save} disabled={savingBudgets} className="h-9 text-xs">Save plan</Button>
            </div>
          </div>
        ) : monthlyBudget > 0 ? (
          <ul className="space-y-3">
            {Object.keys(categoryBudgets).map((c) => {
              const limit = categoryBudgets[c];
              const used = spentByCategory[c] ?? 0;
              const pct = limit > 0 ? (used / limit) * 100 : 0;
              return (
                <li key={c} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-foreground">{c}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {money(used, 0)} / {money(limit, 0)} {CURRENCY}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn("h-full rounded-full", pct > 100 ? "bg-destructive" : pct > 85 ? "bg-amber-500" : "bg-primary")}
                      style={{ width: `${Math.min(pct, 100)}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Button onClick={startEdit} className="w-full">Set up my {isWeek ? "weekly" : "monthly"} plan</Button>
        )}
      </div>

      {/* Planned purchases */}
      <div className="glass-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-foreground">Planned purchases</h2>
          <p className="text-xs text-muted-foreground">
            {pending.length > 0 ? (
              <>
                {pending.length} planned · <strong className="text-foreground">{money(pendingTotal)} {CURRENCY}</strong>
                {monthlyTotal > 0 && (
                  <span className={cn(pendingTotal > leftThisMonth && "text-destructive")}>
                    {" "}· {money(Math.max(leftThisMonth, 0))} left in this month's budget
                  </span>
                )}
              </>
            ) : (
              "Things you want to buy later. Mark them as bought to log the expense."
            )}
          </p>
        </div>

        <form onSubmit={addPurchase} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_7rem_8rem_auto]">
          <Input
            placeholder="Item name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="col-span-2 sm:col-span-1 h-10 border-white/10 bg-white/[0.03] text-sm"
          />
          <Input
            type="number"
            inputMode="decimal"
            placeholder="Price"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="h-10 border-white/10 bg-white/[0.03] text-sm"
          />
          <select
            value={cat}
            onChange={(e) => setCat(e.target.value)}
            className="h-10 rounded-md border border-white/10 bg-background px-2 text-sm text-foreground"
          >
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <Button type="submit" className="col-span-2 sm:col-span-1 h-10 gap-1.5">
            <Plus className="h-4 w-4" /> Add
          </Button>
        </form>

        {plannedPurchases.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center text-xs text-muted-foreground">
            <ShoppingBag className="h-8 w-8 text-muted-foreground/30" />
            Nothing planned yet.
          </div>
        ) : (
          <ul className="divide-y divide-white/5">
            {[...pending, ...bought].map((p) => (
              <li key={p.id} className="group flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-medium", p.purchased ? "text-muted-foreground line-through" : "text-foreground")}>{p.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {p.category} · {money(Number(p.amount))} {CURRENCY}
                  </p>
                </div>
                {!p.purchased ? (
                  <button
                    onClick={() => onBuy(p)}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-500 hover:bg-emerald-500/20"
                  >
                    <Check className="h-3.5 w-3.5" /> Bought
                  </button>
                ) : (
                  <span className="shrink-0 rounded bg-white/5 px-2 py-0.5 text-[10px] text-muted-foreground">Done</span>
                )}
                <button
                  onClick={() => onDelete(p.id)}
                  className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100"
                  title="Remove"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ─── Category picker (built-in + custom categories) ─────────────────────────

const NEW_CATEGORY = "__new__";

/** Category dropdown, with an option to add your own category. */
function CategoryPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const { categories, customCategories, addCategory, removeCategory } = useExpenseUi();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const list = categories.includes(value) || !value ? categories : [...categories, value];
  const isCustom = customCategories.includes(value);

  const submit = () => {
    const created = addCategory(draft);
    if (created) onChange(created);
    setDraft("");
    setAdding(false);
  };
  const cancel = () => {
    setDraft("");
    setAdding(false);
  };

  if (adding) {
    return (
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          value={draft}
          maxLength={40}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape") cancel();
          }}
          placeholder="New category name"
          className="h-10 flex-1 border-primary/40 bg-white/[0.03] text-sm"
        />
        <Button type="button" size="icon" onClick={submit} disabled={!draft.trim()} className="h-10 w-10 shrink-0" title="Add category">
          <Check className="h-4 w-4" />
        </Button>
        <Button type="button" size="icon" variant="ghost" onClick={cancel} className="h-10 w-10 shrink-0" title="Cancel">
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Select
        value={value || undefined}
        onValueChange={(v) => (v === NEW_CATEGORY ? setAdding(true) : onChange(v))}
      >
        <SelectTrigger className="h-10 flex-1 border-white/10 bg-white/[0.03] text-sm">
          <SelectValue placeholder="Choose a category" />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {list.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={NEW_CATEGORY} className="text-primary focus:text-primary">
            <span className="flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> New category
            </span>
          </SelectItem>
        </SelectContent>
      </Select>
      {isCustom && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={() => {
            removeCategory(value);
            onChange(categories.find((c) => c !== value) ?? "");
          }}
          className="h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive"
          title={`Remove "${value}" from your categories`}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

// ─── Edit an existing expense ────────────────────────────────────────────────

function EditExpenseDialog({
  expense,
  saving,
  onClose,
  onSave,
}: {
  expense: Expense | null;
  saving: boolean;
  onClose: () => void;
  onSave: (patch: { amount?: number; category?: string; note?: string; occurred_at?: string }) => void;
}) {
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [loadedId, setLoadedId] = useState<string | null>(null);

  // Load the expense into the form whenever a different one is opened
  if (expense && expense.id !== loadedId) {
    setLoadedId(expense.id);
    setAmount(String(Number(expense.amount)));
    setCategory(expense.category);
    setNote(expense.note ?? "");
    setDate(format(new Date(expense.occurred_at), "yyyy-MM-dd"));
  }
  if (!expense && loadedId !== null) setLoadedId(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expense) return;
    const n = parseFloat(amount);
    if (!n || n <= 0) {
      toast.error("Enter a valid amount");
      return;
    }
    // Keep the original time of day, change only the date
    const original = new Date(expense.occurred_at);
    const [y, m, d] = date.split("-").map(Number);
    const when = new Date(original);
    if (y && m && d) when.setFullYear(y, m - 1, d);
    if (when > new Date()) {
      toast.error("The date can't be in the future");
      return;
    }
    onSave({ amount: n, category, note: note.trim(), occurred_at: when.toISOString() });
  };

  return (
    <Dialog open={expense !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border border-border bg-card text-card-foreground shadow-2xl rounded-2xl w-[calc(100vw-2rem)] sm:max-w-md p-5 sm:p-6">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold text-foreground">Edit expense</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-5">
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-11 text-base"
                autoFocus
              />
              <div className="grid h-11 place-items-center rounded-md border border-border px-3 text-sm font-semibold text-muted-foreground">{CURRENCY}</div>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Category</label>
              <CategoryPicker value={category} onChange={setCategory} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Note</label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you buy? (optional)" className="h-10" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Date</label>
              <Input type="date" value={date} max={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setDate(e.target.value)} className="h-10" />
            </div>
          </div>
          <DialogFooter className="flex-row justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} className="h-9 rounded-xl text-xs">Cancel</Button>
            <Button type="submit" size="sm" disabled={saving} className="h-9 rounded-xl px-4 text-xs font-semibold">
              {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Income ──────────────────────────────────────────────────────────────────

function SourcePicker({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const { value: custom, save } = useUserSetting<string[]>("income-sources", NO_SOURCES);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const sources = useMemo(() => {
    const out = [...BUILT_IN_SOURCES];
    for (const c of custom) if (!out.some((x) => x.toLowerCase() === c.toLowerCase())) out.push(c);
    if (value && !out.includes(value)) out.push(value);
    return out;
  }, [custom, value]);

  const add = () => {
    const name = draft.trim().replace(/\s+/g, " ");
    setDraft("");
    setAdding(false);
    if (!name) return;
    const existing = sources.find((x) => x.toLowerCase() === name.toLowerCase());
    if (existing) return onChange(existing);
    save([...custom, name]);
    onChange(name);
  };

  return (
    <div className="flex flex-wrap gap-2">
      {sources.map((s) => {
        const isCustom = custom.includes(s);
        return (
          <span
            key={s}
            className={cn(
              "group/chip flex items-center rounded-full border text-xs transition",
              value === s ? "border-emerald-500/50 bg-emerald-500/15 text-foreground" : "border-white/10 bg-white/[0.03] text-muted-foreground hover:text-foreground"
            )}
          >
            <button type="button" onClick={() => onChange(s)} className={cn("py-1.5 pl-3", isCustom ? "pr-1.5" : "pr-3")}>{s}</button>
            {isCustom && (
              <button
                type="button"
                onClick={() => { save(custom.filter((c) => c !== s)); if (value === s) onChange(BUILT_IN_SOURCES[0]); }}
                className="mr-1.5 rounded-full p-0.5 text-muted-foreground/60 hover:text-destructive sm:opacity-0 sm:group-hover/chip:opacity-100"
                title={`Remove "${s}"`}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        );
      })}
      {adding ? (
        <span className="flex items-center gap-1 rounded-full border border-emerald-500/40 bg-background px-2 py-0.5">
          <input
            autoFocus
            value={draft}
            maxLength={40}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); add(); }
              else if (e.key === "Escape") { setDraft(""); setAdding(false); }
            }}
            placeholder="New source"
            className="w-24 bg-transparent px-1 py-1 text-xs text-foreground focus:outline-none"
          />
          <button type="button" onClick={add} className="rounded-full p-0.5 text-emerald-500" title="Add"><Check className="h-3.5 w-3.5" /></button>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex items-center gap-1 rounded-full border border-dashed border-white/20 px-3 py-1.5 text-xs text-muted-foreground hover:border-emerald-500/50 hover:text-emerald-500"
        >
          <Plus className="h-3.5 w-3.5" /> Add source
        </button>
      )}
    </div>
  );
}

function IncomeRow({ income, onEdit, onDelete }: { income: Income; onEdit: () => void; onDelete: () => void }) {
  return (
    <li className="group flex items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1 cursor-pointer" onClick={onEdit}>
        <p className="truncate text-sm font-medium text-foreground">{income.note || income.source}</p>
        <p className="text-[11px] text-muted-foreground">
          Income · {income.source} · {format(new Date(income.received_at), "p")}
        </p>
      </div>
      <p className="shrink-0 text-sm font-semibold tabular-nums text-emerald-500">
        +{money(income.amount)} <span className="text-[11px] font-normal text-muted-foreground">{CURRENCY}</span>
      </p>
      <button type="button" onClick={onEdit} className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-primary/10 hover:text-primary sm:opacity-0 sm:group-hover:opacity-100" title="Edit income">
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button type="button" onClick={onDelete} className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100" title="Delete income">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

function EditIncomeDialog({ income, onClose }: { income: Income | null; onClose: () => void }) {
  const update = useUpdateIncome();
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [loadedId, setLoadedId] = useState<string | null>(null);
  if (income && income.id !== loadedId) {
    setLoadedId(income.id);
    setAmount(String(income.amount));
    setSource(income.source);
    setNote(income.note ?? "");
    setDate(format(new Date(income.received_at), "yyyy-MM-dd"));
  }
  if (!income && loadedId !== null) setLoadedId(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!income) return;
    const n = parseFloat(amount);
    if (!n || n <= 0) return toast.error("Enter a valid amount");
    const when = new Date(income.received_at);
    const [y, m, d] = date.split("-").map(Number);
    if (y && m && d) when.setFullYear(y, m - 1, d);
    update.mutate(
      { id: income.id, patch: { amount: n, source, note: note.trim(), received_at: when.toISOString() } },
      { onSuccess: () => { toast.success("Income updated"); onClose(); }, onError: (err) => toast.error(err.message) }
    );
  };

  return (
    <Dialog open={income !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100vw-2rem)] rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-2xl sm:max-w-md sm:p-6">
        <form onSubmit={submit}>
          <DialogHeader><DialogTitle className="font-display text-lg font-bold">Edit income</DialogTitle></DialogHeader>
          <div className="space-y-4 py-5">
            <Input type="number" step="0.01" min="0" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-11 text-base" autoFocus />
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Source</label>
              <SourcePicker value={source} onChange={setSource} />
            </div>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="h-10" />
            <Input type="date" value={date} max={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setDate(e.target.value)} className="h-10" />
          </div>
          <DialogFooter className="flex-row justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} className="h-9 rounded-xl text-xs">Cancel</Button>
            <Button type="submit" size="sm" disabled={update.isPending} className="h-9 rounded-xl px-4 text-xs font-semibold">Save changes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Debts ───────────────────────────────────────────────────────────────────

function dueLabel(d: Debt) {
  if (!d.due_date) return null;
  const due = startOfDay(new Date(d.due_date));
  const today = startOfDay(new Date());
  const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return { text: `${Math.abs(days)}d overdue`, overdue: true };
  if (days === 0) return { text: "Due today", overdue: true };
  if (days === 1) return { text: "Due tomorrow", overdue: false };
  return { text: `Due ${format(due, "MMM d")}`, overdue: false };
}

function DebtsCard({ debts, onOpen, onAdd }: { debts: Debt[]; onOpen: (d: Debt) => void; onAdd: () => void }) {
  const [showSettled, setShowSettled] = useState(false);
  const open = debts.filter((d) => !d.settled);
  const settled = debts.filter((d) => d.settled);

  return (
    <div className="glass-card space-y-3 rounded-3xl p-5 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          <HandCoins className="h-4 w-4 text-primary" /> Debts
        </h2>
        <button onClick={onAdd} className="text-xs font-medium text-primary hover:underline">+ Add debt</button>
      </div>

      {open.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">No open debts.</p>
      ) : (
        <ul className="space-y-2">
          {open.map((d) => (
            <DebtRow key={d.id} debt={d} onOpen={() => onOpen(d)} />
          ))}
        </ul>
      )}

      {settled.length > 0 && (
        <div>
          <button onClick={() => setShowSettled((v) => !v)} className="text-xs text-muted-foreground hover:text-foreground">
            {showSettled ? "Hide" : "Show"} settled ({settled.length})
          </button>
          {showSettled && (
            <ul className="mt-2 space-y-2 opacity-70">
              {settled.map((d) => (
                <DebtRow key={d.id} debt={d} onOpen={() => onOpen(d)} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function DebtRow({ debt, onOpen }: { debt: Debt; onOpen: () => void }) {
  const due = dueLabel(debt);
  const owe = debt.direction === "i_owe";
  const pct = debt.amount > 0 ? (debt.paid / debt.amount) * 100 : 0;
  return (
    <li>
      <button onClick={onOpen} className="w-full rounded-xl border border-white/10 p-3 text-left transition hover:bg-white/[0.04]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{debt.person}</p>
            <p className="text-[11px] text-muted-foreground">
              <span className={owe ? "text-destructive" : "text-emerald-500"}>{owe ? "You owe" : "Owes you"}</span>
              {debt.note && ` · ${debt.note}`}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className={cn("text-sm font-semibold tabular-nums", debt.settled ? "text-muted-foreground line-through" : owe ? "text-destructive" : "text-emerald-500")}>
              {money(debt.settled ? debt.amount : debt.remaining)} <span className="text-[11px] font-normal text-muted-foreground">{CURRENCY}</span>
            </p>
            {debt.settled ? (
              <p className="text-[10px] text-muted-foreground">Settled</p>
            ) : due ? (
              <p className={cn("text-[10px]", due.overdue ? "font-semibold text-destructive" : "text-muted-foreground")}>{due.text}</p>
            ) : null}
          </div>
        </div>
        {!debt.settled && debt.paid > 0 && (
          <div className="mt-2">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full", owe ? "bg-destructive/70" : "bg-emerald-500")} style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1 text-[10px] text-muted-foreground">
              {money(debt.paid, 0)} of {money(debt.amount, 0)} {owe ? "paid back" : "received"}
            </p>
          </div>
        )}
      </button>
    </li>
  );
}

function DebtDialog({
  debt,
  onClose,
  onLogExpense,
}: {
  debt: Debt | null;
  onClose: () => void;
  onLogExpense: ReturnType<typeof useCreateExpense>;
}) {
  const addPayment = useAddDebtPayment();
  const deletePayment = useDeleteDebtPayment();
  const updateDebt = useUpdateDebt();
  const deleteDebt = useDeleteDebt();
  const createIncome = useCreateIncome();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [alsoLog, setAlsoLog] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  if (debt && debt.id !== loadedId) {
    setLoadedId(debt.id);
    setAmount(debt.remaining > 0 ? String(debt.remaining) : "");
    setDate(format(new Date(), "yyyy-MM-dd"));
    setAlsoLog(true);
  }
  if (!debt && loadedId !== null) setLoadedId(null);
  if (!debt) return null;

  const owe = debt.direction === "i_owe";

  const record = (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseFloat(amount);
    if (!n || n <= 0) return toast.error("Enter a valid amount");
    if (n > debt.remaining) return toast.error(`That's more than the remaining ${money(debt.remaining)}`);
    const paidAt = new Date(date + "T12:00:00").toISOString();
    addPayment.mutate(
      { id: debt.id, amount: n, paid_at: paidAt },
      {
        onSuccess: () => {
          toast.success(n >= debt.remaining ? "Debt settled" : "Payment recorded");
          if (alsoLog) {
            if (owe) onLogExpense.mutate({ amount: n, category: "Debt repayment", note: `Paid back ${debt.person}`, occurred_at: paidAt });
            else createIncome.mutate({ amount: n, source: "Debt repaid", note: `${debt.person} paid back`, received_at: paidAt });
          }
          setAmount("");
        },
        onError: (err) => toast.error(err.message),
      }
    );
  };

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="w-[calc(100vw-2rem)] rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-2xl sm:max-w-md sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold">{debt.person}</DialogTitle>
            <p className="text-xs text-muted-foreground">
              <span className={owe ? "text-destructive" : "text-emerald-500"}>{owe ? "You owe" : "Owes you"}</span> · {money(debt.amount)} {CURRENCY}
              {debt.due_date && ` · due ${format(new Date(debt.due_date), "MMM d, yyyy")}`}
              {debt.note && ` · ${debt.note}`}
            </p>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl border border-border p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{owe ? "Paid back" : "Received"}</p>
                <p className="mt-0.5 font-semibold tabular-nums">{money(debt.paid)}</p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Remaining</p>
                <p className={cn("mt-0.5 font-semibold tabular-nums", owe ? "text-destructive" : "text-emerald-500")}>{money(debt.remaining)}</p>
              </div>
            </div>

            {!debt.settled && (
              <form onSubmit={record} className="space-y-2 rounded-xl border border-border p-3">
                <p className="text-xs font-semibold text-foreground">{owe ? "Record a repayment" : "Record money received"}</p>
                <div className="grid grid-cols-[1fr_9rem] gap-2">
                  <Input type="number" step="0.01" min="0" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount" className="h-10" />
                  <Input type="date" value={date} max={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setDate(e.target.value)} className="h-10" />
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={alsoLog} onChange={(e) => setAlsoLog(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--primary)]" />
                  {owe ? 'Also log it as an expense ("Debt repayment")' : 'Also log it as income ("Debt repaid")'}
                </label>
                <Button type="submit" size="sm" disabled={addPayment.isPending} className="h-9 w-full rounded-xl text-xs font-semibold">
                  {addPayment.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Save payment
                </Button>
              </form>
            )}

            {debt.payments.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold text-foreground">History</p>
                <ul className="max-h-40 divide-y divide-border overflow-y-auto">
                  {debt.payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                      <span className="text-muted-foreground">{format(new Date(p.paid_at), "MMM d, yyyy")}</span>
                      <span className="flex items-center gap-2">
                        <span className="font-medium tabular-nums text-foreground">{money(p.amount)}</span>
                        <button
                          type="button"
                          onClick={() => deletePayment.mutate({ id: debt.id, paymentId: p.id }, { onError: (err) => toast.error(err.message) })}
                          className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                          title="Remove payment"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <DialogFooter className="flex-row flex-wrap justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} className="h-9 text-xs text-destructive">
              <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                updateDebt.mutate(
                  { id: debt.id, patch: { settled: !debt.settled } },
                  { onSuccess: () => toast.success(debt.settled ? "Debt reopened" : "Marked as settled"), onError: (err) => toast.error(err.message) }
                )
              }
              className="h-9 rounded-xl text-xs"
            >
              {debt.settled ? "Reopen" : "Mark as settled"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this debt?"
        description="The debt and its payment history will be permanently deleted. Logged expenses or income stay."
        confirmLabel="Delete Debt"
        onConfirm={() => {
          deleteDebt.mutate(debt.id, { onSuccess: () => toast.success("Debt deleted"), onError: (err) => toast.error(err.message) });
          setConfirmDelete(false);
          onClose();
        }}
      />
    </>
  );
}
