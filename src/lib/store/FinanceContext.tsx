"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { buildDemoFinanceState, buildEmptyUserState } from "./sample-data";
import {
  calculateLevelFromXp,
  evaluateStreakTransition,
  XP_REWARDS,
} from "@/lib/domain/gamification";
import {
  determineFirstBillingMonth,
  generateInstallmentPlan,
} from "@/lib/domain/installments";
import { addMonths, getCurrentDateISO, getCurrentMonthKey } from "@/lib/domain/money";
import { applyLabelRules } from "@/lib/domain/ofx-csv";
import { autoCategorizeTransaction } from "@/lib/domain/categorizer";
import {
  PRESET_THEMES,
  ThemeTokensSchema,
  type ThemeTokens,
} from "@/lib/domain/theme";
import { useTheme } from "@/components/theme/ThemeProvider";
import type {
  Account,
  BankConnection,
  BillPayment,
  BudgetEnvelope,
  CardInstallment,
  CardPurchase,
  Category,
  CreditCard,
  FinanceState,
  Goal,
  Income,
  InvestmentPlan,
  LabelRule,
  NavTabKey,
  RecurringBill,
  SharedDebt,
  Transaction,
  WidgetKey,
} from "@/types/finance";

const DEMO_STORAGE_KEY = "financee_demo_state_v2";
const THEME_STORAGE_KEY = "financee_theme_v2";
const USER_CACHE_PREFIX = "financee_user_cache_v1_";
const CUSTOM_CARDS_KEY = "financee_custom_cards_v1";

function getCustomizedCardIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(CUSTOM_CARDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function markCardCustomized(cardId: string): void {
  if (typeof window === "undefined") return;
  try {
    const set = getCustomizedCardIds();
    set.add(cardId);
    window.localStorage.setItem(CUSTOM_CARDS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

function defaultBankBrandColor(institutionName: string): string {
  const n = institutionName.toLowerCase();
  if (n.includes("inter")) return "#F97316";
  if (n.includes("brasil") || n === "bb") return "#EAB308";
  if (n.includes("nubank") || n.includes("nu ")) return "#8B5CF6";
  if (n.includes("itaú") || n.includes("itau")) return "#EA580C";
  if (n.includes("bradesco")) return "#DC2626";
  if (n.includes("santander")) return "#B91C1C";
  if (n.includes("c6")) return "#1F2937";
  if (n.includes("btg")) return "#1D4ED8";
  if (n.includes("caixa")) return "#2563EB";
  if (n.includes("mercado pago")) return "#0284C7";
  if (n.includes("picpay")) return "#16A34A";
  if (n.includes("xp")) return "#111827";
  return "#6366F1";
}

interface UserCachePayload {
  savedAt: number;
  state: FinanceState;
}

function readUserCache(userId: string): FinanceState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${USER_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserCachePayload> | FinanceState;
    const candidate =
      parsed && typeof parsed === "object" && "state" in parsed && parsed.state
        ? (parsed as UserCachePayload).state
        : (parsed as FinanceState);
    if (
      candidate &&
      candidate.userId === userId &&
      Array.isArray(candidate.accounts) &&
      Array.isArray(candidate.transactions)
    ) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

function mergeById<T extends { id: string }>(server: T[], local: T[]): T[] {
  const safeServer = Array.isArray(server) ? server : [];
  const safeLocal = Array.isArray(local) ? local : [];
  const seen = new Set(safeServer.map((item) => item?.id).filter(Boolean));
  const extras = safeLocal.filter(
    (item) => item && typeof item.id === "string" && item.id && !seen.has(item.id)
  );
  return [...safeServer, ...extras];
}

/**
 * Merge data loaded from Supabase with the local cache. Server rows always win
 * for items with the same id, but anything that was created locally and failed
 * to reach Supabase (or hasn't synced yet) is preserved instead of vanishing
 * after a page refresh.
 */
function mergeFinanceStates(server: FinanceState, local: FinanceState): FinanceState {
  if (!local || local.userId !== server.userId) return server;
  return {
    ...server,
    isDemo: false,
    layout: local.layout?.widgets?.length ? local.layout : server.layout,
    bankConnections: mergeById(server.bankConnections, local.bankConnections),
    accounts: mergeById(server.accounts, local.accounts),
    categories: mergeById(server.categories, local.categories),
    labelRules: mergeById(server.labelRules, local.labelRules),
    transactions: mergeById(server.transactions, local.transactions).sort((a, b) =>
      String(b.occurred_on ?? "").localeCompare(String(a.occurred_on ?? ""))
    ),
    cards: mergeById(server.cards, local.cards),
    cardPurchases: mergeById(server.cardPurchases, local.cardPurchases),
    cardInstallments: mergeById(server.cardInstallments, local.cardInstallments),
    incomes: mergeById(server.incomes, local.incomes),
    recurringBills: mergeById(server.recurringBills, local.recurringBills),
    billPayments: mergeById(server.billPayments, local.billPayments),
    budgets: mergeById(server.budgets, local.budgets),
    investmentPlans: mergeById(server.investmentPlans, local.investmentPlans),
    monthClosings: mergeById(server.monthClosings, local.monthClosings),
    goals: mergeById(server.goals, local.goals),
    goalContributions: mergeById(server.goalContributions, local.goalContributions),
    inventory: mergeById(server.inventory, local.inventory),
    achievements: mergeById(server.achievements, local.achievements),
    sharedDebts: mergeById(server.sharedDebts ?? [], local.sharedDebts ?? []),
  };
}

export interface SyncAccountDiagnostic {
  accountName: string;
  accountType: string;
  endpointUsed: string;
  txCount: number;
  error: string | null;
}

export interface SyncDiagnostics {
  fromDate?: string;
  toDate?: string;
  accountsFound?: number;
  transactionsFetched?: number;
  creditCardTransactionsFetched?: number;
  refreshTriggered?: boolean;
  itemStatus?: string;
  executionStatus?: string;
  products?: string[];
  lastUpdatedAt?: string | null;
  perAccount?: SyncAccountDiagnostic[];
  txErrors?: string[];
}

export interface ToastNotice {
  id: string;
  message: string;
  xpDelta?: number;
  coinDelta?: number;
  variant?: "success" | "info" | "warning" | "chest";
}

interface AddTransactionInput {
  account_id: string | null;
  category_id: string | null;
  bank_description: string;
  user_label: string;
  amount_cents: number;
  type: "income" | "expense" | "transfer";
  occurred_on: string;
  notes?: string | null;
  tags?: string[];
  source?: "manual" | "open_finance" | "ofx_csv" | "installment";
}

interface AddCardInput {
  name: string;
  bank_name: string;
  last_four: string;
  credit_limit_cents: number;
  closing_day: number;
  due_day: number;
  color: string;
  sprite: string;
}

interface AddCardPurchaseInput {
  card_id: string;
  category_id: string | null;
  user_label: string;
  bank_description?: string;
  installment_cents?: number;
  total_cents?: number;
  installment_count: number;
  purchased_on: string;
  notes?: string | null;
}

interface AddGoalInput {
  name: string;
  kind: "savings" | "debt_boss";
  sprite: string;
  color: string;
  target_cents: number;
  current_cents: number;
  deadline: string;
  monthly_yield_rate: number;
  priority: "high" | "medium" | "low";
  linked_account_id?: string | null;
}

interface FinanceContextValue {
  state: FinanceState;
  loading: boolean;
  bankFilter: string;
  setBankFilter: (bank: string) => void;
  lastSyncDiagnostics: Record<string, SyncDiagnostics>;
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastNotice, "id">) => void;
  refreshFromServer: () => Promise<void>;
  togglePrivacyMode: () => Promise<void>;
  updateProfile: (patch: { display_name?: string; avatar_sprite?: string }) => Promise<void>;
  updateLayout: (patch: { widgets?: WidgetKey[]; bottom_nav?: NavTabKey[] }) => Promise<void>;
  saveThemeToCloud: (name: string, tokens: ThemeTokens) => Promise<void>;
  // Transactions & Rules
  addTransaction: (input: AddTransactionInput) => Promise<void>;
  labelTransaction: (
    txId: string,
    userLabel: string,
    categoryId: string | null,
    opts?: { notes?: string; tags?: string[]; createRulePattern?: string }
  ) => Promise<void>;
  splitTransaction: (
    txId: string,
    parts: Array<{ userLabel: string; categoryId: string | null; amountCents: number }>
  ) => Promise<void>;
  deleteTransaction: (txId: string) => Promise<void>;
  createLabelRule: (input: {
    match_pattern: string;
    match_type: "contains" | "starts_with" | "exact";
    target_label: string;
    category_id: string | null;
  }) => Promise<void>;
  deleteLabelRule: (ruleId: string) => Promise<void>;
  importBankTransactions: (
    accountId: string,
    items: Array<{
      externalId: string;
      description: string;
      amountCents: number;
      type: "income" | "expense";
      occurredOn: string;
    }>,
    source?: "open_finance" | "ofx_csv"
  ) => Promise<number>;
  autoCategorizeExistingTransactions: () => Promise<number>;
  markInternalTransfer: (txId1: string, txId2: string) => Promise<void>;
  batchApplyRuleToExisting: (
    pattern: string,
    targetLabel: string,
    categoryId: string | null
  ) => Promise<number>;
  // Shared debts ("Quem me deve?" / Rachar Conta)
  addSharedDebt: (input: {
    friend_name: string;
    description: string;
    amount_cents: number;
    transaction_id?: string | null;
  }) => Promise<void>;
  toggleSharedDebtPaid: (debtId: string) => Promise<void>;
  deleteSharedDebt: (debtId: string) => Promise<void>;
  // Cards & Installments
  addCard: (input: AddCardInput) => Promise<void>;
  updateCard: (
    cardId: string,
    patch: Partial<
      Pick<
        CreditCard,
        "name" | "color" | "sprite" | "closing_day" | "due_day" | "credit_limit_cents"
      >
    >
  ) => Promise<void>;
  deleteCard: (cardId: string) => Promise<void>;
  addCardPurchase: (input: AddCardPurchaseInput) => Promise<void>;
  updateCardPurchaseLabel: (
    purchaseId: string,
    userLabel: string,
    categoryId: string | null
  ) => Promise<void>;
  deleteCardPurchase: (purchaseId: string) => Promise<void>;
  reconcileInstallment: (installmentId: string, transactionId: string) => Promise<void>;
  markInstallmentPaid: (installmentId: string) => Promise<void>;
  payCardInvoiceForMonth: (cardId: string, billingMonth: string) => Promise<number>;
  // Plan (Income, Fixed Bills, Investments, Envelopes, Closing)
  addIncome: (input: Omit<Income, "id" | "user_id">) => Promise<void>;
  deleteIncome: (id: string) => Promise<void>;
  addRecurringBill: (input: Omit<RecurringBill, "id" | "user_id">) => Promise<void>;
  deleteRecurringBill: (id: string) => Promise<void>;
  toggleBillPayment: (billId: string, month: string, amountCents: number) => Promise<void>;
  upsertBudgetEnvelope: (categoryId: string, month: string, limitCents: number) => Promise<void>;
  addInvestmentPlan: (input: Omit<InvestmentPlan, "id" | "user_id">) => Promise<void>;
  deleteInvestmentPlan: (id: string) => Promise<void>;
  completePaydayRitual: () => Promise<void>;
  closeCurrentMonth: (params: {
    month: string;
    totalIncomeCents: number;
    totalSpentCents: number;
    totalSavedCents: number;
    withinBudget: boolean;
    goalsMet: boolean;
  }) => Promise<void>;
  // Goals
  addGoal: (input: AddGoalInput) => Promise<void>;
  deleteGoal: (goalId: string) => Promise<void>;
  contributeToGoal: (goalId: string, amountCents: number, note?: string) => Promise<void>;
  claimGoalMilestone: (goalId: string, milestone: number) => Promise<void>;
  // Accounts & Banks
  addAccount: (input: Omit<Account, "id" | "user_id" | "is_archived">) => Promise<void>;
  updateAccountVisual: (
    accountId: string,
    patch: Partial<Pick<Account, "name" | "color" | "sprite" | "institution_name">>
  ) => Promise<void>;
  updateBankColor: (
    connectionId: string,
    color: string,
    institutionName?: string
  ) => Promise<void>;
  deleteAccount: (accountId: string) => Promise<void>;
  cleanupZeroPlaceholderAccounts: () => Promise<number>;
  addBankConnection: (input: {
    provider: "pluggy" | "meupluggy" | "sandbox" | "manual";
    institution_name: string;
    external_item_id?: string | null;
  }) => Promise<BankConnection>;
  syncBankConnection: (
    connectionId: string,
    options?: { silent?: boolean }
  ) => Promise<number>;
  syncAllBankConnections: (options?: { silent?: boolean }) => Promise<number>;
  disconnectBank: (connectionId: string) => Promise<void>;
  // Gamification shop
  buyStreakShield: () => Promise<boolean>;
  buyCosmeticItem: (itemKey: string, itemType: "theme" | "mascot" | "pattern", costCoins: number) => Promise<boolean>;
  claimWeeklyChallenge: (challengeKey: string, coinReward: number, xpReward: number) => Promise<void>;
  // Demo & Account helpers
  loadSampleData: () => Promise<void>;
  signOut: () => Promise<void>;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

const DEFAULT_CATEGORIES_SEED = [
  { name: "Alimentação", type: "expense", icon: "potion", color: "#F97316", sort_order: 1 },
  { name: "Mercado", type: "expense", icon: "bag", color: "#22C55E", sort_order: 2 },
  { name: "Moradia", type: "expense", icon: "home", color: "#6366F1", sort_order: 3 },
  { name: "Transporte", type: "expense", icon: "bolt", color: "#0EA5E9", sort_order: 4 },
  { name: "Saúde", type: "expense", icon: "heart", color: "#EF4444", sort_order: 5 },
  { name: "Lazer", type: "expense", icon: "gamepad", color: "#EC4899", sort_order: 6 },
  { name: "Assinaturas", type: "expense", icon: "scroll", color: "#8B5CF6", sort_order: 7 },
  { name: "Eletrônicos", type: "expense", icon: "gem", color: "#14B8A6", sort_order: 8 },
  { name: "Educação", type: "expense", icon: "book", color: "#EAB308", sort_order: 9 },
  { name: "Salário", type: "income", icon: "coin", color: "#10B981", sort_order: 10 },
  { name: "Freelance", type: "income", icon: "sword", color: "#3B82F6", sort_order: 11 },
  { name: "Investimentos", type: "both", icon: "chest", color: "#F59E0B", sort_order: 12 },
  { name: "Outros", type: "both", icon: "tag", color: "#64748B", sort_order: 13 },
] as const;

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const { setTokens, playSfx, tokens, themeName } = useTheme();
  const [state, setState] = useState<FinanceState>(() => buildDemoFinanceState());
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [bankFilter, setBankFilterState] = useState<string>("all");
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem("financee_bank_filter_v1");
      if (saved) setBankFilterState(saved);
    } catch {
      // ignore
    }
  }, []);
  const setBankFilter = useCallback((bank: string) => {
    setBankFilterState(bank);
    try {
      window.localStorage.setItem("financee_bank_filter_v1", bank);
    } catch {
      // ignore
    }
  }, []);

  // Always keep a synchronous reference to the latest state so sequential
  // multi-bank syncs never operate on stale data.
  const stateRef = useRef<FinanceState>(state);
  stateRef.current = state;
  const [lastSyncDiagnostics, setLastSyncDiagnostics] = useState<Record<string, SyncDiagnostics>>({});
  const applyState = useCallback(
    (updater: (prev: FinanceState) => FinanceState): FinanceState => {
      const next = updater(stateRef.current);
      stateRef.current = next;
      setState(next);
      return next;
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastNotice, "id">) => {
      const id = makeId("toast");
      setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  // Persist demo state to localStorage when in demo mode
  const persistDemoIfNeeded = useCallback((next: FinanceState) => {
    if (next.isDemo && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, []);

  const awardXpAndCoins = useCallback(
    async (
      action: string,
      xpDelta: number,
      coinDelta: number,
      toastMessage?: string,
      variant: ToastNotice["variant"] = "success"
    ) => {
      setState((prev) => {
        const nextXp = prev.profile.xp + xpDelta;
        const nextCoins = Math.max(0, prev.profile.coins + coinDelta);
        const levelInfo = calculateLevelFromXp(nextXp);
        const leveledUp = levelInfo.level > prev.profile.level;

        if (leveledUp) {
          playSfx("levelup");
          pushToast({
            message: `LEVEL UP! Nível ${levelInfo.level} — ${levelInfo.title}!`,
            variant: "chest",
          });
        } else if (toastMessage) {
          playSfx(variant === "chest" ? "chest" : "coin");
          pushToast({ message: toastMessage, xpDelta, coinDelta, variant });
        }

        const next: FinanceState = {
          ...prev,
          profile: {
            ...prev.profile,
            xp: nextXp,
            coins: nextCoins,
            level: levelInfo.level,
            title: levelInfo.title,
          },
        };
        persistDemoIfNeeded(next);

        if (!prev.isDemo) {
          const supabase = createClient();
          void supabase
            .from("profiles")
            .update({
              xp: nextXp,
              coins: nextCoins,
              level: levelInfo.level,
              title: levelInfo.title,
            })
            .eq("id", prev.userId);
          void supabase.from("xp_ledger").insert({
            user_id: prev.userId,
            action,
            xp_delta: xpDelta,
            coin_delta: coinDelta,
          });
        }

        return next;
      });
    },
    [persistDemoIfNeeded, playSfx, pushToast]
  );

  const refreshFromServer = useCallback(async () => {
    setLoading(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        // Load persisted demo state or fresh demo state
        if (typeof window !== "undefined") {
          const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
          if (raw) {
            try {
              const parsed = JSON.parse(raw) as FinanceState;
              if (parsed && parsed.profile && Array.isArray(parsed.accounts)) {
                const hydrated = { ...parsed, isDemo: true };
                stateRef.current = hydrated;
                setState(hydrated);
                setLoading(false);
                return;
              }
            } catch {
              // fallback to fresh demo
            }
          }
        }
        const fresh = buildDemoFinanceState();
        stateRef.current = fresh;
        setState(fresh);
        persistDemoIfNeeded(fresh);
        setLoading(false);
        return;
      }

      // Authenticated Supabase user: ensure bootstrap rows exist
      const displayName =
        (user.user_metadata?.full_name as string | undefined) ||
        (user.user_metadata?.name as string | undefined) ||
        user.email?.split("@")[0] ||
        "Aventureiro";

      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (!existingProfile) {
        await supabase.from("profiles").upsert({ id: user.id, display_name: displayName });
        await supabase.from("home_layouts").upsert({ user_id: user.id });
        await supabase.from("streaks").upsert({ user_id: user.id, shields_available: 1 });
        await supabase.from("user_themes").insert({
          user_id: user.id,
          name: PRESET_THEMES[0].name,
          is_active: true,
          tokens: PRESET_THEMES[0].tokens,
        });
        await supabase.from("categories").insert(
          DEFAULT_CATEGORIES_SEED.map((c) => ({
            ...c,
            user_id: user.id,
            is_system: true,
          }))
        );
        await supabase.from("user_inventory").upsert([
          { user_id: user.id, item_key: "theme:brutal-pastel", item_type: "theme", unlocked_via: "starter" },
          { user_id: user.id, item_key: "theme:arcade-noturno", item_type: "theme", unlocked_via: "starter" },
          { user_id: user.id, item_key: "theme:papel-tinta", item_type: "theme", unlocked_via: "starter" },
          { user_id: user.id, item_key: "mascot:frog", item_type: "mascot", unlocked_via: "starter" },
          { user_id: user.id, item_key: "mascot:cat", item_type: "mascot", unlocked_via: "starter" },
        ]);
      }

      // Load all tables in parallel
      const [
        profileRes,
        layoutRes,
        themeRes,
        connRes,
        accRes,
        catRes,
        ruleRes,
        txRes,
        cardRes,
        purchaseRes,
        instRes,
        incRes,
        billRes,
        bpRes,
        budRes,
        invPlanRes,
        closingRes,
        goalRes,
        gcRes,
        streakRes,
        invRes,
        achRes,
        sharedDebtsRes,
      ] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", user.id).single(),
        supabase.from("home_layouts").select("*").eq("user_id", user.id).maybeSingle(),
        supabase.from("user_themes").select("*").eq("user_id", user.id).eq("is_active", true).limit(1).maybeSingle(),
        supabase.from("bank_connections").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
        supabase.from("accounts").select("*").eq("user_id", user.id).eq("is_archived", false).order("created_at"),
        supabase.from("categories").select("*").eq("user_id", user.id).order("sort_order"),
        supabase.from("label_rules").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
        supabase.from("transactions").select("*").eq("user_id", user.id).order("occurred_on", { ascending: false }).limit(2500),
        supabase.from("cards").select("*").eq("user_id", user.id).eq("is_archived", false).order("created_at"),
        supabase.from("card_purchases").select("*").eq("user_id", user.id).order("purchased_on", { ascending: false }),
        supabase.from("card_installments").select("*").eq("user_id", user.id).order("billing_month"),
        supabase.from("incomes").select("*").eq("user_id", user.id).order("expected_day"),
        supabase.from("recurring_bills").select("*").eq("user_id", user.id).eq("is_active", true).order("due_day"),
        supabase.from("bill_payments").select("*").eq("user_id", user.id),
        supabase.from("budgets").select("*").eq("user_id", user.id),
        supabase.from("investment_plans").select("*").eq("user_id", user.id).eq("is_active", true),
        supabase.from("month_closings").select("*").eq("user_id", user.id).order("month", { ascending: false }),
        supabase.from("goals").select("*").eq("user_id", user.id).order("created_at"),
        supabase.from("goal_contributions").select("*").eq("user_id", user.id).order("contributed_on", { ascending: false }),
        supabase.from("streaks").select("*").eq("user_id", user.id).maybeSingle(),
        supabase.from("user_inventory").select("*").eq("user_id", user.id),
        supabase.from("user_achievements").select("*").eq("user_id", user.id),
        supabase.from("shared_debts").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
      ]);

      const base = buildEmptyUserState(user.id, user.email ?? null, displayName);

      if (themeRes.data?.tokens) {
        const parsedTheme = ThemeTokensSchema.safeParse(themeRes.data.tokens);
        if (parsedTheme.success) {
          // Never override a theme customized on this device; the local theme
          // is automatically pushed back to the cloud by the sync effect below.
          let hasLocalTheme = false;
          if (typeof window !== "undefined") {
            try {
              hasLocalTheme = Boolean(window.localStorage.getItem(THEME_STORAGE_KEY));
            } catch {
              hasLocalTheme = false;
            }
          }
          if (!hasLocalTheme) {
            setTokens(parsedTheme.data, themeRes.data.name || "Personalizado");
          }
        }
      }

      const serverState: FinanceState = {
        ...base,
        isDemo: false,
        profile: profileRes.data ?? base.profile,
        layout: layoutRes.data ?? base.layout,
        bankConnections: (connRes.data ?? []) as BankConnection[],
        accounts: (accRes.data ?? []) as Account[],
        categories: (catRes.data ?? []) as Category[],
        labelRules: (ruleRes.data ?? []) as LabelRule[],
        transactions: (txRes.data ?? []) as Transaction[],
        cards: (cardRes.data ?? []) as CreditCard[],
        cardPurchases: (purchaseRes.data ?? []) as CardPurchase[],
        cardInstallments: (instRes.data ?? []) as CardInstallment[],
        incomes: (incRes.data ?? []) as Income[],
        recurringBills: (billRes.data ?? []) as RecurringBill[],
        billPayments: (bpRes.data ?? []) as BillPayment[],
        budgets: (budRes.data ?? []) as BudgetEnvelope[],
        investmentPlans: (invPlanRes.data ?? []) as InvestmentPlan[],
        monthClosings: closingRes.data ?? [],
        goals: (goalRes.data ?? []).map((g) => ({
          ...g,
          monthly_yield_rate: Number(g.monthly_yield_rate ?? 0),
        })) as Goal[],
        goalContributions: gcRes.data ?? [],
        streak: streakRes.data ?? base.streak,
        inventory: invRes.data ?? [],
        achievements: achRes.data ?? [],
        sharedDebts: (sharedDebtsRes.data ?? []) as SharedDebt[],
      };

      const cached = readUserCache(user.id);
      const mergedState = cached ? mergeFinanceStates(serverState, cached) : serverState;
      stateRef.current = mergedState;
      setState(mergedState);
    } catch (err) {
      console.error("Erro ao carregar dados do FINANCEE:", err);
      // Fall back to local cache if available so the app never opens empty
      try {
        const supabase = createClient();
        const { data: authData } = await supabase.auth.getUser();
        const cached = authData.user ? readUserCache(authData.user.id) : null;
        if (cached) {
          stateRef.current = cached;
          setState(cached);
          return;
        }
      } catch {
        // ignore
      }
      pushToast({ message: "Erro ao sincronizar dados. Tente novamente.", variant: "warning" });
    } finally {
      setLoading(false);
    }
  }, [persistDemoIfNeeded, pushToast, setTokens]);

  useEffect(() => {
    void refreshFromServer();
  }, [refreshFromServer]);

  // Keep a local mirror of the full state for ALL users (demo and logged-in).
  // On load it is merged back with Supabase data, so a failed/slow cloud write
  // (card purchases, installments, transactions, etc.) never makes data vanish.
  useEffect(() => {
    if (loading || typeof window === "undefined") return;
    if (state.isDemo || !state.userId) return;
    try {
      const payload: UserCachePayload = { savedAt: Date.now(), state };
      window.localStorage.setItem(
        `${USER_CACHE_PREFIX}${state.userId}`,
        JSON.stringify(payload)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [state, loading]);

  // Auto-save theme customization to the cloud (debounced) for logged-in users.
  useEffect(() => {
    if (loading || state.isDemo || !state.userId) return;
    const userId = state.userId;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const supabase = createClient();
          const { data: existing } = await supabase
            .from("user_themes")
            .select("id")
            .eq("user_id", userId)
            .eq("is_active", true)
            .limit(1)
            .maybeSingle();
          if (existing) {
            await supabase
              .from("user_themes")
              .update({ name: themeName, tokens, updated_at: new Date().toISOString() })
              .eq("id", existing.id);
          } else {
            await supabase.from("user_themes").insert({
              user_id: userId,
              name: themeName,
              is_active: true,
              tokens,
            });
          }
        } catch {
          // Local theme is still saved in localStorage
        }
      })();
    }, 700);
    return () => clearTimeout(timer);
  }, [tokens, themeName, loading, state.isDemo, state.userId]);

  const togglePrivacyMode = useCallback(async () => {
    setState((prev) => {
      const nextPrivacy = !prev.profile.privacy_mode;
      const next = {
        ...prev,
        profile: { ...prev.profile, privacy_mode: nextPrivacy },
      };
      persistDemoIfNeeded(next);
      if (!prev.isDemo) {
        const supabase = createClient();
        void supabase.from("profiles").update({ privacy_mode: nextPrivacy }).eq("id", prev.userId);
      }
      return next;
    });
  }, [persistDemoIfNeeded]);

  const updateProfile = useCallback(
    async (patch: { display_name?: string; avatar_sprite?: string }) => {
      setState((prev) => {
        const next = { ...prev, profile: { ...prev.profile, ...patch } };
        persistDemoIfNeeded(next);
        if (!prev.isDemo) {
          const supabase = createClient();
          void supabase.from("profiles").update(patch).eq("id", prev.userId);
        }
        return next;
      });
    },
    [persistDemoIfNeeded]
  );

  const updateLayout = useCallback(
    async (patch: { widgets?: WidgetKey[]; bottom_nav?: NavTabKey[] }) => {
      setState((prev) => {
        const nextLayout = { ...prev.layout, ...patch };
        const next = { ...prev, layout: nextLayout };
        persistDemoIfNeeded(next);
        if (!prev.isDemo) {
          const supabase = createClient();
          void supabase
            .from("home_layouts")
            .upsert({
              user_id: prev.userId,
              widgets: nextLayout.widgets,
              bottom_nav: nextLayout.bottom_nav,
              updated_at: new Date().toISOString(),
            });
        }
        return next;
      });
    },
    [persistDemoIfNeeded]
  );

  const saveThemeToCloud = useCallback(
    async (name: string, tokens: ThemeTokens) => {
      setTokens(tokens, name);
      if (!state.isDemo) {
        const supabase = createClient();
        const { data: existing } = await supabase
          .from("user_themes")
          .select("id")
          .eq("user_id", state.userId)
          .eq("is_active", true)
          .limit(1)
          .maybeSingle();

        if (existing) {
          await supabase
            .from("user_themes")
            .update({ name, tokens, updated_at: new Date().toISOString() })
            .eq("id", existing.id);
        } else {
          await supabase.from("user_themes").insert({
            user_id: state.userId,
            name,
            is_active: true,
            tokens,
          });
        }
      }
    },
    [setTokens, state.isDemo, state.userId]
  );

  const addTransaction = useCallback(
    async (input: AddTransactionInput) => {
      const current = stateRef.current;
      const id = makeId("tx");
      const tx: Transaction = {
        id,
        user_id: current.userId,
        account_id: input.account_id,
        category_id: input.category_id,
        external_transaction_id: null,
        source: input.source ?? "manual",
        bank_description: input.bank_description || input.user_label,
        user_label: input.user_label || null,
        amount_cents: Math.abs(Math.round(input.amount_cents)),
        type: input.type,
        occurred_on: input.occurred_on,
        notes: input.notes ?? null,
        tags: input.tags ?? [],
        receipt_path: null,
        parent_transaction_id: null,
        transfer_pair_id: null,
        is_labeled: Boolean(input.user_label?.trim()),
      };

      const delta =
        tx.type === "income" ? tx.amount_cents : tx.type === "expense" ? -tx.amount_cents : 0;
      const next = applyState((prev) => {
        const nextAccounts = prev.accounts.map((a) =>
          a.id === tx.account_id ? { ...a, balance_cents: a.balance_cents + delta } : a
        );
        const merged: FinanceState = {
          ...prev,
          accounts: nextAccounts,
          transactions: [tx, ...prev.transactions],
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        const { error: txError } = await supabase.from("transactions").insert(tx);
        if (txError) {
          console.error("Erro ao salvar transação:", txError.message);
          pushToast({
            message: "Lançamento salvo neste dispositivo, mas houve erro ao salvar na nuvem.",
            variant: "warning",
          });
        }
        if (tx.account_id && tx.type !== "transfer") {
          const targetAcc = next.accounts.find((a) => a.id === tx.account_id);
          if (targetAcc) {
            await supabase
              .from("accounts")
              .update({ balance_cents: targetAcc.balance_cents })
              .eq("id", targetAcc.id);
          }
        }
      }

      await awardXpAndCoins(
        "add_transaction",
        XP_REWARDS.LABEL_TX,
        1,
        "Lançamento registrado!"
      );
    },
    [applyState, awardXpAndCoins, persistDemoIfNeeded, pushToast]
  );

  const labelTransaction = useCallback(
    async (
      txId: string,
      userLabel: string,
      categoryId: string | null,
      opts?: { notes?: string; tags?: string[]; createRulePattern?: string }
    ) => {
      const remainingBefore = state.transactions.filter((t) => !t.is_labeled).length;
      const wasUnlabeled = state.transactions.some((t) => t.id === txId && !t.is_labeled);

      let newRule: LabelRule | null = null;
      if (opts?.createRulePattern?.trim()) {
        newRule = {
          id: makeId("rule"),
          user_id: state.userId,
          match_pattern: opts.createRulePattern.trim().toUpperCase(),
          match_type: "contains",
          target_label: userLabel.trim(),
          category_id: categoryId,
          is_active: true,
        };
      }

      setState((prev) => {
        const nextTxs = prev.transactions.map((t) =>
          t.id === txId
            ? {
                ...t,
                user_label: userLabel.trim(),
                category_id: categoryId,
                notes: opts?.notes ?? t.notes,
                tags: opts?.tags ?? t.tags,
                is_labeled: true,
              }
            : t
        );
        const next: FinanceState = {
          ...prev,
          transactions: nextTxs,
          labelRules: newRule ? [newRule, ...prev.labelRules] : prev.labelRules,
        };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase
          .from("transactions")
          .update({
            user_label: userLabel.trim(),
            category_id: categoryId,
            notes: opts?.notes,
            tags: opts?.tags,
            is_labeled: true,
          })
          .eq("id", txId);
        if (newRule) {
          await supabase.from("label_rules").insert(newRule);
        }
      }

      if (wasUnlabeled && remainingBefore === 1) {
        await awardXpAndCoins(
          "clear_unlabeled_stack",
          XP_REWARDS.LABEL_TX + XP_REWARDS.CLEAR_UNLABELED_STACK,
          25,
          "Pilha zerada! Baú pequeno aberto!",
          "chest"
        );
      } else {
        await awardXpAndCoins("label_tx", XP_REWARDS.LABEL_TX, 2, "Transação legendada!");
      }
    },
    [awardXpAndCoins, persistDemoIfNeeded, state.isDemo, state.transactions, state.userId]
  );

  const splitTransaction = useCallback(
    async (
      txId: string,
      parts: Array<{ userLabel: string; categoryId: string | null; amountCents: number }>
    ) => {
      const parent = state.transactions.find((t) => t.id === txId);
      if (!parent || parts.length < 2) return;

      const children: Transaction[] = parts.map((p) => ({
        ...parent,
        id: makeId("tx"),
        user_label: p.userLabel,
        category_id: p.categoryId,
        amount_cents: p.amountCents,
        parent_transaction_id: parent.id,
        is_labeled: true,
      }));

      setState((prev) => {
        const next: FinanceState = {
          ...prev,
          transactions: [
            ...children,
            ...prev.transactions.filter((t) => t.id !== parent.id),
          ],
        };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("transactions").insert(children);
        await supabase.from("transactions").delete().eq("id", parent.id);
      }
      pushToast({ message: `Transação dividida em ${parts.length} partes!`, variant: "success" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo, state.transactions]
  );

  const deleteTransaction = useCallback(
    async (txId: string) => {
      setState((prev) => {
        const next = {
          ...prev,
          transactions: prev.transactions.filter((t) => t.id !== txId),
        };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("transactions").delete().eq("id", txId);
      }
      pushToast({ message: "Transação removida.", variant: "info" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo]
  );

  const createLabelRule = useCallback(
    async (input: {
      match_pattern: string;
      match_type: "contains" | "starts_with" | "exact";
      target_label: string;
      category_id: string | null;
    }) => {
      const rule: LabelRule = {
        id: makeId("rule"),
        user_id: state.userId,
        ...input,
        is_active: true,
      };
      setState((prev) => {
        const next = { ...prev, labelRules: [rule, ...prev.labelRules] };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("label_rules").insert(rule);
      }
      pushToast({ message: "Regra automática criada!", variant: "success" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo, state.userId]
  );

  const deleteLabelRule = useCallback(
    async (ruleId: string) => {
      setState((prev) => {
        const next = { ...prev, labelRules: prev.labelRules.filter((r) => r.id !== ruleId) };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("label_rules").delete().eq("id", ruleId);
      }
    },
    [persistDemoIfNeeded, state.isDemo]
  );

  const importBankTransactions = useCallback(
    async (
      accountId: string,
      items: Array<{
        externalId: string;
        description: string;
        amountCents: number;
        type: "income" | "expense";
        occurredOn: string;
      }>,
      source: "open_finance" | "ofx_csv" = "ofx_csv"
    ): Promise<number> => {
      const current = stateRef.current;
      const existingExtIds = new Set(
        current.transactions.map((t) => t.external_transaction_id).filter(Boolean)
      );

      const rulesForMatcher = current.labelRules.map((r) => ({
        matchPattern: r.match_pattern,
        matchType: r.match_type,
        targetLabel: r.target_label,
        categoryId: r.category_id,
        isActive: r.is_active,
      }));

      const newTxs: Transaction[] = [];
      for (const item of items) {
        if (existingExtIds.has(item.externalId)) continue;
        existingExtIds.add(item.externalId);
        const matched = applyLabelRules(item.description, rulesForMatcher);
        const auto = matched
          ? null
          : autoCategorizeTransaction(item.description, item.type, current.categories);
        const resolvedLabel =
          matched?.userLabel ??
          (auto?.confidence === "high" ? auto.suggestedLabel : null);
        const resolvedCategoryId = matched?.categoryId ?? auto?.categoryId ?? null;

        newTxs.push({
          id: makeId("tx"),
          user_id: current.userId,
          account_id: accountId,
          category_id: resolvedCategoryId,
          external_transaction_id: item.externalId,
          source,
          bank_description: item.description,
          user_label: resolvedLabel,
          amount_cents: Math.abs(Math.round(item.amountCents)),
          type: item.type,
          occurred_on: item.occurredOn,
          notes: null,
          tags: [],
          receipt_path: null,
          parent_transaction_id: null,
          transfer_pair_id: null,
          is_labeled: Boolean(matched?.userLabel),
        });
      }

      if (newTxs.length === 0) return 0;

      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          transactions: [...newTxs, ...prev.transactions],
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        const CHUNK_SIZE = 100;
        let failedChunks = 0;
        for (let i = 0; i < newTxs.length; i += CHUNK_SIZE) {
          const chunk = newTxs.slice(i, i + CHUNK_SIZE);
          const { error } = await supabase.from("transactions").insert(chunk);
          if (error) {
            // Fallback row-by-row if a single duplicate external_transaction_id collided
            for (const row of chunk) {
              const { error: rowErr } = await supabase.from("transactions").insert(row);
              if (rowErr && !rowErr.message.toLowerCase().includes("duplicate")) {
                failedChunks += 1;
                console.error("Erro ao salvar transação importada:", rowErr.message);
              }
            }
          }
        }
        if (failedChunks > 0) {
          pushToast({
            message: "Algumas transações falharam ao salvar na nuvem.",
            variant: "warning",
          });
        }
      }

      await awardXpAndCoins(
        "import_transactions",
        15,
        10,
        `${newTxs.length} transações importadas!`
      );

      return newTxs.length;
    },
    [applyState, awardXpAndCoins, persistDemoIfNeeded, pushToast]
  );

  const autoCategorizeExistingTransactions = useCallback(async (): Promise<number> => {
    const current = stateRef.current;
    const updates: Array<{ id: string; category_id: string; user_label: string | null }> = [];
    const rulesForMatcher = current.labelRules.map((r) => ({
      matchPattern: r.match_pattern,
      matchType: r.match_type,
      targetLabel: r.target_label,
      categoryId: r.category_id,
      isActive: r.is_active,
    }));

    for (const tx of current.transactions) {
      if (tx.category_id) continue;
      const ruleMatch = applyLabelRules(tx.bank_description || tx.user_label || "", rulesForMatcher);
      if (ruleMatch?.categoryId) {
        updates.push({
          id: tx.id,
          category_id: ruleMatch.categoryId,
          user_label: tx.user_label ?? ruleMatch.userLabel,
        });
        continue;
      }
      const auto = autoCategorizeTransaction(
        tx.user_label || tx.bank_description,
        tx.type,
        current.categories
      );
      if (auto.categoryId) {
        updates.push({
          id: tx.id,
          category_id: auto.categoryId,
          user_label: tx.user_label ?? (auto.confidence === "high" ? auto.suggestedLabel : null),
        });
      }
    }

    if (updates.length === 0) {
      pushToast({ message: "Todas as transações reconhecíveis já estão categorizadas!", variant: "info" });
      return 0;
    }

    const updateById = new Map(updates.map((u) => [u.id, u]));
    const next = applyState((prev) => {
      const merged: FinanceState = {
        ...prev,
        transactions: prev.transactions.map((t) => {
          const patch = updateById.get(t.id);
          return patch
            ? { ...t, category_id: patch.category_id, user_label: patch.user_label ?? t.user_label }
            : t;
        }),
      };
      persistDemoIfNeeded(merged);
      return merged;
    });

    if (!next.isDemo) {
      const supabase = createClient();
      for (const patch of updates) {
        await supabase
          .from("transactions")
          .update({ category_id: patch.category_id, user_label: patch.user_label })
          .eq("id", patch.id);
      }
    }

    await awardXpAndCoins(
      "auto_categorize",
      15,
      10,
      `${updates.length} transações categorizadas automaticamente!`
    );
    return updates.length;
  }, [applyState, awardXpAndCoins, persistDemoIfNeeded, pushToast]);

  const markInternalTransfer = useCallback(
    async (txId1: string, txId2: string) => {
      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          transactions: prev.transactions.map((t) =>
            t.id === txId1
              ? { ...t, type: "transfer", transfer_pair_id: txId2 }
              : t.id === txId2
                ? { ...t, type: "transfer", transfer_pair_id: txId1 }
                : t
          ),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });
      if (!next.isDemo) {
        const supabase = createClient();
        await supabase
          .from("transactions")
          .update({ type: "transfer", transfer_pair_id: txId2 })
          .eq("id", txId1);
        await supabase
          .from("transactions")
          .update({ type: "transfer", transfer_pair_id: txId1 })
          .eq("id", txId2);
      }
      pushToast({ message: "Marcado como transferência entre suas contas!", variant: "success" });
    },
    [applyState, persistDemoIfNeeded, pushToast]
  );

  const batchApplyRuleToExisting = useCallback(
    async (pattern: string, targetLabel: string, categoryId: string | null): Promise<number> => {
      const needle = pattern.trim().toUpperCase();
      if (!needle) return 0;
      const current = stateRef.current;
      const matchingIds = current.transactions
        .filter((t) => (t.bank_description || "").toUpperCase().includes(needle))
        .map((t) => t.id);

      if (matchingIds.length === 0) return 0;
      const idSet = new Set(matchingIds);

      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          transactions: prev.transactions.map((t) =>
            idSet.has(t.id)
              ? { ...t, user_label: targetLabel.trim(), category_id: categoryId, is_labeled: true }
              : t
          ),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        await supabase
          .from("transactions")
          .update({ user_label: targetLabel.trim(), category_id: categoryId, is_labeled: true })
          .in("id", matchingIds);
      }

      pushToast({
        message: `Aplicado em ${matchingIds.length} transação(ões) do extrato!`,
        variant: "success",
      });
      return matchingIds.length;
    },
    [applyState, persistDemoIfNeeded, pushToast]
  );

  const addSharedDebt = useCallback(
    async (input: {
      friend_name: string;
      description: string;
      amount_cents: number;
      transaction_id?: string | null;
    }) => {
      const current = stateRef.current;
      const item: SharedDebt = {
        id: makeId("sd"),
        user_id: current.userId,
        transaction_id: input.transaction_id ?? null,
        friend_name: input.friend_name.trim(),
        description: input.description.trim(),
        amount_cents: Math.max(1, Math.round(input.amount_cents)),
        status: "pending",
        created_at: new Date().toISOString(),
        paid_at: null,
      };
      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          sharedDebts: [item, ...(prev.sharedDebts ?? [])],
        };
        persistDemoIfNeeded(merged);
        return merged;
      });
      if (!next.isDemo) {
        const supabase = createClient();
        const { error } = await supabase.from("shared_debts").insert(item);
        if (error) console.error("Erro ao salvar conta dividida:", error.message);
      }
      pushToast({ message: `Registrado: ${item.friend_name} te deve!`, variant: "success" });
    },
    [applyState, persistDemoIfNeeded, pushToast]
  );

  const toggleSharedDebtPaid = useCallback(
    async (debtId: string) => {
      const current = stateRef.current;
      const target = (current.sharedDebts ?? []).find((d) => d.id === debtId);
      if (!target) return;
      const nextStatus: "pending" | "paid" = target.status === "paid" ? "pending" : "paid";
      const paidAt = nextStatus === "paid" ? new Date().toISOString() : null;

      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          sharedDebts: (prev.sharedDebts ?? []).map((d) =>
            d.id === debtId ? { ...d, status: nextStatus, paid_at: paidAt } : d
          ),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });
      if (!next.isDemo) {
        const supabase = createClient();
        await supabase
          .from("shared_debts")
          .update({ status: nextStatus, paid_at: paidAt })
          .eq("id", debtId);
      }
      if (nextStatus === "paid") {
        await awardXpAndCoins("shared_debt_paid", 10, 5, `${target.friend_name} acertou a conta!`);
      }
    },
    [applyState, awardXpAndCoins, persistDemoIfNeeded]
  );

  const deleteSharedDebt = useCallback(
    async (debtId: string) => {
      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          sharedDebts: (prev.sharedDebts ?? []).filter((d) => d.id !== debtId),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });
      if (!next.isDemo) {
        const supabase = createClient();
        await supabase.from("shared_debts").delete().eq("id", debtId);
      }
      pushToast({ message: "Registro removido.", variant: "info" });
    },
    [applyState, persistDemoIfNeeded, pushToast]
  );

  const payCardInvoiceForMonth = useCallback(
    async (cardId: string, billingMonth: string): Promise<number> => {
      const current = stateRef.current;
      const targetIds = current.cardInstallments
        .filter(
          (i) => i.card_id === cardId && i.billing_month === billingMonth && i.status !== "paid"
        )
        .map((i) => i.id);

      if (targetIds.length === 0) {
        pushToast({ message: "Todas as compras dessa fatura já estão pagas!", variant: "info" });
        return 0;
      }

      const idSet = new Set(targetIds);
      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          cardInstallments: prev.cardInstallments.map((i) =>
            idSet.has(i.id) ? { ...i, status: "paid" as const } : i
          ),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        await supabase.from("card_installments").update({ status: "paid" }).in("id", targetIds);
      }

      await awardXpAndCoins(
        "pay_card_invoice",
        25,
        15,
        `Fatura paga! (${targetIds.length} lançamentos quitados)`
      );
      return targetIds.length;
    },
    [applyState, awardXpAndCoins, persistDemoIfNeeded, pushToast]
  );

  const cleanupZeroPlaceholderAccounts = useCallback(async (): Promise<number> => {
    const current = stateRef.current;
    const usedAccountIds = new Set(
      current.transactions.map((t) => t.account_id).filter(Boolean)
    );
    const byInst = new Map<string, Account[]>();
    for (const acc of current.accounts) {
      if (acc.is_archived) continue;
      const key = acc.institution_name.toLowerCase();
      const list = byInst.get(key) ?? [];
      list.push(acc);
      byInst.set(key, list);
    }

    const toArchive: string[] = [];
    for (const list of byInst.values()) {
      if (list.length <= 1) continue;
      const hasRealBalance = list.some((a) => a.balance_cents !== 0 || usedAccountIds.has(a.id));
      if (!hasRealBalance) continue;
      for (const acc of list) {
        if (acc.balance_cents === 0 && !usedAccountIds.has(acc.id)) {
          toArchive.push(acc.id);
        }
      }
    }

    if (toArchive.length === 0) {
      pushToast({ message: "Nenhuma conta duplicada/zerada para limpar!", variant: "info" });
      return 0;
    }

    const idSet = new Set(toArchive);
    const next = applyState((prev) => {
      const merged: FinanceState = {
        ...prev,
        accounts: prev.accounts.filter((a) => !idSet.has(a.id)),
      };
      persistDemoIfNeeded(merged);
      return merged;
    });

    if (!next.isDemo) {
      const supabase = createClient();
      await supabase.from("accounts").update({ is_archived: true }).in("id", toArchive);
    }

    pushToast({
      message: `${toArchive.length} conta(s) duplicada(s)/zerada(s) arquivada(s)!`,
      variant: "success",
    });
    return toArchive.length;
  }, [applyState, persistDemoIfNeeded, pushToast]);

  const claimWeeklyChallenge = useCallback(
    async (challengeKey: string, coinReward: number, xpReward: number) => {
      if (typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem("financee_weekly_claimed_v1");
          const list = raw ? (JSON.parse(raw) as string[]) : [];
          if (list.includes(challengeKey)) return;
          window.localStorage.setItem(
            "financee_weekly_claimed_v1",
            JSON.stringify([...list, challengeKey])
          );
        } catch {
          // ignore
        }
      }
      await awardXpAndCoins(
        `weekly_challenge:${challengeKey}`,
        xpReward,
        coinReward,
        "Desafio semanal concluído!",
        "chest"
      );
    },
    [awardXpAndCoins]
  );

  const updateCard = useCallback(
    async (
      cardId: string,
      patch: Partial<
        Pick<
          CreditCard,
          "name" | "color" | "sprite" | "closing_day" | "due_day" | "credit_limit_cents"
        >
      >
    ) => {
      markCardCustomized(cardId);
      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          cards: prev.cards.map((c) => (c.id === cardId ? { ...c, ...patch } : c)),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });
      if (!next.isDemo) {
        const supabase = createClient();
        const { error } = await supabase.from("cards").update(patch).eq("id", cardId);
        if (error) {
          console.error("Erro ao atualizar cartão:", error.message);
        }
      }
      pushToast({ message: "Cartão personalizado com sucesso!", variant: "success" });
    },
    [applyState, persistDemoIfNeeded, pushToast]
  );

  const updateAccountVisual = useCallback(
    async (
      accountId: string,
      patch: Partial<Pick<Account, "name" | "color" | "sprite" | "institution_name">>
    ) => {
      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          accounts: prev.accounts.map((a) => (a.id === accountId ? { ...a, ...patch } : a)),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });
      if (!next.isDemo) {
        const supabase = createClient();
        const { error } = await supabase.from("accounts").update(patch).eq("id", accountId);
        if (error) console.error("Erro ao atualizar conta:", error.message);
      }
      pushToast({ message: "Conta personalizada!", variant: "success" });
    },
    [applyState, persistDemoIfNeeded, pushToast]
  );

  const updateBankColor = useCallback(
    async (connectionId: string, color: string, institutionName?: string) => {
      const current = stateRef.current;
      const conn = current.bankConnections.find((c) => c.id === connectionId);
      if (!conn) return;
      const nextName = institutionName?.trim() || conn.institution_name;

      const affectedAccIds = current.accounts
        .filter(
          (a) =>
            a.bank_connection_id === connectionId ||
            a.institution_name.toLowerCase() === conn.institution_name.toLowerCase()
        )
        .map((a) => a.id);

      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          bankConnections: prev.bankConnections.map((c) =>
            c.id === connectionId ? { ...c, institution_name: nextName } : c
          ),
          accounts: prev.accounts.map((a) =>
            affectedAccIds.includes(a.id)
              ? { ...a, color, institution_name: nextName }
              : a
          ),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        if (nextName !== conn.institution_name) {
          await supabase
            .from("bank_connections")
            .update({ institution_name: nextName })
            .eq("id", connectionId);
        }
        if (affectedAccIds.length > 0) {
          await supabase
            .from("accounts")
            .update({ color, institution_name: nextName })
            .in("id", affectedAccIds);
        }
      }

      pushToast({ message: `Cor de ${nextName} atualizada em todo o app!`, variant: "success" });
    },
    [applyState, persistDemoIfNeeded, pushToast]
  );

  const updateCardPurchaseLabel = useCallback(
    async (purchaseId: string, userLabel: string, categoryId: string | null) => {
      const trimmed = userLabel.trim();
      if (!trimmed) return;

      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          cardPurchases: prev.cardPurchases.map((p) =>
            p.id === purchaseId ? { ...p, user_label: trimmed, category_id: categoryId } : p
          ),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        const { error } = await supabase
          .from("card_purchases")
          .update({ user_label: trimmed, category_id: categoryId })
          .eq("id", purchaseId);
        if (error) {
          console.error("Erro ao atualizar legenda da compra:", error.message);
        }
      }

      await awardXpAndCoins("label_card_purchase", XP_REWARDS.LABEL_TX, 2, "Compra legendada!");
    },
    [applyState, awardXpAndCoins, persistDemoIfNeeded]
  );

  // Cards & Installments
  const addCard = useCallback(
    async (input: AddCardInput) => {
      const card: CreditCard = {
        id: makeId("card"),
        user_id: state.userId,
        account_id: null,
        ...input,
        is_open_finance: false,
        is_archived: false,
      };
      setState((prev) => {
        const next = { ...prev, cards: [...prev.cards, card] };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("cards").insert(card);
      }
      await awardXpAndCoins("add_card", 10, 5, `Cartão ${card.name} adicionado!`);
    },
    [awardXpAndCoins, persistDemoIfNeeded, state.isDemo, state.userId]
  );

  const deleteCard = useCallback(
    async (cardId: string) => {
      setState((prev) => {
        const next = {
          ...prev,
          cards: prev.cards.filter((c) => c.id !== cardId),
          cardPurchases: prev.cardPurchases.filter((p) => p.card_id !== cardId),
          cardInstallments: prev.cardInstallments.filter((i) => i.card_id !== cardId),
        };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("cards").delete().eq("id", cardId);
      }
      pushToast({ message: "Cartão removido.", variant: "info" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo]
  );

  const addCardPurchase = useCallback(
    async (input: AddCardPurchaseInput) => {
      const current = stateRef.current;
      const card = current.cards.find((c) => c.id === input.card_id);
      if (!card) return;

      const plan = generateInstallmentPlan({
        totalCents: input.total_cents,
        installmentCents: input.installment_cents,
        installmentCount: input.installment_count,
        purchaseDateISO: input.purchased_on,
        closingDay: card.closing_day,
        userLabel: input.user_label,
      });

      const purchaseId = makeId("pur");
      const purchase: CardPurchase = {
        id: purchaseId,
        user_id: current.userId,
        card_id: card.id,
        category_id: input.category_id,
        user_label: input.user_label.trim(),
        bank_description: input.bank_description?.trim() || null,
        total_amount_cents: plan.totalCents,
        installment_count: input.installment_count,
        purchased_on: input.purchased_on,
        notes: input.notes ?? null,
      };

      const installments: CardInstallment[] = plan.installments.map((inst) => ({
        id: makeId("inst"),
        user_id: current.userId,
        card_id: card.id,
        purchase_id: purchaseId,
        installment_number: inst.number,
        total_installments: inst.total,
        billing_month: inst.billingMonth,
        amount_cents: inst.amountCents,
        status: "planned",
        reconciled_transaction_id: null,
      }));

      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          cardPurchases: [purchase, ...prev.cardPurchases],
          cardInstallments: [...prev.cardInstallments, ...installments],
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        const { error: purchaseError } = await supabase
          .from("card_purchases")
          .insert(purchase);
        const { error: installmentsError } = await supabase
          .from("card_installments")
          .insert(installments);
        if (purchaseError || installmentsError) {
          console.error(
            "Erro ao salvar parcelamento na nuvem:",
            purchaseError?.message ?? installmentsError?.message
          );
          pushToast({
            message: "Parcelamento salvo neste dispositivo, mas houve erro ao salvar na nuvem.",
            variant: "warning",
          });
        }
      }

      await awardXpAndCoins(
        "add_card_purchase",
        8,
        4,
        `${purchase.user_label} lançado em ${purchase.installment_count}x!`
      );
    },
    [applyState, awardXpAndCoins, persistDemoIfNeeded, pushToast]
  );

  const deleteCardPurchase = useCallback(
    async (purchaseId: string) => {
      setState((prev) => {
        const next = {
          ...prev,
          cardPurchases: prev.cardPurchases.filter((p) => p.id !== purchaseId),
          cardInstallments: prev.cardInstallments.filter((i) => i.purchase_id !== purchaseId),
        };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("card_purchases").delete().eq("id", purchaseId);
      }
      pushToast({ message: "Compra parcelada removida.", variant: "info" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo]
  );

  const reconcileInstallment = useCallback(
    async (installmentId: string, transactionId: string) => {
      const inst = state.cardInstallments.find((i) => i.id === installmentId);
      const purchase = inst
        ? state.cardPurchases.find((p) => p.id === inst.purchase_id)
        : undefined;

      setState((prev) => {
        const nextInsts = prev.cardInstallments.map((i) =>
          i.id === installmentId
            ? { ...i, status: "reconciled" as const, reconciled_transaction_id: transactionId }
            : i
        );
        const nextTxs = prev.transactions.map((t) =>
          t.id === transactionId && purchase
            ? {
                ...t,
                user_label: `${purchase.user_label} (${inst?.installment_number}/${inst?.total_installments})`,
                category_id: purchase.category_id ?? t.category_id,
                is_labeled: true,
              }
            : t
        );
        const next = { ...prev, cardInstallments: nextInsts, transactions: nextTxs };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase
          .from("card_installments")
          .update({ status: "reconciled", reconciled_transaction_id: transactionId })
          .eq("id", installmentId);
        if (purchase && inst) {
          await supabase
            .from("transactions")
            .update({
              user_label: `${purchase.user_label} (${inst.installment_number}/${inst.total_installments})`,
              category_id: purchase.category_id,
              is_labeled: true,
            })
            .eq("id", transactionId);
        }
      }

      await awardXpAndCoins(
        "reconcile_installment",
        10,
        5,
        "Parcela conciliada com a fatura do banco!"
      );
    },
    [
      awardXpAndCoins,
      persistDemoIfNeeded,
      state.cardInstallments,
      state.cardPurchases,
      state.isDemo,
    ]
  );

  const markInstallmentPaid = useCallback(
    async (installmentId: string) => {
      setState((prev) => {
        const nextInsts = prev.cardInstallments.map((i) =>
          i.id === installmentId ? { ...i, status: "paid" as const } : i
        );
        const next = { ...prev, cardInstallments: nextInsts };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("card_installments").update({ status: "paid" }).eq("id", installmentId);
      }
      await awardXpAndCoins("pay_installment", 5, 3, "Parcela marcada como paga!");
    },
    [awardXpAndCoins, persistDemoIfNeeded, state.isDemo]
  );

  // Monthly Plan actions
  const addIncome = useCallback(
    async (input: Omit<Income, "id" | "user_id">) => {
      const item: Income = { id: makeId("inc"), user_id: state.userId, ...input };
      setState((prev) => {
        const next = { ...prev, incomes: [...prev.incomes, item] };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("incomes").insert(item);
      }
      pushToast({ message: "Renda adicionada ao plano!", variant: "success" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo, state.userId]
  );

  const deleteIncome = useCallback(
    async (id: string) => {
      setState((prev) => {
        const next = { ...prev, incomes: prev.incomes.filter((i) => i.id !== id) };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("incomes").delete().eq("id", id);
      }
    },
    [persistDemoIfNeeded, state.isDemo]
  );

  const addRecurringBill = useCallback(
    async (input: Omit<RecurringBill, "id" | "user_id">) => {
      const item: RecurringBill = { id: makeId("bill"), user_id: state.userId, ...input };
      setState((prev) => {
        const next = { ...prev, recurringBills: [...prev.recurringBills, item] };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("recurring_bills").insert(item);
      }
      pushToast({ message: "Conta fixa adicionada!", variant: "success" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo, state.userId]
  );

  const deleteRecurringBill = useCallback(
    async (id: string) => {
      setState((prev) => {
        const next = {
          ...prev,
          recurringBills: prev.recurringBills.filter((b) => b.id !== id),
        };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("recurring_bills").delete().eq("id", id);
      }
    },
    [persistDemoIfNeeded, state.isDemo]
  );

  const toggleBillPayment = useCallback(
    async (billId: string, month: string, amountCents: number) => {
      const existing = state.billPayments.find((bp) => bp.bill_id === billId && bp.month === month);
      const nextStatus: "paid" | "pending" = existing?.status === "paid" ? "pending" : "paid";
      const bp: BillPayment = existing
        ? { ...existing, status: nextStatus, paid_at: nextStatus === "paid" ? new Date().toISOString() : null }
        : {
            id: makeId("bp"),
            user_id: state.userId,
            bill_id: billId,
            month,
            amount_cents: amountCents,
            paid_at: new Date().toISOString(),
            transaction_id: null,
            status: "paid",
          };

      setState((prev) => {
        const others = prev.billPayments.filter((x) => !(x.bill_id === billId && x.month === month));
        const next = { ...prev, billPayments: [...others, bp] };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("bill_payments").upsert(bp, { onConflict: "bill_id,month" });
      }

      if (nextStatus === "paid") {
        await awardXpAndCoins("pay_bill", XP_REWARDS.PAY_BILL_ON_TIME, 3, "Conta fixa paga em dia!");
      }
    },
    [awardXpAndCoins, persistDemoIfNeeded, state.billPayments, state.isDemo, state.userId]
  );

  const upsertBudgetEnvelope = useCallback(
    async (categoryId: string, month: string, limitCents: number) => {
      const existing = state.budgets.find((b) => b.category_id === categoryId && b.month === month);
      const envelope: BudgetEnvelope = existing
        ? { ...existing, limit_cents: limitCents }
        : { id: makeId("bud"), user_id: state.userId, category_id: categoryId, month, limit_cents: limitCents };

      setState((prev) => {
        const others = prev.budgets.filter((b) => !(b.category_id === categoryId && b.month === month));
        const next = { ...prev, budgets: [...others, envelope] };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("budgets").upsert(envelope, { onConflict: "user_id,category_id,month" });
      }
      pushToast({ message: "Envelope atualizado!", variant: "success" });
    },
    [persistDemoIfNeeded, pushToast, state.budgets, state.isDemo, state.userId]
  );

  const addInvestmentPlan = useCallback(
    async (input: Omit<InvestmentPlan, "id" | "user_id">) => {
      const item: InvestmentPlan = { id: makeId("inv"), user_id: state.userId, ...input };
      setState((prev) => {
        const next = { ...prev, investmentPlans: [...prev.investmentPlans, item] };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("investment_plans").insert(item);
      }
      pushToast({ message: "Plano de investimento salvo!", variant: "success" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo, state.userId]
  );

  const deleteInvestmentPlan = useCallback(
    async (id: string) => {
      setState((prev) => {
        const next = {
          ...prev,
          investmentPlans: prev.investmentPlans.filter((p) => p.id !== id),
        };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("investment_plans").delete().eq("id", id);
      }
    },
    [persistDemoIfNeeded, state.isDemo]
  );

  const completePaydayRitual = useCallback(async () => {
    await awardXpAndCoins(
      "payday_ritual",
      XP_REWARDS.PAYDAY_RITUAL,
      20,
      "Ritual do Pagamento concluído!",
      "chest"
    );
  }, [awardXpAndCoins]);

  const closeCurrentMonth = useCallback(
    async (params: {
      month: string;
      totalIncomeCents: number;
      totalSpentCents: number;
      totalSavedCents: number;
      withinBudget: boolean;
      goalsMet: boolean;
    }) => {
      const transition = evaluateStreakTransition(
        state.streak.current_months,
        state.streak.shields_available,
        params.goalsMet,
        !params.goalsMet && state.streak.shields_available > 0
      );

      const closing = {
        id: makeId("close"),
        user_id: state.userId,
        month: params.month,
        total_income_cents: params.totalIncomeCents,
        total_spent_cents: params.totalSpentCents,
        total_saved_cents: params.totalSavedCents,
        within_budget: params.withinBudget,
        goals_met: params.goalsMet,
        closed_at: new Date().toISOString(),
      };

      const nextStreak = {
        ...state.streak,
        current_months: transition.newMonths,
        best_months: Math.max(state.streak.best_months, transition.newMonths),
        shields_available: transition.newShields,
        last_completed_month: params.month,
      };

      setState((prev) => {
        const next = {
          ...prev,
          streak: nextStreak,
          monthClosings: [closing, ...prev.monthClosings.filter((c) => c.month !== params.month)],
        };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("month_closings").upsert(closing, { onConflict: "user_id,month" });
        await supabase.from("streaks").upsert(nextStreak);
      }

      const xp =
        (params.withinBudget ? XP_REWARDS.MONTH_WITHIN_BUDGET : 20) +
        (params.goalsMet ? XP_REWARDS.MET_ALL_GOALS_MONTH : 0);

      playSfx("flame");
      await awardXpAndCoins(
        "close_month",
        xp,
        params.goalsMet ? 60 : 15,
        params.goalsMet
          ? `Mês fechado! Foguinho em ${transition.newMonths} meses!`
          : transition.shieldConsumed
            ? "Mês fechado! Escudo protegeu seu foguinho!"
            : "Mês fechado e registrado!",
        "chest"
      );
    },
    [awardXpAndCoins, persistDemoIfNeeded, playSfx, state.isDemo, state.streak, state.userId]
  );

  // Goals
  const addGoal = useCallback(
    async (input: AddGoalInput) => {
      const goal: Goal = {
        id: makeId("goal"),
        user_id: state.userId,
        linked_account_id: input.linked_account_id ?? null,
        name: input.name.trim(),
        kind: input.kind,
        sprite: input.sprite,
        color: input.color,
        target_cents: input.target_cents,
        current_cents: input.current_cents,
        deadline: input.deadline,
        monthly_yield_rate: input.monthly_yield_rate,
        priority: input.priority,
        claimed_milestones: [],
        is_completed: input.current_cents >= input.target_cents,
        created_at: new Date().toISOString(),
      };
      setState((prev) => {
        const next = { ...prev, goals: [goal, ...prev.goals] };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("goals").insert(goal);
      }
      await awardXpAndCoins(
        "add_goal",
        15,
        10,
        goal.kind === "debt_boss" ? `Chefão "${goal.name}" invocado!` : `Missão "${goal.name}" criada!`
      );
    },
    [awardXpAndCoins, persistDemoIfNeeded, state.isDemo, state.userId]
  );

  const deleteGoal = useCallback(
    async (goalId: string) => {
      setState((prev) => {
        const next = { ...prev, goals: prev.goals.filter((g) => g.id !== goalId) };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("goals").delete().eq("id", goalId);
      }
      pushToast({ message: "Missão removida.", variant: "info" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo]
  );

  const contributeToGoal = useCallback(
    async (goalId: string, amountCents: number, note?: string) => {
      const targetGoal = state.goals.find((g) => g.id === goalId);
      if (!targetGoal || amountCents <= 0) return;

      const nextCurrent = targetGoal.current_cents + amountCents;
      const nowCompleted = nextCurrent >= targetGoal.target_cents;
      const contribution = {
        id: makeId("gc"),
        user_id: state.userId,
        goal_id: goalId,
        transaction_id: null,
        amount_cents: amountCents,
        contributed_on: getCurrentDateISO(),
        note: note ?? null,
      };

      setState((prev) => {
        const nextGoals = prev.goals.map((g) =>
          g.id === goalId ? { ...g, current_cents: nextCurrent, is_completed: nowCompleted } : g
        );
        const next: FinanceState = {
          ...prev,
          goals: nextGoals,
          goalContributions: [contribution, ...prev.goalContributions],
        };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("goal_contributions").insert(contribution);
        await supabase
          .from("goals")
          .update({ current_cents: nextCurrent, is_completed: nowCompleted })
          .eq("id", goalId);
      }

      if (nowCompleted && !targetGoal.is_completed) {
        const isBoss = targetGoal.kind === "debt_boss";
        await awardXpAndCoins(
          isBoss ? "defeat_boss" : "complete_goal",
          isBoss ? XP_REWARDS.DEFEAT_DEBT_BOSS : 120,
          isBoss ? 100 : 80,
          isBoss
            ? `CHEFÃO DERROTADO! "${targetGoal.name}" quitada!`
            : `MISSÃO COMPLETA! "${targetGoal.name}" concluída!`,
          "chest"
        );
      } else {
        playSfx(targetGoal.kind === "debt_boss" ? "damage" : "coin");
        await awardXpAndCoins(
          "goal_contribution",
          15,
          8,
          targetGoal.kind === "debt_boss"
            ? `Ataque crítico em "${targetGoal.name}"!`
            : `Aporte registrado em "${targetGoal.name}"!`
        );
      }
    },
    [awardXpAndCoins, persistDemoIfNeeded, playSfx, state.goals, state.isDemo, state.userId]
  );

  const claimGoalMilestone = useCallback(
    async (goalId: string, milestone: number) => {
      const targetGoal = state.goals.find((g) => g.id === goalId);
      if (!targetGoal || targetGoal.claimed_milestones.includes(milestone)) return;

      const updatedMilestones = [...targetGoal.claimed_milestones, milestone];
      const lootPool = [
        { key: "theme:game-boy", type: "theme" as const, label: "Tema Game Boy Clássico" },
        { key: "theme:vaporwave", type: "theme" as const, label: "Tema Vaporwave 95" },
        { key: "mascot:dragon", type: "mascot" as const, label: "Mascote Dragão" },
        { key: "mascot:kangaroo", type: "mascot" as const, label: "Mascote Canguru" },
        { key: "mascot:slime", type: "mascot" as const, label: "Mascote Slime" },
      ];
      const ownedKeys = new Set(state.inventory.map((i) => i.item_key));
      const newLoot = lootPool.find((l) => !ownedKeys.has(l.key));

      setState((prev) => {
        const nextGoals = prev.goals.map((g) =>
          g.id === goalId ? { ...g, claimed_milestones: updatedMilestones } : g
        );
        const nextInventory = newLoot
          ? [
              ...prev.inventory,
              {
                id: makeId("inv"),
                user_id: prev.userId,
                item_key: newLoot.key,
                item_type: newLoot.type,
                unlocked_via: `goal_milestone_${milestone}`,
              },
            ]
          : prev.inventory;
        const next = { ...prev, goals: nextGoals, inventory: nextInventory };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase
          .from("goals")
          .update({ claimed_milestones: updatedMilestones })
          .eq("id", goalId);
        if (newLoot) {
          await supabase.from("user_inventory").upsert({
            user_id: state.userId,
            item_key: newLoot.key,
            item_type: newLoot.type,
            unlocked_via: `goal_milestone_${milestone}`,
          });
        }
      }

      await awardXpAndCoins(
        "claim_milestone",
        XP_REWARDS.GOAL_MILESTONE,
        35,
        newLoot
          ? `Baú ${milestone}% aberto! Desbloqueou: ${newLoot.label}!`
          : `Baú ${milestone}% aberto! +35 moedas!`,
        "chest"
      );
    },
    [awardXpAndCoins, persistDemoIfNeeded, state.goals, state.inventory, state.isDemo, state.userId]
  );

  // Accounts & Bank Connections
  const addAccount = useCallback(
    async (input: Omit<Account, "id" | "user_id" | "is_archived">) => {
      const acc: Account = {
        id: makeId("acc"),
        user_id: state.userId,
        ...input,
        is_archived: false,
      };
      setState((prev) => {
        const next = { ...prev, accounts: [...prev.accounts, acc] };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("accounts").insert(acc);
      }
      pushToast({ message: `Conta "${acc.name}" adicionada!`, variant: "success" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo, state.userId]
  );

  const deleteAccount = useCallback(
    async (accountId: string) => {
      setState((prev) => {
        const next = { ...prev, accounts: prev.accounts.filter((a) => a.id !== accountId) };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("accounts").update({ is_archived: true }).eq("id", accountId);
      }
      pushToast({ message: "Conta arquivada.", variant: "info" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo]
  );

  const addBankConnection = useCallback(
    async (input: {
      provider: "pluggy" | "meupluggy" | "sandbox" | "manual";
      institution_name: string;
      external_item_id?: string | null;
    }): Promise<BankConnection> => {
      const conn: BankConnection = {
        id: makeId("conn"),
        user_id: state.userId,
        provider: input.provider,
        external_item_id: input.external_item_id ?? `sandbox-${Date.now()}`,
        institution_name: input.institution_name,
        institution_logo: null,
        status: "connected",
        consent_expires_at: new Date(Date.now() + 180 * 86400000).toISOString(),
        last_synced_at: new Date().toISOString(),
        error_message: null,
      };

      const linkedAccount: Account = {
        id: makeId("acc"),
        user_id: state.userId,
        bank_connection_id: conn.id,
        external_account_id: `ext-${conn.id}`,
        name: `Conta ${conn.institution_name}`,
        institution_name: conn.institution_name,
        type: "checking",
        balance_cents: input.provider === "sandbox" ? 185000 : 0,
        color: "#6366F1",
        sprite: "bank",
        is_archived: false,
      };

      const next = applyState((prev) => {
        const merged: FinanceState = {
          ...prev,
          bankConnections: [conn, ...prev.bankConnections],
          accounts: [...prev.accounts, linkedAccount],
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        await supabase.from("bank_connections").insert(conn);
        await supabase.from("accounts").insert(linkedAccount);
      }

      await awardXpAndCoins("connect_bank", 25, 15, `${conn.institution_name} conectado!`);
      return conn;
    },
    [applyState, awardXpAndCoins, persistDemoIfNeeded]
  );

  const syncBankConnection = useCallback(
    async (
      connectionId: string,
      options?: { silent?: boolean; forceRefresh?: boolean }
    ): Promise<number> => {
      const conn = stateRef.current.bankConnections.find((c) => c.id === connectionId);
      if (!conn) return 0;

      let response: Response;
      try {
        response = await fetch("/api/open-finance/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: conn.provider,
            externalItemId: conn.external_item_id,
            institutionName: conn.institution_name,
            forceRefresh: options?.forceRefresh ?? !options?.silent,
            monthsBack: 6,
          }),
        });
      } catch {
        if (!options?.silent) {
          pushToast({ message: "Falha de conexão ao sincronizar o banco.", variant: "warning" });
        }
        return 0;
      }

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as { error?: string };
        if (!options?.silent) {
          pushToast({
            message: errBody.error ?? "Erro ao sincronizar com a Pluggy.",
            variant: "warning",
          });
        } else if (!stateRef.current.isDemo) {
          // Keep the connection flagged but don't interrupt the user on silent auto-sync.
          applyState((prev) => ({
            ...prev,
            bankConnections: prev.bankConnections.map((c) =>
              c.id === connectionId
                ? { ...c, status: "error" as const, error_message: errBody.error ?? "Erro ao sincronizar." }
                : c
            ),
          }));
        }
        return 0;
      }

      const data = (await response.json()) as {
        accounts?: Array<{
          externalId: string;
          name: string;
          type: "checking" | "savings" | "investment" | "credit_card";
          balanceCents: number;
        }>;
        cards?: Array<{
          externalAccountId: string;
          name: string;
          bankName: string;
          lastFour: string;
          creditLimitCents: number;
          closingDay: number;
          dueDay: number;
          balanceCents?: number;
        }>;
        transactions?: Array<{
          externalId: string;
          externalAccountId?: string;
          description: string;
          amountCents: number;
          type: "income" | "expense";
          occurredOn: string;
          isCreditCard?: boolean;
          installmentNumber?: number | null;
          totalInstallments?: number | null;
          pluggyCategory?: string | null;
        }>;
        diagnostics?: SyncDiagnostics;
      };

      if (data.diagnostics) {
        setLastSyncDiagnostics((prev) => ({
          ...prev,
          [connectionId]: data.diagnostics!,
        }));
      }

      const nowIso = new Date().toISOString();
      const current = stateRef.current;

      // Working copy of accounts so every account returned by the connection is
      // registered/updated individually (not just the first one).
      const workingAccounts = [...current.accounts];
      const accountsToPersist = new Map<string, Account>();
      const accountIdByExternalId = new Map<string, string>();
      const connAccounts = workingAccounts.filter(
        (a) => a.bank_connection_id === connectionId && !a.is_archived
      );
      const isPlaceholderAccount = (a: Account): boolean =>
        !a.external_account_id ||
        a.external_account_id.startsWith("ext-") ||
        a.name.startsWith("Conta ");

      for (let index = 0; index < (data.accounts?.length ?? 0); index++) {
        const real = data.accounts![index];
        let match =
          workingAccounts.find(
            (a) => a.bank_connection_id === connectionId && a.external_account_id === real.externalId
          ) ??
          workingAccounts.find(
            (a) =>
              a.bank_connection_id === connectionId &&
              !accountIdByExternalId.has(a.external_account_id ?? "") &&
              isPlaceholderAccount(a)
          ) ??
          (index === 0 ? connAccounts[0] : undefined);

        const mappedType: Account["type"] =
          real.type === "savings"
            ? "savings"
            : real.type === "investment"
              ? "investment"
              : "checking";

        if (match) {
          const updated: Account = {
            ...match,
            name: real.name || match.name,
            institution_name: conn.institution_name || match.institution_name,
            type: mappedType,
            balance_cents: real.balanceCents,
            external_account_id: real.externalId,
            is_archived: false,
          };
          const idx = workingAccounts.findIndex((a) => a.id === match!.id);
          if (idx >= 0) workingAccounts[idx] = updated;
          accountsToPersist.set(updated.id, updated);
          accountIdByExternalId.set(real.externalId, updated.id);
        } else {
          const created: Account = {
            id: makeId("acc"),
            user_id: current.userId,
            bank_connection_id: connectionId,
            external_account_id: real.externalId,
            name: real.name || `Conta ${conn.institution_name}`,
            institution_name: conn.institution_name,
            type: mappedType,
            balance_cents: real.balanceCents,
            color: defaultBankBrandColor(conn.institution_name),
            sprite: "bank",
            is_archived: false,
          };
          workingAccounts.push(created);
          accountsToPersist.set(created.id, created);
          accountIdByExternalId.set(real.externalId, created.id);
        }
      }

      let fallbackAccountId: string | null =
        accountIdByExternalId.values().next().value ?? connAccounts[0]?.id ?? null;

      const hasLinkedData =
        (data.transactions?.length ?? 0) > 0 || (data.cards?.length ?? 0) > 0;
      if (!fallbackAccountId && hasLinkedData) {
        const baseAccount: Account = {
          id: makeId("acc"),
          user_id: current.userId,
          bank_connection_id: connectionId,
          external_account_id: null,
          name: `Conta ${conn.institution_name}`,
          institution_name: conn.institution_name,
          type: "checking",
          balance_cents: 0,
          color: "#6366F1",
          sprite: "bank",
          is_archived: false,
        };
        workingAccounts.push(baseAccount);
        accountsToPersist.set(baseAccount.id, baseAccount);
        fallbackAccountId = baseAccount.id;
      }

      // Auto-register AND update Open Finance credit cards discovered via Pluggy.
      // Multiple cards of the same bank (e.g. Inter Black + cartão digital) are
      // kept separate by using name/lastFour, and existing cards have their
      // limit / closing / due days refreshed on every sync.
      const normCardName = (value: string) =>
        value.toLowerCase().replace(/\s+/g, " ").trim();
      const workingCards = [...current.cards];
      const cardsToPersist = new Map<string, CreditCard>();
      const newCards: CreditCard[] = [];
      const cardIdByExternalAccountId = new Map<string, string>();

      for (const c of data.cards ?? []) {
        const bankLower = c.bankName.toLowerCase();
        const nameNorm = normCardName(c.name);
        const linkedAccountId =
          accountIdByExternalId.get(c.externalAccountId) ?? fallbackAccountId ?? null;

        let match = workingCards.find(
          (card) =>
            card.is_open_finance &&
            card.bank_name.toLowerCase() === bankLower &&
            ((c.lastFour !== "0000" && card.last_four === c.lastFour) ||
              (c.lastFour === "0000" && normCardName(card.name) === nameNorm))
        );

        if (!match) {
          const duplicate = workingCards.find(
            (card) =>
              card.bank_name.toLowerCase() === bankLower &&
              card.last_four === c.lastFour &&
              normCardName(card.name) === nameNorm
          );
          if (duplicate) {
            cardIdByExternalAccountId.set(c.externalAccountId, duplicate.id);
            continue;
          }
          const created: CreditCard = {
            id: makeId("card"),
            user_id: current.userId,
            account_id: linkedAccountId,
            name: c.name || `Cartão ${c.bankName}`,
            bank_name: c.bankName,
            last_four: c.lastFour || "0000",
            credit_limit_cents: c.creditLimitCents,
            closing_day: c.closingDay,
            due_day: c.dueDay,
            color: defaultBankBrandColor(c.bankName),
            sprite: "card",
            is_open_finance: true,
            is_archived: false,
          };
          workingCards.push(created);
          newCards.push(created);
          cardIdByExternalAccountId.set(c.externalAccountId, created.id);
          match = created;
        }

        if (match && !newCards.includes(match)) {
          const isCustomized = getCustomizedCardIds().has(match.id);
          const updated: CreditCard = {
            ...match,
            account_id: linkedAccountId ?? match.account_id,
            name: isCustomized ? match.name : c.name || match.name,
            bank_name: c.bankName || match.bank_name,
            last_four: c.lastFour !== "0000" ? c.lastFour : match.last_four,
            credit_limit_cents: isCustomized
              ? match.credit_limit_cents
              : c.creditLimitCents > 0
                ? c.creditLimitCents
                : match.credit_limit_cents,
            closing_day: isCustomized ? match.closing_day : c.closingDay || match.closing_day,
            due_day: isCustomized ? match.due_day : c.dueDay || match.due_day,
            is_archived: false,
          };
          const idx = workingCards.findIndex((card) => card.id === match!.id);
          if (idx >= 0) workingCards[idx] = updated;
          cardsToPersist.set(updated.id, updated);
          cardIdByExternalAccountId.set(c.externalAccountId, updated.id);
        }
      }

      // Map INDIVIDUAL Open Finance credit card purchases into card_purchases &
      // card_installments so every real purchase appears on /cartoes (not just a
      // lump-sum invoice!). Only fall back to "Fatura atual (Open Finance)" if a
      // card has balance > 0 and ZERO itemized purchases were returned by the bank.
      const INVOICE_DESC = "__open_finance_invoice__";
      const OF_TX_NOTE_PREFIX = "of_tx:";
      const currentMonthKey = getCurrentMonthKey();
      let workingPurchases = [...current.cardPurchases];
      let workingInstallments = [...current.cardInstallments];
      const purchasesToPersist = new Map<string, CardPurchase>();
      const installmentsToPersist = new Map<string, CardInstallment>();
      const purchaseIdsToDelete = new Set<string>();
      const installmentIdsToDelete = new Set<string>();

      const rulesForCardMatcher = current.labelRules.map((r) => ({
        matchPattern: r.match_pattern,
        matchType: r.match_type,
        targetLabel: r.target_label,
        categoryId: r.category_id,
        isActive: r.is_active,
      }));

      // Track which cards received itemized transactions
      const itemizedCountByCardId = new Map<string, number>();
      const existingPurchaseByNote = new Map<string, CardPurchase>();
      for (const p of workingPurchases) {
        if (p.notes?.startsWith(OF_TX_NOTE_PREFIX)) {
          existingPurchaseByNote.set(p.notes, p);
          itemizedCountByCardId.set(p.card_id, (itemizedCountByCardId.get(p.card_id) ?? 0) + 1);
        }
      }

      let newCardPurchasesCount = 0;
      const cardById = new Map(workingCards.map((c) => [c.id, c]));

      for (const item of data.transactions ?? []) {
        if (!item.isCreditCard || item.type !== "expense") continue;
        if (!item.externalAccountId) continue;
        const cardId = cardIdByExternalAccountId.get(item.externalAccountId);
        if (!cardId) continue;
        const cardObj = cardById.get(cardId);
        if (!cardObj) continue;

        itemizedCountByCardId.set(cardId, (itemizedCountByCardId.get(cardId) ?? 0) + 1);

        const noteKey = `${OF_TX_NOTE_PREFIX}${item.externalId}`;
        if (existingPurchaseByNote.has(noteKey)) continue;

        const amountCents = Math.max(1, Math.abs(Math.round(item.amountCents)));
        const ruleMatch = applyLabelRules(item.description, rulesForCardMatcher);
        const autoMatch = ruleMatch
          ? null
          : autoCategorizeTransaction(item.description, "expense", current.categories);
        const cleanLabel =
          ruleMatch?.userLabel ??
          (autoMatch?.confidence === "high" && autoMatch.suggestedLabel
            ? autoMatch.suggestedLabel
            : item.description);
        const resolvedCatId = ruleMatch?.categoryId ?? autoMatch?.categoryId ?? null;

        const instNum =
          item.installmentNumber && item.installmentNumber >= 1 ? item.installmentNumber : 1;
        const totalInst =
          item.totalInstallments && item.totalInstallments >= instNum
            ? item.totalInstallments
            : 1;
        const billingMonth = determineFirstBillingMonth(item.occurredOn, cardObj.closing_day);

        const purchase: CardPurchase = {
          id: makeId("pur"),
          user_id: current.userId,
          card_id: cardId,
          category_id: resolvedCatId,
          user_label: cleanLabel,
          bank_description: item.description,
          total_amount_cents: amountCents * totalInst,
          installment_count: totalInst,
          purchased_on: item.occurredOn,
          notes: noteKey,
        };
        workingPurchases.push(purchase);
        purchasesToPersist.set(purchase.id, purchase);
        existingPurchaseByNote.set(noteKey, purchase);
        newCardPurchasesCount += 1;

        // Create current installment + project remaining future installments forward
        for (let n = instNum; n <= totalInst; n++) {
          const offset = n - instNum;
          const targetMonth = offset === 0 ? billingMonth : addMonths(billingMonth, offset);
          const inst: CardInstallment = {
            id: makeId("inst"),
            user_id: current.userId,
            card_id: cardId,
            purchase_id: purchase.id,
            installment_number: n,
            total_installments: totalInst,
            billing_month: targetMonth,
            amount_cents: amountCents,
            status: targetMonth < currentMonthKey ? "paid" : "planned",
            reconciled_transaction_id: null,
          };
          workingInstallments.push(inst);
          installmentsToPersist.set(inst.id, inst);
        }
      }

      // Remove stale lump-sum invoice placeholder whenever itemized purchases exist;
      // otherwise keep it ONLY as a fallback if the bank didn't expose itemized txs.
      for (const c of data.cards ?? []) {
        const cardId = cardIdByExternalAccountId.get(c.externalAccountId);
        if (!cardId) continue;
        const hasItemized = (itemizedCountByCardId.get(cardId) ?? 0) > 0;
        const balanceCents = Math.max(0, Math.round(c.balanceCents ?? 0));
        const existingPlaceholder = workingPurchases.find(
          (p) => p.card_id === cardId && p.bank_description === INVOICE_DESC
        );

        if (hasItemized || balanceCents <= 0) {
          if (existingPlaceholder) {
            purchaseIdsToDelete.add(existingPlaceholder.id);
            purchasesToPersist.delete(existingPlaceholder.id);
            workingPurchases = workingPurchases.filter((p) => p.id !== existingPlaceholder.id);
            for (const inst of workingInstallments.filter(
              (i) => i.purchase_id === existingPlaceholder.id
            )) {
              installmentIdsToDelete.add(inst.id);
              installmentsToPersist.delete(inst.id);
            }
            workingInstallments = workingInstallments.filter(
              (i) => i.purchase_id !== existingPlaceholder.id
            );
          }
        } else if (balanceCents > 0) {
          if (existingPlaceholder) {
            const updatedPurchase: CardPurchase = {
              ...existingPlaceholder,
              total_amount_cents: balanceCents,
              installment_count: 1,
              purchased_on: `${currentMonthKey}-01`,
            };
            workingPurchases = workingPurchases.map((p) =>
              p.id === updatedPurchase.id ? updatedPurchase : p
            );
            purchasesToPersist.set(updatedPurchase.id, updatedPurchase);
            const existingInst = workingInstallments.find(
              (i) => i.purchase_id === existingPlaceholder.id
            );
            if (existingInst) {
              const updatedInst: CardInstallment = {
                ...existingInst,
                installment_number: 1,
                total_installments: 1,
                billing_month: currentMonthKey,
                amount_cents: balanceCents,
                status: existingInst.status === "paid" ? "paid" : "planned",
              };
              workingInstallments = workingInstallments.map((i) =>
                i.id === updatedInst.id ? updatedInst : i
              );
              installmentsToPersist.set(updatedInst.id, updatedInst);
            }
          } else {
            const purchase: CardPurchase = {
              id: makeId("pur"),
              user_id: current.userId,
              card_id: cardId,
              category_id: null,
              user_label: "Fatura atual (Open Finance)",
              bank_description: INVOICE_DESC,
              total_amount_cents: balanceCents,
              installment_count: 1,
              purchased_on: `${currentMonthKey}-01`,
              notes: null,
            };
            const inst: CardInstallment = {
              id: makeId("inst"),
              user_id: current.userId,
              card_id: cardId,
              purchase_id: purchase.id,
              installment_number: 1,
              total_installments: 1,
              billing_month: currentMonthKey,
              amount_cents: balanceCents,
              status: "planned",
              reconciled_transaction_id: null,
            };
            workingPurchases.push(purchase);
            workingInstallments.push(inst);
            purchasesToPersist.set(purchase.id, purchase);
            installmentsToPersist.set(inst.id, inst);
          }
        }
      }

      // Import all transactions (6 months) into Extrato, auto-categorized!
      const existingExtIds = new Set(
        current.transactions
          .map((t) => t.external_transaction_id)
          .filter((id): id is string => Boolean(id))
      );
      const fallbackTxAccountId =
        fallbackAccountId ?? workingAccounts.find((a) => !a.is_archived)?.id ?? null;
      const newTxs: Transaction[] = [];
      for (const item of data.transactions ?? []) {
        if (existingExtIds.has(item.externalId)) continue;
        existingExtIds.add(item.externalId);
        const matched = applyLabelRules(item.description, rulesForCardMatcher);
        const auto = matched
          ? null
          : autoCategorizeTransaction(item.description, item.type, current.categories);
        const resolvedLabel =
          matched?.userLabel ??
          (auto?.confidence === "high" ? auto.suggestedLabel : null);
        const resolvedCategoryId = matched?.categoryId ?? auto?.categoryId ?? null;
        const txAccountId =
          (item.externalAccountId && accountIdByExternalId.get(item.externalAccountId)) ||
          fallbackTxAccountId;
        newTxs.push({
          id: makeId("tx"),
          user_id: current.userId,
          account_id: txAccountId,
          category_id: resolvedCategoryId,
          external_transaction_id: item.externalId,
          source: "open_finance",
          bank_description: item.description,
          user_label: resolvedLabel,
          amount_cents: Math.abs(Math.round(item.amountCents)),
          type: item.type,
          occurred_on: item.occurredOn,
          notes: item.isCreditCard ? "Compra no cartão de crédito" : null,
          tags: item.isCreditCard ? ["cartao"] : [],
          receipt_path: null,
          parent_transaction_id: null,
          transfer_pair_id: null,
          is_labeled: Boolean(matched?.userLabel),
        });
      }

      const next = applyState((prev) => {
        const accountsById = new Map(prev.accounts.map((a) => [a.id, a]));
        accountsToPersist.forEach((acc, id) => accountsById.set(id, acc));

        const cardsById = new Map(prev.cards.map((c) => [c.id, c]));
        cardsToPersist.forEach((card, id) => cardsById.set(id, card));
        for (const card of newCards) {
          if (!cardsById.has(card.id)) cardsById.set(card.id, card);
        }

        const purchasesById = new Map(prev.cardPurchases.map((p) => [p.id, p]));
        purchaseIdsToDelete.forEach((id) => purchasesById.delete(id));
        purchasesToPersist.forEach((p, id) => purchasesById.set(id, p));

        const installmentsById = new Map(prev.cardInstallments.map((i) => [i.id, i]));
        installmentIdsToDelete.forEach((id) => installmentsById.delete(id));
        installmentsToPersist.forEach((inst, id) => installmentsById.set(id, inst));

        const merged: FinanceState = {
          ...prev,
          accounts: Array.from(accountsById.values()),
          cards: Array.from(cardsById.values()),
          cardPurchases: Array.from(purchasesById.values()),
          cardInstallments: Array.from(installmentsById.values()),
          transactions: newTxs.length > 0 ? [...newTxs, ...prev.transactions] : prev.transactions,
          bankConnections: prev.bankConnections.map((c) =>
            c.id === connectionId
              ? { ...c, last_synced_at: nowIso, status: "connected" as const, error_message: null }
              : c
          ),
        };
        persistDemoIfNeeded(merged);
        return merged;
      });

      if (!next.isDemo) {
        const supabase = createClient();
        const changedAccounts = Array.from(accountsToPersist.values());
        if (changedAccounts.length > 0) {
          const { error } = await supabase.from("accounts").upsert(changedAccounts);
          if (error) console.error("Erro ao salvar contas sincronizadas:", error.message);
        }

        const changedCards = Array.from(cardsToPersist.values());
        for (const card of newCards) {
          if (!cardsToPersist.has(card.id)) changedCards.push(card);
        }
        if (changedCards.length > 0) {
          const { error } = await supabase.from("cards").upsert(changedCards);
          if (error) console.error("Erro ao salvar cartões sincronizados:", error.message);
        }

        const changedPurchases = Array.from(purchasesToPersist.values());
        if (changedPurchases.length > 0) {
          const { error } = await supabase.from("card_purchases").upsert(changedPurchases);
          if (error) console.error("Erro ao salvar faturas sincronizadas:", error.message);
        }

        const changedInstallments = Array.from(installmentsToPersist.values());
        if (changedInstallments.length > 0) {
          const { error } = await supabase.from("card_installments").upsert(changedInstallments);
          if (error) console.error("Erro ao salvar parcelas sincronizadas:", error.message);
        }

        if (purchaseIdsToDelete.size > 0) {
          await supabase
            .from("card_installments")
            .delete()
            .in("purchase_id", Array.from(purchaseIdsToDelete));
          await supabase
            .from("card_purchases")
            .delete()
            .in("id", Array.from(purchaseIdsToDelete));
        } else if (installmentIdsToDelete.size > 0) {
          await supabase
            .from("card_installments")
            .delete()
            .in("id", Array.from(installmentIdsToDelete));
        }

        if (newTxs.length > 0) {
          const CHUNK_SIZE = 100;
          for (let i = 0; i < newTxs.length; i += CHUNK_SIZE) {
            const chunk = newTxs.slice(i, i + CHUNK_SIZE);
            const { error } = await supabase.from("transactions").insert(chunk);
            if (error) {
              for (const row of chunk) {
                const { error: rowErr } = await supabase.from("transactions").insert(row);
                if (rowErr && !rowErr.message.toLowerCase().includes("duplicate")) {
                  console.error("Erro ao salvar transação sincronizada:", rowErr.message);
                }
              }
            }
          }
        }
        const { error: connError } = await supabase
          .from("bank_connections")
          .update({ last_synced_at: nowIso, status: "connected", error_message: null })
          .eq("id", connectionId);
        if (connError) console.error("Erro ao atualizar conexão sincronizada:", connError.message);
      }

      if (newCards.length > 0 && !options?.silent) {
        pushToast({
          message: `${newCards.length} cartão(ões) importado(s) via Open Finance!`,
          variant: "chest",
        });
      }
      if (newTxs.length > 0 || newCardPurchasesCount > 0) {
        const cardNote =
          newCardPurchasesCount > 0 ? ` (${newCardPurchasesCount} compras no cartão)` : "";
        await awardXpAndCoins(
          "import_transactions",
          15,
          10,
          options?.silent
            ? undefined
            : `${conn.institution_name}: ${newTxs.length} movimentações${cardNote} sincronizadas!`
        );
      } else if (!options?.silent) {
        const fetched = data.diagnostics?.transactionsFetched ?? 0;
        const refreshMsg = data.diagnostics?.txErrors?.length
          ? `${conn.institution_name}: erro ao puxar extrato (${data.diagnostics.txErrors[0]}).`
          : fetched === 0
            ? `${conn.institution_name}: a Pluggy retornou 0 movimentações (status: ${data.diagnostics?.itemStatus ?? "?"}). Veja o Diagnóstico na aba Bancos.`
            : data.diagnostics?.refreshTriggered
              ? `${conn.institution_name}: atualização solicitada ao banco! Toque novamente em 30s se acabou de gastar.`
              : `${conn.institution_name} já está atualizado!`;
        pushToast({
          message: refreshMsg,
          variant: data.diagnostics?.txErrors?.length || fetched === 0 ? "warning" : "info",
        });
      }
      return newTxs.length;
    },
    [applyState, awardXpAndCoins, persistDemoIfNeeded, pushToast]
  );

  const syncAllBankConnections = useCallback(
    async (options?: { silent?: boolean }): Promise<number> => {
      const connections = [...stateRef.current.bankConnections];
      if (connections.length === 0) return 0;
      let total = 0;
      for (const conn of connections) {
        total += await syncBankConnection(conn.id, {
          silent: true,
          forceRefresh: !options?.silent,
        });
      }
      if (!options?.silent) {
        const hasZeroTotal = total === 0 && stateRef.current.transactions.length === 0;
        pushToast({
          message:
            total > 0
              ? `${connections.length} banco(s) sincronizado(s) — ${total} nova(s) transação(ões)!`
              : hasZeroTotal
                ? "A Pluggy retornou 0 transações. Abra Bancos → Diagnóstico para ver o motivo exato."
                : "Todos os bancos conectados já estão atualizados!",
          variant: total > 0 ? "chest" : hasZeroTotal ? "warning" : "info",
        });
      }
      return total;
    },
    [pushToast, syncBankConnection]
  );

  // Automatically sync all real (Pluggy/MeuPluggy) connections once after load,
  // so every connected bank shows up together without manual per-bank sync.
  const autoSyncDoneRef = useRef(false);
  useEffect(() => {
    if (loading || autoSyncDoneRef.current) return;
    autoSyncDoneRef.current = true;
    const realConns = stateRef.current.bankConnections.filter(
      (c) =>
        (c.provider === "pluggy" || c.provider === "meupluggy") &&
        Boolean(c.external_item_id)
    );
    if (realConns.length > 0) {
      void syncAllBankConnections({ silent: true });
    }
  }, [loading, syncAllBankConnections]);

  const disconnectBank = useCallback(
    async (connectionId: string) => {
      setState((prev) => {
        const next = {
          ...prev,
          bankConnections: prev.bankConnections.filter((c) => c.id !== connectionId),
        };
        persistDemoIfNeeded(next);
        return next;
      });
      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("bank_connections").delete().eq("id", connectionId);
      }
      pushToast({ message: "Conexão bancária removida.", variant: "info" });
    },
    [persistDemoIfNeeded, pushToast, state.isDemo]
  );

  // Gamification shop
  const buyStreakShield = useCallback(async (): Promise<boolean> => {
    const COST = 100;
    if (state.profile.coins < COST) {
      playSfx("error");
      pushToast({ message: `Precisa de ${COST} moedas para comprar um Escudo!`, variant: "warning" });
      return false;
    }

    const nextCoins = state.profile.coins - COST;
    const nextShields = state.streak.shields_available + 1;

    setState((prev) => {
      const next: FinanceState = {
        ...prev,
        profile: { ...prev.profile, coins: nextCoins },
        streak: { ...prev.streak, shields_available: nextShields },
      };
      persistDemoIfNeeded(next);
      return next;
    });

    if (!state.isDemo) {
      const supabase = createClient();
      await supabase.from("profiles").update({ coins: nextCoins }).eq("id", state.userId);
      await supabase.from("streaks").update({ shields_available: nextShields }).eq("user_id", state.userId);
    }

    playSfx("chest");
    pushToast({ message: "Escudo de Foguinho equipado!", variant: "chest" });
    return true;
  }, [persistDemoIfNeeded, playSfx, pushToast, state.isDemo, state.profile.coins, state.streak.shields_available, state.userId]);

  const buyCosmeticItem = useCallback(
    async (
      itemKey: string,
      itemType: "theme" | "mascot" | "pattern",
      costCoins: number
    ): Promise<boolean> => {
      if (state.inventory.some((i) => i.item_key === itemKey)) return true;
      if (state.profile.coins < costCoins) {
        playSfx("error");
        pushToast({ message: `Faltam moedas! Custa ${costCoins} moedas.`, variant: "warning" });
        return false;
      }

      const nextCoins = state.profile.coins - costCoins;
      const newItem = {
        id: makeId("inv"),
        user_id: state.userId,
        item_key: itemKey,
        item_type: itemType,
        unlocked_via: "shop",
      };

      setState((prev) => {
        const next: FinanceState = {
          ...prev,
          profile: { ...prev.profile, coins: nextCoins },
          inventory: [...prev.inventory, newItem],
        };
        persistDemoIfNeeded(next);
        return next;
      });

      if (!state.isDemo) {
        const supabase = createClient();
        await supabase.from("profiles").update({ coins: nextCoins }).eq("id", state.userId);
        await supabase.from("user_inventory").upsert(newItem);
      }

      playSfx("chest");
      pushToast({ message: "Item cosmético desbloqueado!", variant: "chest" });
      return true;
    },
    [persistDemoIfNeeded, playSfx, pushToast, state.inventory, state.isDemo, state.profile.coins, state.userId]
  );

  const loadSampleData = useCallback(async () => {
    const sample = buildDemoFinanceState(state.userId, state.email);
    if (state.isDemo) {
      setState(sample);
      persistDemoIfNeeded(sample);
      pushToast({ message: "Dados de exemplo restaurados!", variant: "chest" });
      return;
    }

    // For real Supabase users: seed accounts, cards, purchases, installments, bills, goals
    const supabase = createClient();
    const catByName = new Map(state.categories.map((c) => [c.name, c.id]));
    const firstAccId = makeId("acc");
    const secondAccId = makeId("acc");
    const cardId = makeId("card");
    const purchaseId = makeId("pur");
    const currentMonth = getCurrentMonthKey();

    await supabase.from("accounts").insert([
      { id: firstAccId, user_id: state.userId, name: "Conta Principal", institution_name: "Nubank", type: "checking", balance_cents: 428000, color: "#8B5CF6", sprite: "bank" },
      { id: secondAccId, user_id: state.userId, name: "Caixinha Loja", institution_name: "Banco Inter", type: "investment", balance_cents: 795000, color: "#F97316", sprite: "chest" },
    ]);

    await supabase.from("cards").insert({
      id: cardId,
      user_id: state.userId,
      name: "Nubank Principal",
      bank_name: "Nubank",
      last_four: "4829",
      credit_limit_cents: 500000,
      closing_day: 25,
      due_day: 3,
      color: "#7C3AED",
      sprite: "card",
    });

    const plan = generateInstallmentPlan({
      installmentCents: 15000,
      installmentCount: 3,
      purchaseDateISO: getCurrentDateISO(),
      closingDay: 25,
      userLabel: "Fone Bluetooth novo",
    });

    await supabase.from("card_purchases").insert({
      id: purchaseId,
      user_id: state.userId,
      card_id: cardId,
      category_id: catByName.get("Eletrônicos") ?? null,
      user_label: "Fone Bluetooth novo",
      total_amount_cents: plan.totalCents,
      installment_count: 3,
      purchased_on: getCurrentDateISO(),
    });

    await supabase.from("card_installments").insert(
      plan.installments.map((inst) => ({
        user_id: state.userId,
        card_id: cardId,
        purchase_id: purchaseId,
        installment_number: inst.number,
        total_installments: inst.total,
        billing_month: inst.billingMonth,
        amount_cents: inst.amountCents,
        status: "planned",
      }))
    );

    await supabase.from("incomes").insert({
      user_id: state.userId,
      name: "Salário Mensal",
      amount_cents: 650000,
      expected_day: 5,
      is_recurring: true,
    });

    await supabase.from("recurring_bills").insert([
      { user_id: state.userId, category_id: catByName.get("Moradia") ?? null, name: "Aluguel", amount_cents: 165000, due_day: 7, match_keyword: "ALUGUEL" },
      { user_id: state.userId, category_id: catByName.get("Assinaturas") ?? null, name: "Internet Fibra", amount_cents: 11990, due_day: 20, match_keyword: "FIBRA" },
    ]);

    await supabase.from("goals").insert([
      {
        user_id: state.userId,
        linked_account_id: secondAccId,
        name: "Abrir a Loja",
        kind: "savings",
        sprite: "shop",
        color: "#F59E0B",
        target_cents: 3000000,
        current_cents: 1230000,
        deadline: `${Number(currentMonth.slice(0, 4)) + 2}-${currentMonth.slice(5, 7)}-28`,
        monthly_yield_rate: 0.008,
        priority: "high",
      },
    ]);

    await supabase.from("transactions").insert([
      {
        user_id: state.userId,
        account_id: firstAccId,
        bank_description: "PIX ENVIADO MARIA C S",
        user_label: null,
        amount_cents: 8500,
        type: "expense",
        occurred_on: getCurrentDateISO(),
        is_labeled: false,
      },
    ]);

    await refreshFromServer();
    pushToast({ message: "Dados de exemplo carregados na sua conta!", variant: "chest" });
  }, [persistDemoIfNeeded, pushToast, refreshFromServer, state.categories, state.email, state.isDemo, state.userId]);

  const signOut = useCallback(async () => {
    if (typeof document !== "undefined") {
      document.cookie = "financee_demo=; path=/; max-age=0";
    }
    const supabase = createClient();
    await supabase.auth.signOut();
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
  }, []);

  const value = useMemo<FinanceContextValue>(
    () => ({
      state,
      loading,
      bankFilter,
      setBankFilter,
      lastSyncDiagnostics,
      toasts,
      dismissToast,
      pushToast,
      refreshFromServer,
      togglePrivacyMode,
      updateProfile,
      updateLayout,
      saveThemeToCloud,
      addTransaction,
      labelTransaction,
      splitTransaction,
      deleteTransaction,
      createLabelRule,
      deleteLabelRule,
      importBankTransactions,
      autoCategorizeExistingTransactions,
      markInternalTransfer,
      batchApplyRuleToExisting,
      addSharedDebt,
      toggleSharedDebtPaid,
      deleteSharedDebt,
      addCard,
      updateCard,
      deleteCard,
      addCardPurchase,
      updateCardPurchaseLabel,
      deleteCardPurchase,
      reconcileInstallment,
      markInstallmentPaid,
      payCardInvoiceForMonth,
      addIncome,
      deleteIncome,
      addRecurringBill,
      deleteRecurringBill,
      toggleBillPayment,
      upsertBudgetEnvelope,
      addInvestmentPlan,
      deleteInvestmentPlan,
      completePaydayRitual,
      closeCurrentMonth,
      addGoal,
      deleteGoal,
      contributeToGoal,
      claimGoalMilestone,
      addAccount,
      updateAccountVisual,
      updateBankColor,
      deleteAccount,
      cleanupZeroPlaceholderAccounts,
      addBankConnection,
      syncBankConnection,
      syncAllBankConnections,
      disconnectBank,
      buyStreakShield,
      buyCosmeticItem,
      claimWeeklyChallenge,
      loadSampleData,
      signOut,
    }),
    [
      state,
      loading,
      bankFilter,
      setBankFilter,
      lastSyncDiagnostics,
      toasts,
      dismissToast,
      pushToast,
      refreshFromServer,
      togglePrivacyMode,
      updateProfile,
      updateLayout,
      saveThemeToCloud,
      addTransaction,
      labelTransaction,
      splitTransaction,
      deleteTransaction,
      createLabelRule,
      deleteLabelRule,
      importBankTransactions,
      autoCategorizeExistingTransactions,
      markInternalTransfer,
      batchApplyRuleToExisting,
      addSharedDebt,
      toggleSharedDebtPaid,
      deleteSharedDebt,
      addCard,
      updateCard,
      deleteCard,
      addCardPurchase,
      updateCardPurchaseLabel,
      deleteCardPurchase,
      reconcileInstallment,
      markInstallmentPaid,
      payCardInvoiceForMonth,
      addIncome,
      deleteIncome,
      addRecurringBill,
      deleteRecurringBill,
      toggleBillPayment,
      upsertBudgetEnvelope,
      addInvestmentPlan,
      deleteInvestmentPlan,
      completePaydayRitual,
      closeCurrentMonth,
      addGoal,
      deleteGoal,
      contributeToGoal,
      claimGoalMilestone,
      addAccount,
      updateAccountVisual,
      updateBankColor,
      deleteAccount,
      cleanupZeroPlaceholderAccounts,
      addBankConnection,
      syncBankConnection,
      syncAllBankConnections,
      disconnectBank,
      buyStreakShield,
      buyCosmeticItem,
      claimWeeklyChallenge,
      loadSampleData,
      signOut,
    ]
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) {
    throw new Error("useFinance deve ser usado dentro de FinanceProvider");
  }
  return ctx;
}
