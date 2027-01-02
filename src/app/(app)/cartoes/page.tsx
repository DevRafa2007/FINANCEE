"use client";

import React, { useMemo, useState } from "react";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelBadge, type PixelBadgeVariant } from "@/components/pixel/PixelBadge";
import { PixelBar } from "@/components/pixel/PixelBar";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { PixelInput, PixelSelect } from "@/components/pixel/PixelInput";
import { PixelModal } from "@/components/pixel/PixelModal";
import { PixelBarChart, type PixelChartPoint } from "@/components/pixel/PixelCharts";
import { BankFilterBar } from "@/components/shell/BankFilterBar";
import { filterFinanceStateByBank } from "@/lib/domain/bank-filter";
import {
  buildFutureInvoicesTimeline,
  determineFirstBillingMonth,
  generateInstallmentPlan,
  getBestPurchaseDay,
  matchOpenFinanceInstallment,
  simulatePurchaseImpact,
} from "@/lib/domain/installments";
import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  getCurrentDateISO,
  getCurrentMonthKey,
  getDaysInMonth,
  parseBRLToCents,
  parseDateParts,
  parseMonthKey,
} from "@/lib/domain/money";
import { calculateGoalPlan } from "@/lib/domain/goals";
import { getContrastRatio } from "@/lib/domain/theme";
import type {
  CardInstallment,
  CardPurchase,
  Category,
  CreditCard,
  Goal,
  Transaction,
} from "@/types/finance";

const SHORT_MONTH_NAMES = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
] as const;

const CARD_COLOR_SWATCHES: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#7C3AED", label: "Roxo" },
  { hex: "#F97316", label: "Laranja" },
  { hex: "#EC4899", label: "Rosa" },
  { hex: "#0EA5E9", label: "Azul" },
  { hex: "#15803D", label: "Verde" },
  { hex: "#1E293B", label: "Grafite" },
  { hex: "#DC2626", label: "Rubi" },
  { hex: "#CA8A04", label: "Ouro" },
];

const CARD_SPRITE_OPTIONS: ReadonlyArray<{ value: PixelIconName; label: string }> = [
  { value: "card", label: "Cartão" },
  { value: "gem", label: "Gema" },
  { value: "crown", label: "Coroa" },
  { value: "flame", label: "Chama" },
  { value: "bolt", label: "Raio" },
  { value: "shield", label: "Escudo" },
  { value: "coin", label: "Moeda" },
  { value: "star", label: "Estrela" },
];

const INSTALLMENT_PRESETS = [1, 2, 3, 6, 10, 12] as const;
const HIGH_LIMIT_ALERT_THRESHOLD = 80;
const TIMELINE_MONTHS_AHEAD = 12;

interface EnrichedPurchase {
  purchase: CardPurchase;
  card: CreditCard | undefined;
  category: Category | undefined;
  installments: CardInstallment[];
  paidCount: number;
  reconciledCount: number;
  remainingCount: number;
  remainingCents: number;
  monthlyCents: number;
  isFullyPaid: boolean;
}

interface ReconciliationCandidate {
  tx: Transaction;
  installment: CardInstallment;
  purchase: CardPurchase;
  card: CreditCard | undefined;
  confidence: number;
  extractedInstallment?: { current: number; total: number };
}

interface SimulatorPrefill {
  cardId: string;
  amountInput: string;
  valueMode: "installment" | "total";
  installmentCount: string;
  purchaseDate: string;
}

function getCardInkColor(hex: string): "#FFFFFF" | "#111827" {
  try {
    const white = getContrastRatio("#FFFFFF", hex);
    const dark = getContrastRatio("#111827", hex);
    return white >= dark ? "#FFFFFF" : "#111827";
  } catch {
    return "#FFFFFF";
  }
}

function getShortMonthLabel(monthKey: string): string {
  try {
    const { month } = parseMonthKey(monthKey);
    return SHORT_MONTH_NAMES[month - 1] ?? monthKey;
  } catch {
    return monthKey;
  }
}

function formatDateBR(isoDate: string): string {
  try {
    const { year, month, day } = parseDateParts(isoDate);
    return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
  } catch {
    return isoDate;
  }
}

function buildClosingExplanation(
  purchaseDateISO: string,
  closingDay: number,
  firstBillingMonth: string
): string {
  try {
    const { year, month, day } = parseDateParts(purchaseDateISO);
    const effectiveClosing = Math.min(closingDay, getDaysInMonth(year, month));
    const firstMonthText = formatMonthLabel(firstBillingMonth, false);
    if (day >= effectiveClosing) {
      return `Compra no dia ${day} (no fechamento ou após dia ${closingDay}): a 1ª parcela entra só na fatura de ${firstMonthText}.`;
    }
    return `Compra no dia ${day} (antes do fechamento dia ${closingDay}): a 1ª parcela já entra na fatura de ${firstMonthText}.`;
  } catch {
    return `1ª parcela cai na fatura de ${formatMonthLabel(firstBillingMonth, false)}.`;
  }
}

function getInstallmentStatusMeta(status: CardInstallment["status"]): {
  label: string;
  variant: PixelBadgeVariant;
  icon: PixelIconName;
} {
  if (status === "paid") {
    return { label: "Paga", variant: "income", icon: "check" };
  }
  if (status === "reconciled") {
    return { label: "Conciliada", variant: "accent", icon: "sparkle" };
  }
  return { label: "Planejada", variant: "warning", icon: "calendar" };
}

function getLimitBarColor(percent: number): string {
  if (percent > HIGH_LIMIT_ALERT_THRESHOLD) {
    return "var(--fin-hp-color, #DC2626)";
  }
  if (percent >= 60) {
    return "#D97706";
  }
  return "var(--fin-income-color, #15803D)";
}

function pickPrimarySavingsGoal(goals: ReadonlyArray<Goal>): Goal | null {
  const activeSavings = goals.filter(
    (g) => g.kind === "savings" && !g.is_completed && g.current_cents < g.target_cents
  );
  if (activeSavings.length === 0) return null;
  const priorityRank: Record<Goal["priority"], number> = {
    high: 0,
    medium: 1,
    low: 2,
  };
  return [...activeSavings].sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority])[0] ?? null;
}

/** Crisp 16-bit EMV chip motif rendered with geometric pixel lines */
function PixelCreditChip({ darkInk }: { darkInk: boolean }) {
  const borderCol = darkInk ? "#111827" : "rgba(17, 24, 39, 0.85)";
  return (
    <div
      aria-hidden="true"
      className="relative w-9 h-7 grid grid-cols-3 grid-rows-2 p-[2px] gap-[1px] shrink-0"
      style={{
        backgroundColor: "#FACC15",
        border: `2px solid ${borderCol}`,
        boxShadow: "inset 1px 1px 0px rgba(255,255,255,0.65)",
      }}
    >
      <span style={{ backgroundColor: "#EAB308", border: `1px solid ${borderCol}` }} />
      <span style={{ backgroundColor: "#FEF08A", border: `1px solid ${borderCol}` }} />
      <span style={{ backgroundColor: "#EAB308", border: `1px solid ${borderCol}` }} />
      <span style={{ backgroundColor: "#CA8A04", border: `1px solid ${borderCol}` }} />
      <span style={{ backgroundColor: "#FDE047", border: `1px solid ${borderCol}` }} />
      <span style={{ backgroundColor: "#CA8A04", border: `1px solid ${borderCol}` }} />
    </div>
  );
}

interface VisualCardTileProps {
  card: CreditCard;
  usedCents: number;
  selected: boolean;
  privacyMode: boolean;
  onSelect: () => void;
}

function PixelCreditCardTile({
  card,
  usedCents,
  selected,
  privacyMode,
  onSelect,
}: VisualCardTileProps) {
  const ink = getCardInkColor(card.color);
  const darkInk = ink === "#111827";
  const subInk = darkInk ? "rgba(17,24,39,0.75)" : "rgba(255,255,255,0.82)";
  const usagePct =
    card.credit_limit_cents > 0
      ? Math.round((usedCents / card.credit_limit_cents) * 100)
      : 0;
  const isDanger = usagePct > HIGH_LIMIT_ALERT_THRESHOLD;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className="snap-start shrink-0 w-[272px] sm:w-[290px] md:w-full text-left p-4 flex flex-col justify-between gap-3 relative cursor-pointer pixel-press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fin-accent,#7C3AED)]"
      style={{
        minHeight: 168,
        backgroundColor: card.color,
        color: ink,
        borderWidth: "var(--fin-border-width, 3px)",
        borderStyle: "solid",
        borderColor: selected ? "var(--fin-primary, #EC4899)" : "var(--fin-border, #111827)",
        borderRadius: "var(--fin-border-radius, 6px)",
        boxShadow: selected
          ? "0 0 0 3px var(--fin-border, #111827), var(--fin-shadow, 4px 4px 0px #111827)"
          : "var(--fin-shadow, 4px 4px 0px #111827)",
        backgroundImage:
          "radial-gradient(rgba(255,255,255,0.16) 1.5px, transparent 1.5px)",
        backgroundSize: "12px 12px",
      }}
    >
      {/* Top row: Bank + Open Finance / Manual badge */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p
            className="text-[10px] font-bold uppercase tracking-wider truncate"
            style={{ color: subInk }}
          >
            {card.bank_name}
          </p>
          <p className="font-pixel-heading text-sm sm:text-base font-bold leading-tight truncate mt-0.5">
            {card.name}
          </p>
        </div>

        <span
          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold uppercase shrink-0"
          style={{
            backgroundColor: darkInk ? "rgba(255,255,255,0.75)" : "rgba(17,24,39,0.55)",
            color: darkInk ? "#111827" : "#FFFFFF",
            border: "1.5px solid currentColor",
          }}
        >
          <PixelIcon name={card.is_open_finance ? "bank" : "edit"} size={10} />
          <span>{card.is_open_finance ? "Open Finance" : "Manual"}</span>
        </span>
      </div>

      {/* Middle row: Pixel Chip + Sprite + Masked digits */}
      <div className="flex items-center justify-between gap-2 my-0.5">
        <div className="flex items-center gap-2.5">
          <PixelCreditChip darkInk={darkInk} />
          <span className="font-mono text-sm font-bold tracking-widest">
            •••• {card.last_four || "0000"}
          </span>
        </div>
        <span
          className="w-8 h-8 flex items-center justify-center shrink-0"
          style={{
            backgroundColor: darkInk ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.28)",
            border: `2px solid ${darkInk ? "#111827" : "rgba(255,255,255,0.5)"}`,
          }}
        >
          <PixelIcon name={card.sprite || "card"} size={18} color={ink} />
        </span>
      </div>

      {/* Bottom row: Used vs Limit + Selected indicator */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-bold tabular-nums">
          <span style={{ color: subInk }}>
            Usado: {formatBRL(usedCents, { hide: privacyMode })}
          </span>
          <span className={isDanger ? "underline" : undefined}>
            {usagePct}% de {formatBRL(card.credit_limit_cents, { hide: privacyMode, compact: true })}
          </span>
        </div>
        <div
          className="h-2 w-full overflow-hidden p-[1px]"
          style={{
            backgroundColor: darkInk ? "rgba(17,24,39,0.2)" : "rgba(0,0,0,0.35)",
            border: `1.5px solid ${darkInk ? "#111827" : "rgba(255,255,255,0.65)"}`,
          }}
        >
          <div
            className="h-full"
            style={{
              width: `${Math.min(100, Math.max(0, usagePct))}%`,
              backgroundColor: isDanger ? "#EF4444" : darkInk ? "#111827" : "#FDE047",
            }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] font-bold" style={{ color: subInk }}>
          <span>
            Fecha dia {card.closing_day} · Vence dia {card.due_day}
          </span>
          {selected && (
            <span
              className="px-1.5 py-0.5 uppercase"
              style={{
                backgroundColor: "var(--fin-primary, #EC4899)",
                color: "var(--fin-primary-text, #111827)",
                border: "1.5px solid var(--fin-border, #111827)",
              }}
            >
              Selecionado
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

export default function CartoesPage() {
  const {
    state: fullState,
    bankFilter,
    addCard,
    updateCard,
    deleteCard,
    addCardPurchase,
    updateCardPurchaseLabel,
    deleteCardPurchase,
    reconcileInstallment,
    markInstallmentPaid,
    payCardInvoiceForMonth,
    syncAllBankConnections,
    pushToast,
  } = useFinance();
  const state = useMemo(
    () => filterFinanceStateByBank(fullState, bankFilter),
    [fullState, bankFilter]
  );
  const { playSfx } = useTheme();

  const privacyMode = state.profile.privacy_mode;
  const todayISO = useMemo(() => getCurrentDateISO(), []);
  const currentMonth = useMemo(() => getCurrentMonthKey(), []);
  const nextMonth = useMemo(() => addMonths(currentMonth, 1), [currentMonth]);

  // Selection & UI state
  const [selectedCardId, setSelectedCardId] = useState<string>("all");
  const [selectedInvoiceMonth, setSelectedInvoiceMonth] = useState<string>(currentMonth);
  const [purchaseTypeFilter, setPurchaseTypeFilter] = useState<"all" | "installments" | "single">("all");
  const [purchaseScopeFilter, setPurchaseScopeFilter] = useState<"invoice" | "all_months">("invoice");
  const [payingInvoice, setPayingInvoice] = useState(false);
  const [expandedPurchases, setExpandedPurchases] = useState<Record<string, boolean>>({});
  const [confirmDeletePurchaseId, setConfirmDeletePurchaseId] = useState<string | null>(null);
  const [confirmDeleteCardId, setConfirmDeleteCardId] = useState<string | null>(null);
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [payingInstallmentId, setPayingInstallmentId] = useState<string | null>(null);

  // Modals
  const [newCardModalOpen, setNewCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCard | null>(null);
  const [newPurchaseModalOpen, setNewPurchaseModalOpen] = useState(false);
  const [simulatorModalOpen, setSimulatorModalOpen] = useState(false);
  const [purchasePrefill, setPurchasePrefill] = useState<SimulatorPrefill | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<CardPurchase | null>(null);
  const [editPurchaseLabel, setEditPurchaseLabel] = useState("");
  const [editPurchaseCategoryId, setEditPurchaseCategoryId] = useState("");
  const [savingPurchaseEdit, setSavingPurchaseEdit] = useState(false);
  const [syncingCards, setSyncingCards] = useState(false);

  // Safe selected card resolution (falls back to "all" if deleted)
  const effectiveSelectedCardId = useMemo(() => {
    if (selectedCardId === "all") return "all";
    return state.cards.some((c) => c.id === selectedCardId) ? selectedCardId : "all";
  }, [selectedCardId, state.cards]);

  const selectedCard = useMemo(
    () =>
      effectiveSelectedCardId === "all"
        ? null
        : state.cards.find((c) => c.id === effectiveSelectedCardId) ?? null,
    [effectiveSelectedCardId, state.cards]
  );

  // Lookup maps
  const cardMap = useMemo(
    () => new Map(state.cards.map((c) => [c.id, c])),
    [state.cards]
  );
  const categoryMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );
  const purchaseMap = useMemo(
    () => new Map(state.cardPurchases.map((p) => [p.id, p])),
    [state.cardPurchases]
  );

  // Unpaid/planned limit usage per card
  const usedByCardMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const card of state.cards) {
      map.set(card.id, 0);
    }
    for (const inst of state.cardInstallments) {
      if (inst.status === "paid") continue;
      map.set(inst.card_id, (map.get(inst.card_id) ?? 0) + inst.amount_cents);
    }
    return map;
  }, [state.cardInstallments, state.cards]);

  const totalLimitAllCards = useMemo(
    () => state.cards.reduce((sum, c) => sum + c.credit_limit_cents, 0),
    [state.cards]
  );
  const totalUsedAllCards = useMemo(() => {
    let total = 0;
    usedByCardMap.forEach((v) => {
      total += v;
    });
    return total;
  }, [usedByCardMap]);

  // Filtered installments & purchases based on carousel selection
  const filteredInstallments = useMemo(
    () =>
      effectiveSelectedCardId === "all"
        ? state.cardInstallments
        : state.cardInstallments.filter((i) => i.card_id === effectiveSelectedCardId),
    [effectiveSelectedCardId, state.cardInstallments]
  );

  // Selected card (or consolidated) panel metrics
  const panelMetrics = useMemo(() => {
    const limitCents = selectedCard ? selectedCard.credit_limit_cents : totalLimitAllCards;
    const usedCents = selectedCard
      ? (usedByCardMap.get(selectedCard.id) ?? 0)
      : totalUsedAllCards;
    const availableCents = Math.max(0, limitCents - usedCents);
    const usagePercent = limitCents > 0 ? Math.round((usedCents / limitCents) * 100) : 0;

    let currentInvoiceCents = 0;
    let nextInvoiceCents = 0;
    for (const inst of filteredInstallments) {
      if (inst.billing_month === currentMonth) {
        currentInvoiceCents += inst.amount_cents;
      } else if (inst.billing_month === nextMonth) {
        nextInvoiceCents += inst.amount_cents;
      }
    }

    let bestPurchaseInfo: {
      bestDay: number;
      daysUntilClosing: number;
      isBestDayToday: boolean;
      cardName?: string;
    } | null = null;

    if (selectedCard) {
      const info = getBestPurchaseDay(selectedCard.closing_day, todayISO);
      bestPurchaseInfo = {
        bestDay: info.bestDay,
        daysUntilClosing: info.daysUntilClosing,
        isBestDayToday: info.isBestDayToday,
      };
    } else if (state.cards.length > 0) {
      const evaluated = state.cards.map((c) => ({
        card: c,
        info: getBestPurchaseDay(c.closing_day, todayISO),
      }));
      evaluated.sort((a, b) => a.info.daysUntilClosing - b.info.daysUntilClosing);
      const top = evaluated[0];
      if (top) {
        bestPurchaseInfo = {
          bestDay: top.info.bestDay,
          daysUntilClosing: top.info.daysUntilClosing,
          isBestDayToday: top.info.isBestDayToday,
          cardName: top.card.name,
        };
      }
    }

    return {
      limitCents,
      usedCents,
      availableCents,
      usagePercent,
      isHighUsage: usagePercent > HIGH_LIMIT_ALERT_THRESHOLD,
      currentInvoiceCents,
      nextInvoiceCents,
      bestPurchaseInfo,
    };
  }, [
    currentMonth,
    filteredInstallments,
    nextMonth,
    selectedCard,
    state.cards,
    todayISO,
    totalLimitAllCards,
    totalUsedAllCards,
    usedByCardMap,
  ]);

  // 12-month future invoices timeline
  const timeline = useMemo(() => {
    const source = filteredInstallments.map((inst) => ({
      billingMonth: inst.billing_month,
      amountCents: inst.amount_cents,
      cardId: inst.card_id,
    }));
    return buildFutureInvoicesTimeline(source, currentMonth, TIMELINE_MONTHS_AHEAD);
  }, [currentMonth, filteredInstallments]);

  const timelineTotal12MonthsCents = useMemo(
    () => timeline.reduce((sum, item) => sum + item.totalCents, 0),
    [timeline]
  );

  const chartData: PixelChartPoint[] = useMemo(() => {
    const activeColor = selectedCard?.color ?? "var(--fin-primary, #EC4899)";
    return timeline.map((month) => ({
      label: getShortMonthLabel(month.billingMonth),
      value: Math.round(month.totalCents) / 100,
      color:
        month.billingMonth === selectedInvoiceMonth
          ? "var(--fin-accent, #7C3AED)"
          : activeColor,
      meta: `${formatMonthLabel(month.billingMonth, false)}${
        month.billingMonth === currentMonth ? " (Fatura atual)" : ""
      }`,
    }));
  }, [currentMonth, selectedCard?.color, selectedInvoiceMonth, timeline]);

  const selectedMonthInstallments = useMemo(() => {
    return filteredInstallments
      .filter((inst) => inst.billing_month === selectedInvoiceMonth)
      .map((inst) => ({
        installment: inst,
        purchase: purchaseMap.get(inst.purchase_id),
        card: cardMap.get(inst.card_id),
        category: (() => {
          const p = purchaseMap.get(inst.purchase_id);
          return p?.category_id ? categoryMap.get(p.category_id) : undefined;
        })(),
      }))
      .sort((a, b) => b.installment.amount_cents - a.installment.amount_cents);
  }, [cardMap, categoryMap, filteredInstallments, purchaseMap, selectedInvoiceMonth]);

  const selectedMonthTotalCents = useMemo(
    () => selectedMonthInstallments.reduce((sum, row) => sum + row.installment.amount_cents, 0),
    [selectedMonthInstallments]
  );

  const selectedInvoiceUnpaidItems = useMemo(
    () => selectedMonthInstallments.filter((row) => row.installment.status !== "paid"),
    [selectedMonthInstallments]
  );

  const selectedInvoiceStatus: "paid" | "open" | "empty" = useMemo(() => {
    if (selectedMonthInstallments.length === 0) return "empty";
    return selectedInvoiceUnpaidItems.length === 0 ? "paid" : "open";
  }, [selectedInvoiceUnpaidItems.length, selectedMonthInstallments.length]);

  // Open Finance <-> Manual Installment Reconciliation Scanner
  const reconciliationMatches = useMemo<ReconciliationCandidate[]>(() => {
    const alreadyLinkedTxIds = new Set(
      state.cardInstallments
        .map((i) => i.reconciled_transaction_id)
        .filter((id): id is string => Boolean(id))
    );

    const candidateTxs = [...state.transactions]
      .filter((tx) => tx.type === "expense" && !alreadyLinkedTxIds.has(tx.id))
      .sort((a, b) => {
        const aScore = (a.source === "open_finance" ? 2 : 0) + (!a.is_labeled ? 1 : 0);
        const bScore = (b.source === "open_finance" ? 2 : 0) + (!b.is_labeled ? 1 : 0);
        return bScore - aScore;
      });

    const plannedPool = state.cardInstallments
      .filter((i) => i.status === "planned")
      .map((inst) => ({
        inst,
        purchase: purchaseMap.get(inst.purchase_id),
      }))
      .filter((entry): entry is { inst: CardInstallment; purchase: CardPurchase } =>
        Boolean(entry.purchase)
      );

    if (candidateTxs.length === 0 || plannedPool.length === 0) return [];

    const claimedInstallmentIds = new Set<string>();
    const results: ReconciliationCandidate[] = [];

    for (const tx of candidateTxs) {
      const availablePlanned = plannedPool
        .filter((entry) => !claimedInstallmentIds.has(entry.inst.id))
        .map((entry) => ({
          id: entry.inst.id,
          billingMonth: entry.inst.billing_month,
          amountCents: entry.inst.amount_cents,
          installmentNumber: entry.inst.installment_number,
          totalInstallments: entry.inst.total_installments,
          userLabel: entry.purchase.user_label,
          status: entry.inst.status,
        }));

      if (availablePlanned.length === 0) break;

      const match = matchOpenFinanceInstallment(
        {
          description: tx.bank_description,
          amountCents: tx.amount_cents,
          occurredOn: tx.occurred_on,
        },
        availablePlanned
      );

      if (match.matchedId) {
        const matchedEntry = plannedPool.find((e) => e.inst.id === match.matchedId);
        if (matchedEntry) {
          claimedInstallmentIds.add(matchedEntry.inst.id);
          results.push({
            tx,
            installment: matchedEntry.inst,
            purchase: matchedEntry.purchase,
            card: cardMap.get(matchedEntry.inst.card_id),
            confidence: match.confidence,
            extractedInstallment: match.extractedInstallment,
          });
        }
      }
    }

    return results.sort((a, b) => b.confidence - a.confidence);
  }, [cardMap, purchaseMap, state.cardInstallments, state.transactions]);

  // Enriched active purchases list
  const enrichedPurchases = useMemo<EnrichedPurchase[]>(() => {
    const basePurchases =
      effectiveSelectedCardId === "all"
        ? state.cardPurchases
        : state.cardPurchases.filter((p) => p.card_id === effectiveSelectedCardId);

    const installmentsByPurchase = new Map<string, CardInstallment[]>();
    for (const inst of state.cardInstallments) {
      const list = installmentsByPurchase.get(inst.purchase_id) ?? [];
      list.push(inst);
      installmentsByPurchase.set(inst.purchase_id, list);
    }

    return basePurchases
      .map((purchase) => {
        const installments = [...(installmentsByPurchase.get(purchase.id) ?? [])].sort(
          (a, b) => a.installment_number - b.installment_number
        );
        const paidCount = installments.filter((i) => i.status === "paid").length;
        const reconciledCount = installments.filter((i) => i.status === "reconciled").length;
        const remainingList = installments.filter((i) => i.status !== "paid");
        const remainingCents = remainingList.reduce((sum, i) => sum + i.amount_cents, 0);
        const monthlyCents =
          remainingList[0]?.amount_cents ??
          installments[0]?.amount_cents ??
          Math.round(purchase.total_amount_cents / Math.max(1, purchase.installment_count));

        return {
          purchase,
          card: cardMap.get(purchase.card_id),
          category: purchase.category_id ? categoryMap.get(purchase.category_id) : undefined,
          installments,
          paidCount,
          reconciledCount,
          remainingCount: remainingList.length,
          remainingCents,
          monthlyCents,
          isFullyPaid: installments.length > 0 && remainingList.length === 0,
        };
      })
      .sort((a, b) => {
        if (a.isFullyPaid !== b.isFullyPaid) return a.isFullyPaid ? 1 : -1;
        return b.purchase.purchased_on.localeCompare(a.purchase.purchased_on);
      });
  }, [
    cardMap,
    categoryMap,
    effectiveSelectedCardId,
    state.cardInstallments,
    state.cardPurchases,
  ]);

  const visiblePurchases = useMemo(() => {
    return enrichedPurchases.filter((item) => {
      if (purchaseScopeFilter === "invoice") {
        const inSelectedInvoice = item.installments.some(
          (inst) => inst.billing_month === selectedInvoiceMonth
        );
        if (!inSelectedInvoice) return false;
      }
      if (purchaseTypeFilter === "installments" && item.purchase.installment_count <= 1) {
        return false;
      }
      if (purchaseTypeFilter === "single" && item.purchase.installment_count !== 1) {
        return false;
      }
      return true;
    });
  }, [enrichedPurchases, purchaseScopeFilter, purchaseTypeFilter, selectedInvoiceMonth]);

  // Real monthly free cash & primary goal for Simulator
  const simulatorFinancialContext = useMemo(() => {
    const monthlyIncomeCents = state.incomes
      .filter((inc) => inc.is_recurring || inc.month === currentMonth)
      .reduce((sum, inc) => sum + inc.amount_cents, 0);
    const monthlyFixedBillsCents = state.recurringBills
      .filter((b) => b.is_active)
      .reduce((sum, b) => sum + b.amount_cents, 0);
    const currentMonthInstallmentsCents = state.cardInstallments
      .filter((inst) => inst.billing_month === currentMonth)
      .reduce((sum, inst) => sum + inst.amount_cents, 0);
    const monthlyFreeCashCents =
      monthlyIncomeCents - monthlyFixedBillsCents - currentMonthInstallmentsCents;

    const primaryGoal = pickPrimarySavingsGoal(state.goals);
    const primaryGoalPlan = primaryGoal
      ? calculateGoalPlan({
          targetCents: primaryGoal.target_cents,
          currentCents: primaryGoal.current_cents,
          deadlineISO: primaryGoal.deadline,
          monthlyYieldRate: primaryGoal.monthly_yield_rate,
          todayISO,
        })
      : null;

    return {
      monthlyIncomeCents,
      monthlyFixedBillsCents,
      currentMonthInstallmentsCents,
      monthlyFreeCashCents,
      primaryGoal,
      primaryGoalMonthlyCents: primaryGoalPlan
        ? primaryGoalPlan.compoundMonthlyCents || primaryGoalPlan.simpleMonthlyCents
        : 0,
      primaryGoalRemainingCents: primaryGoalPlan?.remainingCents ?? 0,
    };
  }, [currentMonth, state.cardInstallments, state.goals, state.incomes, state.recurringBills, todayISO]);

  // Handlers
  async function handleReconcile(candidate: ReconciliationCandidate) {
    setReconcilingId(candidate.installment.id);
    try {
      await reconcileInstallment(candidate.installment.id, candidate.tx.id);
    } finally {
      setReconcilingId(null);
    }
  }

  async function handleMarkPaid(installmentId: string) {
    setPayingInstallmentId(installmentId);
    try {
      await markInstallmentPaid(installmentId);
    } finally {
      setPayingInstallmentId(null);
    }
  }

  async function handlePaySelectedInvoice() {
    if (selectedInvoiceUnpaidItems.length === 0) return;
    setPayingInvoice(true);
    try {
      if (selectedCard) {
        await payCardInvoiceForMonth(selectedCard.id, selectedInvoiceMonth);
      } else {
        const cardIdsWithUnpaid = Array.from(
          new Set(selectedInvoiceUnpaidItems.map((row) => row.installment.card_id))
        );
        for (const cardId of cardIdsWithUnpaid) {
          await payCardInvoiceForMonth(cardId, selectedInvoiceMonth);
        }
      }
      playSfx("coin");
    } finally {
      setPayingInvoice(false);
    }
  }

  async function handleDeletePurchase(purchaseId: string) {
    await deleteCardPurchase(purchaseId);
    setConfirmDeletePurchaseId(null);
  }

  function openEditPurchaseModal(purchase: CardPurchase) {
    playSfx("click");
    setEditingPurchase(purchase);
    setEditPurchaseLabel(purchase.user_label);
    setEditPurchaseCategoryId(purchase.category_id ?? "");
  }

  async function handleSavePurchaseEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPurchase) return;
    const cleanLabel = editPurchaseLabel.trim();
    if (!cleanLabel) return;

    setSavingPurchaseEdit(true);
    try {
      await updateCardPurchaseLabel(
        editingPurchase.id,
        cleanLabel,
        editPurchaseCategoryId || null
      );
      setEditingPurchase(null);
    } finally {
      setSavingPurchaseEdit(false);
    }
  }

  async function handleSyncCardPurchases() {
    setSyncingCards(true);
    try {
      await syncAllBankConnections();
    } finally {
      setSyncingCards(false);
    }
  }

  async function handleDeleteCard(cardId: string) {
    await deleteCard(cardId);
    setConfirmDeleteCardId(null);
    setSelectedCardId("all");
  }

  function handleOpenNewPurchase(prefill?: SimulatorPrefill) {
    if (state.cards.length === 0) {
      pushToast({
        message: "Cadastre seu primeiro cartão antes de lançar parcelas.",
        variant: "info",
      });
      setNewCardModalOpen(true);
      return;
    }
    setPurchasePrefill(prefill ?? null);
    setNewPurchaseModalOpen(true);
  }

  function handleOpenSimulator() {
    if (state.cards.length === 0) {
      pushToast({
        message: "Adicione um cartão primeiro para simular compras.",
        variant: "info",
      });
      setNewCardModalOpen(true);
      return;
    }
    setSimulatorModalOpen(true);
  }

  function togglePurchaseExpand(purchaseId: string) {
    playSfx("click");
    setExpandedPurchases((prev) => ({
      ...prev,
      [purchaseId]: !prev[purchaseId],
    }));
  }

  return (
    <div className="space-y-4">
      <BankFilterBar />
      {/* Page Header */}
      <section className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="w-9 h-9 flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: "var(--fin-primary)",
                  color: "var(--fin-primary-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  boxShadow: "2px 2px 0px var(--fin-border)",
                }}
              >
                <PixelIcon name="card" size={18} />
              </span>
              <h1 className="font-pixel-heading text-xl sm:text-2xl font-bold leading-tight truncate">
                Cartões
              </h1>
            </div>
            <p
              className="text-xs font-medium mt-1"
              style={{ color: "var(--fin-text-muted)" }}
            >
              Parcelas futuras, limite HP e simulador antes de comprar
            </p>
          </div>
        </div>

        {/* Action Buttons Row (mobile-first 375px crisp layout) */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <PixelButton
            variant="primary"
            size="sm"
            icon="plus"
            onClick={() => handleOpenNewPurchase()}
            className="w-full sm:w-auto"
          >
            + Parcela
          </PixelButton>
          <PixelButton
            variant="secondary"
            size="sm"
            icon="card"
            onClick={() => setNewCardModalOpen(true)}
            className="w-full sm:w-auto"
          >
            + Cartão
          </PixelButton>
          <PixelButton
            variant="accent"
            size="sm"
            icon="shield"
            onClick={handleOpenSimulator}
            className="col-span-2 sm:col-span-1 w-full sm:w-auto"
          >
            Posso Comprar?
          </PixelButton>
        </div>
      </section>

      {/* Open Finance <-> Manual Reconciliation Quest Banner */}
      {reconciliationMatches.length > 0 && (
        <PixelCard variant="hero" padding="md" className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-9 h-9 flex items-center justify-center shrink-0 animate-float-pixel"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  color: "var(--fin-accent)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name="sparkle" size={18} />
              </span>
              <div className="min-w-0">
                <h2 className="font-pixel-heading text-sm sm:text-base font-bold leading-tight">
                  Conciliação detectada!
                </h2>
                <p className="text-xs font-medium" style={{ color: "var(--fin-text-muted)" }}>
                  Encontramos cobranças do Open Finance que batem com suas parcelas manuais
                </p>
              </div>
            </div>
            <PixelBadge variant="accent" icon="trophy">
              {reconciliationMatches.length}{" "}
              {reconciliationMatches.length === 1 ? "missão" : "missões"}
            </PixelBadge>
          </div>

          <div className="space-y-2.5">
            {reconciliationMatches.map((candidate) => {
              const isBusy = reconcilingId === candidate.installment.id;
              return (
                <div
                  key={`${candidate.installment.id}-${candidate.tx.id}`}
                  className="p-3 space-y-2.5"
                  style={{
                    backgroundColor: "var(--fin-surface)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <PixelBadge variant="muted" icon="bank">
                          Open Finance
                        </PixelBadge>
                        <span className="font-mono text-xs font-bold break-all">
                          {candidate.tx.bank_description}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        <PixelIcon
                          name="arrow"
                          size={14}
                          color="var(--fin-accent)"
                          className="shrink-0"
                        />
                        <span className="font-bold truncate">
                          {candidate.purchase.user_label}
                        </span>
                        <PixelBadge variant="default">
                          {candidate.installment.installment_number}/
                          {candidate.installment.total_installments}
                        </PixelBadge>
                      </div>
                      <p
                        className="text-[11px] font-semibold tabular-nums"
                        style={{ color: "var(--fin-text-muted)" }}
                      >
                        {formatBRL(candidate.installment.amount_cents, { hide: privacyMode })} ·{" "}
                        {formatMonthLabel(candidate.installment.billing_month, true)} ·{" "}
                        {candidate.card?.name ?? "Cartão"} ·{" "}
                        {Math.round(candidate.confidence * 100)}% de certeza
                      </p>
                    </div>

                    <PixelButton
                      variant="primary"
                      size="sm"
                      icon="check"
                      loading={isBusy}
                      onClick={() => void handleReconcile(candidate)}
                      className="w-full sm:w-auto shrink-0"
                    >
                      Conciliar e herdar legenda (+10 XP)
                    </PixelButton>
                  </div>
                </div>
              );
            })}
          </div>
        </PixelCard>
      )}

      {/* Pixel Credit Card Carousel (Horizontal snap on mobile, grid on desktop) */}
      <section aria-label="Meus cartões" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-pixel-heading text-sm font-bold uppercase tracking-wide">
            Carteira de Cartões ({state.cards.length})
          </h2>
          {state.cards.length > 0 && (
            <span className="text-[11px] font-semibold md:hidden" style={{ color: "var(--fin-text-muted)" }}>
              Deslize para filtrar
            </span>
          )}
        </div>

        {state.cards.length === 0 ? (
          <PixelCard variant="alt" padding="lg" className="text-center space-y-3">
            <div className="flex justify-center">
              <span
                className="w-12 h-12 flex items-center justify-center"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name="card" size={24} />
              </span>
            </div>
            <div className="space-y-1">
              <h3 className="font-pixel-heading text-base font-bold">
                Nenhum cartão cadastrado ainda
              </h3>
              <p className="text-xs max-w-xs mx-auto" style={{ color: "var(--fin-text-muted)" }}>
                Adicione seus cartões para visualizar parcelas nos próximos 12 meses e simular
                compras antes de passar no crédito.
              </p>
            </div>
            <PixelButton
              variant="primary"
              size="md"
              icon="plus"
              onClick={() => setNewCardModalOpen(true)}
            >
              Cadastrar primeiro cartão
            </PixelButton>
          </PixelCard>
        ) : (
          <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 no-scrollbar md:grid md:grid-cols-3 md:overflow-visible md:pb-0">
            {/* "Todos os Cartões" Filter Tile */}
            <button
              type="button"
              onClick={() => {
                playSfx("click");
                setSelectedCardId("all");
                setConfirmDeleteCardId(null);
              }}
              aria-pressed={effectiveSelectedCardId === "all"}
              className="snap-start shrink-0 w-[236px] sm:w-[250px] md:w-full text-left p-4 flex flex-col justify-between gap-3 cursor-pointer pixel-press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fin-accent,#7C3AED)]"
              style={{
                minHeight: 168,
                backgroundColor:
                  effectiveSelectedCardId === "all"
                    ? "var(--fin-surface-alt)"
                    : "var(--fin-surface)",
                color: "var(--fin-text)",
                borderWidth: "var(--fin-border-width, 3px)",
                borderStyle: "solid",
                borderColor:
                  effectiveSelectedCardId === "all"
                    ? "var(--fin-primary, #EC4899)"
                    : "var(--fin-border, #111827)",
                borderRadius: "var(--fin-border-radius, 6px)",
                boxShadow:
                  effectiveSelectedCardId === "all"
                    ? "0 0 0 3px var(--fin-border, #111827), var(--fin-shadow, 4px 4px 0px #111827)"
                    : "var(--fin-shadow, 4px 4px 0px #111827)",
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p
                    className="text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--fin-text-muted)" }}
                  >
                    Visão geral
                  </p>
                  <p className="font-pixel-heading text-base font-bold leading-tight mt-0.5">
                    Todos os Cartões
                  </p>
                </div>
                <span
                  className="w-9 h-9 flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: "var(--fin-secondary)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <PixelIcon name="wallet" size={18} />
                </span>
              </div>

              <div className="space-y-1">
                <p className="text-[11px] font-semibold" style={{ color: "var(--fin-text-muted)" }}>
                  Limite comprometido total
                </p>
                <p className="font-pixel-heading text-lg font-bold tabular-nums">
                  {formatBRL(totalUsedAllCards, { hide: privacyMode })}
                </p>
                <p className="text-[11px] font-semibold tabular-nums" style={{ color: "var(--fin-text-muted)" }}>
                  de {formatBRL(totalLimitAllCards, { hide: privacyMode })} em {state.cards.length}{" "}
                  {state.cards.length === 1 ? "cartão" : "cartões"}
                </p>
              </div>

              <div className="flex items-center justify-between text-[10px] font-bold">
                <span style={{ color: "var(--fin-text-muted)" }}>
                  {state.cardPurchases.length}{" "}
                  {state.cardPurchases.length === 1 ? "compra ativa" : "compras registradas"}
                </span>
                {effectiveSelectedCardId === "all" && (
                  <span
                    className="px-1.5 py-0.5 uppercase"
                    style={{
                      backgroundColor: "var(--fin-primary)",
                      color: "var(--fin-primary-text)",
                      border: "1.5px solid var(--fin-border)",
                    }}
                  >
                    Ativo
                  </span>
                )}
              </div>
            </button>

            {/* Individual Credit Cards */}
            {state.cards.map((card) => (
              <PixelCreditCardTile
                key={card.id}
                card={card}
                usedCents={usedByCardMap.get(card.id) ?? 0}
                selected={effectiveSelectedCardId === card.id}
                privacyMode={privacyMode}
                onSelect={() => {
                  playSfx("click");
                  setSelectedCardId(card.id);
                  setConfirmDeleteCardId(null);
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* Selected Card Details Panel */}
      {state.cards.length > 0 && (
        <PixelCard padding="md" className="space-y-4">
          {/* Details Header */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-8 h-8 flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: selectedCard?.color ?? "var(--fin-secondary)",
                  color: selectedCard ? getCardInkColor(selectedCard.color) : "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name={selectedCard?.sprite ?? "card"} size={16} />
              </span>
              <div className="min-w-0">
                <h2 className="font-pixel-heading text-base font-bold leading-tight truncate">
                  {selectedCard ? selectedCard.name : "Todos os Cartões"}
                </h2>
                <p className="text-[11px] font-semibold" style={{ color: "var(--fin-text-muted)" }}>
                  {selectedCard
                    ? `${selectedCard.bank_name} • Final ${selectedCard.last_four} • Fecha dia ${selectedCard.closing_day} • Vence dia ${selectedCard.due_day}`
                    : `Soma de ${state.cards.length} ${state.cards.length === 1 ? "cartão ativo" : "cartões ativos"}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {panelMetrics.isHighUsage && (
                <PixelBadge variant="expense" icon="alert" className="animate-hp-pulse">
                  Limite acima de 80%!
                </PixelBadge>
              )}
              {selectedCard && (
                <PixelButton
                  variant="secondary"
                  size="sm"
                  icon="edit"
                  onClick={() => {
                    playSfx("click");
                    setEditingCard(selectedCard);
                  }}
                >
                  Editar Cartão
                </PixelButton>
              )}
              {selectedCard &&
                (confirmDeleteCardId === selectedCard.id ? (
                  <div className="flex items-center gap-1">
                    <PixelButton
                      variant="danger"
                      size="sm"
                      icon="trash"
                      onClick={() => void handleDeleteCard(selectedCard.id)}
                    >
                      Excluir
                    </PixelButton>
                    <PixelButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmDeleteCardId(null)}
                    >
                      Cancelar
                    </PixelButton>
                  </div>
                ) : (
                  <PixelButton
                    variant="ghost"
                    size="sm"
                    icon="trash"
                    aria-label={`Remover cartão ${selectedCard.name}`}
                    onClick={() => setConfirmDeleteCardId(selectedCard.id)}
                  />
                ))}
            </div>
          </div>

          {/* HP-Style Credit Limit Bar */}
          <div className="space-y-2">
            <PixelBar
              value={panelMetrics.usedCents}
              max={Math.max(1, panelMetrics.limitCents)}
              color={getLimitBarColor(panelMetrics.usagePercent)}
              label="Barra de Limite (HP)"
              rightLabel={`${panelMetrics.usagePercent}% usado`}
              icon={panelMetrics.isHighUsage ? "alert" : "heart"}
              segments={12}
              height={22}
              pulse={panelMetrics.isHighUsage}
            />
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div
                className="p-2"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span className="block text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
                  Usado
                </span>
                <span
                  className="font-bold tabular-nums text-xs sm:text-sm"
                  style={{
                    color: panelMetrics.isHighUsage
                      ? "var(--fin-expense-color)"
                      : "var(--fin-text)",
                  }}
                >
                  {formatBRL(panelMetrics.usedCents, { hide: privacyMode })}
                </span>
              </div>
              <div
                className="p-2"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span className="block text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
                  Disponível
                </span>
                <span
                  className="font-bold tabular-nums text-xs sm:text-sm"
                  style={{ color: "var(--fin-income-color)" }}
                >
                  {formatBRL(panelMetrics.availableCents, { hide: privacyMode })}
                </span>
              </div>
              <div
                className="p-2"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span className="block text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
                  Limite Total
                </span>
                <span className="font-bold tabular-nums text-xs sm:text-sm">
                  {formatBRL(panelMetrics.limitCents, { hide: privacyMode })}
                </span>
              </div>
            </div>
          </div>

          {/* 3 Compact Stat Tiles: Fatura Atual, Próxima Fatura, Melhor Dia de Compra */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div
              className="p-3 flex items-center justify-between sm:flex-col sm:items-start gap-1"
              style={{
                backgroundColor: "var(--fin-surface)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div className="flex items-center gap-1.5">
                <PixelIcon name="receipt" size={14} color="var(--fin-primary)" />
                <span className="text-[11px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
                  Fatura Atual
                </span>
              </div>
              <div className="text-right sm:text-left">
                <p className="font-pixel-heading text-base font-bold tabular-nums">
                  {formatBRL(panelMetrics.currentInvoiceCents, { hide: privacyMode })}
                </p>
                <p className="text-[10px] font-semibold" style={{ color: "var(--fin-text-muted)" }}>
                  {formatMonthLabel(currentMonth, false)}
                </p>
              </div>
            </div>

            <div
              className="p-3 flex items-center justify-between sm:flex-col sm:items-start gap-1"
              style={{
                backgroundColor: "var(--fin-surface)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div className="flex items-center gap-1.5">
                <PixelIcon name="calendar" size={14} color="var(--fin-mp-color)" />
                <span className="text-[11px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
                  Próxima Fatura
                </span>
              </div>
              <div className="text-right sm:text-left">
                <p className="font-pixel-heading text-base font-bold tabular-nums">
                  {formatBRL(panelMetrics.nextInvoiceCents, { hide: privacyMode })}
                </p>
                <p className="text-[10px] font-semibold" style={{ color: "var(--fin-text-muted)" }}>
                  {formatMonthLabel(nextMonth, false)}
                </p>
              </div>
            </div>

            <div
              className="p-3 flex items-center justify-between sm:flex-col sm:items-start gap-1"
              style={{
                backgroundColor: panelMetrics.bestPurchaseInfo?.isBestDayToday
                  ? "var(--fin-secondary)"
                  : "var(--fin-surface)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div className="flex items-center gap-1.5">
                <PixelIcon name="star" size={14} color="#CA8A04" />
                <span className="text-[11px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
                  Melhor Dia de Compra
                </span>
              </div>
              {panelMetrics.bestPurchaseInfo ? (
                <div className="text-right sm:text-left">
                  <p className="font-pixel-heading text-base font-bold tabular-nums">
                    Dia {panelMetrics.bestPurchaseInfo.bestDay}
                  </p>
                  <p className="text-[10px] font-bold" style={{ color: "var(--fin-text-muted)" }}>
                    {panelMetrics.bestPurchaseInfo.isBestDayToday
                      ? "Hoje fecha a fatura! +40 dias p/ pagar"
                      : panelMetrics.bestPurchaseInfo.daysUntilClosing === 1
                        ? "Falta 1 dia para fechar"
                        : `Faltam ${panelMetrics.bestPurchaseInfo.daysUntilClosing} dias p/ fechar`}
                    {panelMetrics.bestPurchaseInfo.cardName
                      ? ` (${panelMetrics.bestPurchaseInfo.cardName})`
                      : ""}
                  </p>
                </div>
              ) : (
                <p className="text-xs font-bold">—</p>
              )}
            </div>
          </div>

          {/* Seletor de Fatura por Mês */}
          <div
            className="p-3 space-y-3"
            style={{
              backgroundColor: "var(--fin-surface-alt)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <PixelIcon name="receipt" size={15} color="var(--fin-accent)" />
                <span className="text-xs font-bold uppercase tracking-wide truncate">
                  Fatura por Mês
                </span>
              </div>
              {selectedInvoiceMonth !== currentMonth && (
                <button
                  type="button"
                  onClick={() => {
                    playSfx("click");
                    setSelectedInvoiceMonth(currentMonth);
                  }}
                  className="text-[11px] font-bold underline cursor-pointer shrink-0"
                  style={{ color: "var(--fin-accent)" }}
                >
                  Voltar ao mês atual
                </button>
              )}
            </div>

            {/* < Mês Anterior | Mês Atual (Aberta) | Próximo Mês > */}
            <div
              className="flex items-center justify-between gap-1.5 p-1"
              style={{
                backgroundColor: "var(--fin-surface)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelButton
                variant="ghost"
                size="sm"
                icon="chevron-left"
                aria-label="Mês anterior"
                onClick={() => {
                  playSfx("click");
                  setSelectedInvoiceMonth((prev) => addMonths(prev, -1));
                }}
              >
                <span className="hidden sm:inline">Mês Anterior</span>
              </PixelButton>

              <div className="flex flex-col items-center justify-center min-w-0 px-1 text-center">
                <span className="font-pixel-heading text-xs sm:text-sm font-bold capitalize truncate">
                  {selectedInvoiceMonth === currentMonth
                    ? `${formatMonthLabel(selectedInvoiceMonth, true)} (Atual)`
                    : formatMonthLabel(selectedInvoiceMonth, false)}
                </span>
                <div className="mt-0.5">
                  <PixelBadge
                    variant={
                      selectedInvoiceStatus === "paid"
                        ? "income"
                        : selectedInvoiceStatus === "open"
                          ? "warning"
                          : "muted"
                    }
                    icon={selectedInvoiceStatus === "paid" ? "check" : "calendar"}
                  >
                    {selectedInvoiceStatus === "paid" ? "Paga" : "Aberta"}
                  </PixelBadge>
                </div>
              </div>

              <PixelButton
                variant="ghost"
                size="sm"
                icon="chevron-right"
                aria-label="Próximo mês"
                onClick={() => {
                  playSfx("click");
                  setSelectedInvoiceMonth((prev) => addMonths(prev, 1));
                }}
              >
                <span className="hidden sm:inline">Próximo Mês</span>
              </PixelButton>
            </div>

            {/* Selected invoice total + closing/due + 1-tap Pay button */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="font-pixel-heading text-lg sm:text-xl font-bold tabular-nums">
                    {formatBRL(selectedMonthTotalCents, { hide: privacyMode })}
                  </span>
                  <span className="text-[11px] font-semibold" style={{ color: "var(--fin-text-muted)" }}>
                    ({selectedMonthInstallments.length}{" "}
                    {selectedMonthInstallments.length === 1 ? "lançamento" : "lançamentos"})
                  </span>
                </div>
                <p className="text-[11px] font-semibold" style={{ color: "var(--fin-text-muted)" }}>
                  {selectedCard
                    ? `Fechamento dia ${selectedCard.closing_day} • Vencimento dia ${selectedCard.due_day}`
                    : `Consolidado de ${state.cards.length} ${state.cards.length === 1 ? "cartão" : "cartões"}`}
                </p>
              </div>

              {selectedInvoiceUnpaidItems.length > 0 ? (
                <PixelButton
                  variant="primary"
                  size="sm"
                  icon="check"
                  loading={payingInvoice}
                  onClick={() => void handlePaySelectedInvoice()}
                  className="w-full sm:w-auto shrink-0"
                >
                  Marcar Fatura como Paga
                </PixelButton>
              ) : selectedMonthInstallments.length > 0 ? (
                <PixelBadge variant="income" icon="check" className="self-start sm:self-center">
                  Fatura quitada
                </PixelBadge>
              ) : null}
            </div>
          </div>
        </PixelCard>
      )}

      {/* 12-Month Future Invoices Timeline */}
      {state.cards.length > 0 && (
        <PixelCard padding="md" className="space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <PixelIcon name="chart" size={16} color="var(--fin-accent)" />
                <h2 className="font-pixel-heading text-base font-bold">
                  Faturas Futuras (12 meses)
                </h2>
              </div>
              <p className="text-xs" style={{ color: "var(--fin-text-muted)" }}>
                Toque em um mês para inspecionar cada parcela que cai naquela fatura
              </p>
            </div>
            <PixelBadge variant="default" icon="coin">
              12m: {formatBRL(timelineTotal12MonthsCents, { hide: privacyMode })}
            </PixelBadge>
          </div>

          {/* Bar Chart (respects privacy_mode) */}
          {privacyMode ? (
            <div
              className="h-[180px] flex flex-col items-center justify-center gap-2 text-center px-4"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px dashed var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelIcon name="eye-off" size={24} />
              <p className="text-xs font-bold">Modo privacidade ativo</p>
              <p className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                Valores ocultos no gráfico. Toque nos meses abaixo para ver os itens parcelados.
              </p>
            </div>
          ) : (
            <PixelBarChart
              data={chartData}
              height={210}
              color={selectedCard?.color ?? "var(--fin-primary, #EC4899)"}
              valueLabel="Fatura prevista"
              formatValue={(v) => formatBRL(Math.round(v * 100), { hide: privacyMode })}
              emptyMessage="Nenhuma parcela programada para os próximos 12 meses."
            />
          )}

          {/* Clickable 12-Month Pills */}
          <div
            role="tablist"
            aria-label="Selecionar mês da fatura"
            className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar"
          >
            {timeline.map((item) => {
              const isSelected = item.billingMonth === selectedInvoiceMonth;
              const isCurrent = item.billingMonth === currentMonth;
              return (
                <button
                  key={item.billingMonth}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    playSfx("click");
                    setSelectedInvoiceMonth(item.billingMonth);
                  }}
                  className="shrink-0 min-h-[48px] px-2.5 py-1.5 text-left flex flex-col justify-center cursor-pointer pixel-press"
                  style={{
                    backgroundColor: isSelected
                      ? "var(--fin-accent)"
                      : item.totalCents > 0
                        ? "var(--fin-surface-alt)"
                        : "var(--fin-surface)",
                    color: isSelected ? "#FFFFFF" : "var(--fin-text)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <span className="text-[10px] font-bold uppercase leading-none">
                    {item.label}
                    {isCurrent ? " • Atual" : ""}
                  </span>
                  <span
                    className="text-xs font-bold tabular-nums mt-1 leading-none"
                    style={{
                      opacity: item.totalCents === 0 && !isSelected ? 0.55 : 1,
                    }}
                  >
                    {formatBRL(item.totalCents, { hide: privacyMode, compact: true })}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected Month Installment Inspector */}
          <div
            className="p-3 space-y-2.5"
            style={{
              backgroundColor: "var(--fin-surface-alt)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-pixel-heading text-sm font-bold truncate">
                  Fatura de {formatMonthLabel(selectedInvoiceMonth, false)}
                </p>
                <p className="text-[11px] font-semibold" style={{ color: "var(--fin-text-muted)" }}>
                  {selectedMonthInstallments.length}{" "}
                  {selectedMonthInstallments.length === 1 ? "parcela prevista" : "parcelas previstas"}
                </p>
              </div>
              <span className="font-pixel-heading text-sm sm:text-base font-bold tabular-nums shrink-0">
                {formatBRL(selectedMonthTotalCents, { hide: privacyMode })}
              </span>
            </div>

            {selectedMonthInstallments.length === 0 ? (
              <div
                className="p-3 text-center text-xs font-semibold flex items-center justify-center gap-2"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  border: "2px dashed var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  color: "var(--fin-text-muted)",
                }}
              >
                <PixelIcon name="check" size={14} color="var(--fin-income-color)" />
                <span>Nenhuma parcela caindo em {formatMonthLabel(selectedInvoiceMonth, false)}!</span>
              </div>
            ) : (
              <div className="space-y-2">
                {selectedMonthInstallments.map(({ installment, purchase, card, category }) => {
                  const statusMeta = getInstallmentStatusMeta(installment.status);
                  const isPaying = payingInstallmentId === installment.id;
                  return (
                    <div
                      key={installment.id}
                      className="p-2.5 flex flex-wrap items-center justify-between gap-2"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span
                          className="w-8 h-8 flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: category?.color ?? "var(--fin-surface-alt)",
                            color: category?.color ? getCardInkColor(category.color) : "var(--fin-text)",
                            border: "2px solid var(--fin-border)",
                            borderRadius: "var(--fin-border-radius)",
                          }}
                        >
                          <PixelIcon name={category?.icon ?? "tag"} size={15} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold truncate">
                            {purchase?.user_label ?? "Compra parcelada"}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span
                              className="text-[10px] font-bold"
                              style={{ color: "var(--fin-text-muted)" }}
                            >
                              Parcela {installment.installment_number}/{installment.total_installments}
                            </span>
                            {card && (
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.2"
                                style={{
                                  backgroundColor: card.color,
                                  color: getCardInkColor(card.color),
                                  border: "1px solid var(--fin-border)",
                                }}
                              >
                                {card.name}
                              </span>
                            )}
                            <PixelBadge variant={statusMeta.variant} icon={statusMeta.icon}>
                              {statusMeta.label}
                            </PixelBadge>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        <span className="text-xs sm:text-sm font-bold tabular-nums">
                          {formatBRL(installment.amount_cents, { hide: privacyMode })}
                        </span>
                        {installment.status !== "paid" && (
                          <PixelButton
                            variant="secondary"
                            size="sm"
                            icon="check"
                            loading={isPaying}
                            onClick={() => void handleMarkPaid(installment.id)}
                          >
                            Pagar
                          </PixelButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </PixelCard>
      )}

      {/* Purchases List with Type & Scope Filters */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PixelIcon name="scroll" size={16} color="var(--fin-primary)" />
            <h2 className="font-pixel-heading text-base font-bold truncate">
              Compras no Cartão
            </h2>
          </div>
          <PixelBadge variant="default">
            {visiblePurchases.length} {visiblePurchases.length === 1 ? "compra" : "compras"}
          </PixelBadge>
        </div>

        {/* Filter Bar: Scope Toggle (Desta Fatura vs Todos os Meses) + Type Pills (Tudo / Só Parcelados / À vista) */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {/* Scope Toggle */}
          <div
            role="group"
            aria-label="Período das compras"
            className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center"
          >
            {(
              [
                {
                  id: "invoice",
                  label: `Desta Fatura (${formatMonthLabel(selectedInvoiceMonth, true)})`,
                },
                { id: "all_months", label: "Todos os Meses" },
              ] as const
            ).map((scope) => {
              const active = purchaseScopeFilter === scope.id;
              return (
                <button
                  key={scope.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    playSfx("click");
                    setPurchaseScopeFilter(scope.id);
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-bold cursor-pointer pixel-press truncate"
                  style={{
                    backgroundColor: active ? "var(--fin-accent)" : "var(--fin-surface)",
                    color: active ? "#FFFFFF" : "var(--fin-text)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  {scope.label}
                </button>
              );
            })}
          </div>

          {/* Type Filter Pills */}
          <div
            role="group"
            aria-label="Filtrar tipo de compra"
            className="grid grid-cols-3 gap-1.5 sm:flex sm:items-center"
          >
            {(
              [
                { id: "all", label: "Tudo" },
                { id: "installments", label: "Só Parcelados" },
                { id: "single", label: "À vista" },
              ] as const
            ).map((pill) => {
              const active = purchaseTypeFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    playSfx("click");
                    setPurchaseTypeFilter(pill.id);
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 text-xs font-bold cursor-pointer pixel-press truncate"
                  style={{
                    backgroundColor: active ? "var(--fin-primary)" : "var(--fin-surface-alt)",
                    color: active ? "var(--fin-primary-text)" : "var(--fin-text)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {visiblePurchases.length === 0 ? (
          <PixelCard variant="alt" padding="md" className="text-center space-y-2.5">
            <p className="text-sm font-bold">Nenhuma compra encontrada neste filtro</p>
            <p className="text-xs" style={{ color: "var(--fin-text-muted)" }}>
              {purchaseScopeFilter === "invoice"
                ? `Não há compras correspondentes na fatura de ${formatMonthLabel(selectedInvoiceMonth, false)}.`
                : "Lance suas compras no crédito com legenda clara para acompanhar suas faturas."}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {purchaseScopeFilter === "invoice" && enrichedPurchases.length > 0 && (
                <PixelButton
                  variant="secondary"
                  size="sm"
                  icon="calendar"
                  onClick={() => {
                    playSfx("click");
                    setPurchaseScopeFilter("all_months");
                  }}
                >
                  Ver Todos os Meses
                </PixelButton>
              )}
              <PixelButton
                variant="primary"
                size="sm"
                icon="plus"
                onClick={() => handleOpenNewPurchase()}
              >
                Lançar compra
              </PixelButton>
            </div>
          </PixelCard>
        ) : (
          <div className="space-y-3">
            {visiblePurchases.map((item) => {
              const { purchase, card, category, installments } = item;
              const isExpanded = Boolean(expandedPurchases[purchase.id]);
              const isConfirmingDelete = confirmDeletePurchaseId === purchase.id;
              const progressCount = item.paidCount + item.reconciledCount;
              const isOpenFinanceItemized = Boolean(
                purchase.notes?.startsWith("of_tx:")
              );
              const isLumpSumPlaceholder =
                purchase.bank_description === "__open_finance_invoice__";
              const rawBankDesc = purchase.bank_description?.trim() ?? "";
              const showRawBankDescription =
                Boolean(rawBankDesc) &&
                !isLumpSumPlaceholder &&
                rawBankDesc.toLowerCase() !==
                  purchase.user_label.trim().toLowerCase();

              return (
                <PixelCard key={purchase.id} padding="md" className="space-y-3">
                  {/* Purchase Top Row */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className="w-10 h-10 flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          backgroundColor: category?.color ?? "var(--fin-surface-alt)",
                          color: category?.color ? getCardInkColor(category.color) : "var(--fin-text)",
                          border: "2px solid var(--fin-border)",
                          borderRadius: "var(--fin-border-radius)",
                        }}
                      >
                        <PixelIcon name={category?.icon ?? "tag"} size={18} />
                      </span>

                      <div className="min-w-0 space-y-1">
                        <h3 className="text-sm sm:text-base font-bold leading-snug break-words">
                          {purchase.user_label}
                        </h3>
                        {showRawBankDescription && (
                          <p
                            className="text-[11px] font-medium truncate"
                            style={{ color: "var(--fin-text-muted)" }}
                            title={rawBankDesc}
                          >
                            {rawBankDesc}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {card && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: card.color,
                                color: getCardInkColor(card.color),
                                border: "1.5px solid var(--fin-border)",
                              }}
                            >
                              <PixelIcon name={card.sprite || "card"} size={10} />
                              <span>{card.name}</span>
                            </span>
                          )}
                          {isOpenFinanceItemized && (
                            <PixelBadge variant="accent" icon="bank">
                              Open Finance
                            </PixelBadge>
                          )}
                          {category && (
                            <PixelBadge variant="muted">{category.name}</PixelBadge>
                          )}
                          <span
                            className="text-[11px] font-semibold"
                            style={{ color: "var(--fin-text-muted)" }}
                          >
                            Em {formatDateBR(purchase.purchased_on)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-pixel-heading text-sm sm:text-base font-bold tabular-nums">
                        {formatBRL(item.monthlyCents, { hide: privacyMode })}
                        <span className="text-[10px] font-normal">/mês</span>
                      </p>
                      <p
                        className="text-[11px] font-semibold tabular-nums"
                        style={{ color: "var(--fin-text-muted)" }}
                      >
                        Total {formatBRL(purchase.total_amount_cents, { hide: privacyMode })}
                      </p>
                    </div>
                  </div>

                  {isLumpSumPlaceholder && (
                    <div
                      className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      style={{
                        backgroundColor: "var(--fin-surface-alt)",
                        border: "2px dashed var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <p className="text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
                        Mostrando apenas o valor consolidado da fatura atual. Sincronize para puxar
                        as compras individuais do cartão via Open Finance.
                      </p>
                      <PixelButton
                        variant="primary"
                        size="sm"
                        icon="refresh"
                        loading={syncingCards}
                        onClick={() => void handleSyncCardPurchases()}
                        className="shrink-0"
                      >
                        Sincronizar compras do cartão
                      </PixelButton>
                    </div>
                  )}

                  {/* Progress Bar */}
                  <div className="space-y-1.5">
                    <PixelBar
                      value={item.paidCount}
                      max={Math.max(1, purchase.installment_count)}
                      color={
                        item.isFullyPaid
                          ? "var(--fin-income-color, #15803D)"
                          : card?.color ?? "var(--fin-primary, #EC4899)"
                      }
                      label={
                        item.isFullyPaid
                          ? "Compra quitada!"
                          : `Parcelas pagas: ${item.paidCount}/${purchase.installment_count}${
                              item.reconciledCount > 0
                                ? ` (${item.reconciledCount} conciliada${item.reconciledCount > 1 ? "s" : ""})`
                                : ""
                            }`
                      }
                      rightLabel={
                        item.isFullyPaid
                          ? "100%"
                          : `Restam ${item.remainingCount}x (${formatBRL(item.remainingCents, { hide: privacyMode })})`
                      }
                      segments={Math.min(12, Math.max(3, purchase.installment_count))}
                      height={16}
                    />
                    {progressCount > item.paidCount && !item.isFullyPaid && (
                      <p className="text-[11px] font-semibold" style={{ color: "var(--fin-accent)" }}>
                        {item.reconciledCount} parcela(s) já conciliada(s) com o banco — marque como
                        paga ao quitar a fatura.
                      </p>
                    )}
                  </div>

                  {/* Actions Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <PixelButton
                        variant="secondary"
                        size="sm"
                        icon={isExpanded ? "chevron-left" : "chevron-right"}
                        onClick={() => togglePurchaseExpand(purchase.id)}
                      >
                        {isExpanded
                          ? "Ocultar cronograma"
                          : `Ver ${installments.length} ${installments.length === 1 ? "parcela" : "parcelas"}`}
                      </PixelButton>
                      <PixelButton
                        variant="secondary"
                        size="sm"
                        icon="edit"
                        aria-label={`Editar legenda e categoria de ${purchase.user_label}`}
                        onClick={() => openEditPurchaseModal(purchase)}
                      >
                        Editar
                      </PixelButton>
                    </div>

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <PixelButton
                          variant="danger"
                          size="sm"
                          icon="trash"
                          onClick={() => void handleDeletePurchase(purchase.id)}
                        >
                          Confirmar exclusão
                        </PixelButton>
                        <PixelButton
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeletePurchaseId(null)}
                        >
                          Cancelar
                        </PixelButton>
                      </div>
                    ) : (
                      <PixelButton
                        variant="ghost"
                        size="sm"
                        icon="trash"
                        aria-label={`Excluir compra ${purchase.user_label}`}
                        onClick={() => setConfirmDeletePurchaseId(purchase.id)}
                      >
                        Excluir
                      </PixelButton>
                    )}
                  </div>

                  {/* Expandable Individual Installments Schedule */}
                  {isExpanded && (
                    <div
                      className="pt-2.5 space-y-1.5"
                      style={{
                        borderTop: "2px dashed var(--fin-border)",
                      }}
                    >
                      {purchase.notes && !purchase.notes.startsWith("of_tx:") && (
                        <p className="text-xs italic mb-2" style={{ color: "var(--fin-text-muted)" }}>
                          Obs.: {purchase.notes}
                        </p>
                      )}
                      {installments.map((inst) => {
                        const statusMeta = getInstallmentStatusMeta(inst.status);
                        const isPaying = payingInstallmentId === inst.id;
                        const isCurrentMonthInst = inst.billing_month === currentMonth;

                        return (
                          <div
                            key={inst.id}
                            className="p-2.5 flex flex-wrap items-center justify-between gap-2"
                            style={{
                              backgroundColor: isCurrentMonthInst
                                ? "var(--fin-surface-alt)"
                                : "var(--fin-surface)",
                              border: "2px solid var(--fin-border)",
                              borderRadius: "var(--fin-border-radius)",
                            }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="px-2 py-1 text-xs font-bold tabular-nums shrink-0"
                                style={{
                                  backgroundColor: "var(--fin-surface-alt)",
                                  border: "1.5px solid var(--fin-border)",
                                }}
                              >
                                {inst.installment_number}/{inst.total_installments}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-bold truncate">
                                  {formatMonthLabel(inst.billing_month, false)}
                                  {isCurrentMonthInst ? " (Atual)" : ""}
                                </p>
                                <div className="mt-0.5">
                                  <PixelBadge variant={statusMeta.variant} icon={statusMeta.icon}>
                                    {statusMeta.label}
                                  </PixelBadge>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 ml-auto">
                              <span className="text-xs sm:text-sm font-bold tabular-nums">
                                {formatBRL(inst.amount_cents, { hide: privacyMode })}
                              </span>
                              {inst.status !== "paid" ? (
                                <PixelButton
                                  variant="primary"
                                  size="sm"
                                  icon="check"
                                  loading={isPaying}
                                  onClick={() => void handleMarkPaid(inst.id)}
                                >
                                  Marcar paga
                                </PixelButton>
                              ) : (
                                <PixelBadge variant="income" icon="check">
                                  Quitada
                                </PixelBadge>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </PixelCard>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal 1: + Novo Cartão */}
      <NewCardModal
        open={newCardModalOpen}
        onClose={() => setNewCardModalOpen(false)}
        onSubmit={async (payload) => {
          await addCard(payload);
          setNewCardModalOpen(false);
        }}
      />

      {/* Modal 1B: Personalizar Cartão (funciona para Manual e Open Finance) */}
      <EditCardModal
        card={editingCard}
        onClose={() => setEditingCard(null)}
        onSubmit={async (cardId, patch) => {
          await updateCard(cardId, patch);
          setEditingCard(null);
        }}
      />

      {/* Modal: Editar Legenda & Categoria da Compra */}
      <PixelModal
        open={Boolean(editingPurchase)}
        onClose={() => setEditingPurchase(null)}
        title="Editar Legenda & Categoria"
        subtitle={
          editingPurchase
            ? `Compra em ${formatDateBR(editingPurchase.purchased_on)} • ${formatBRL(
                editingPurchase.total_amount_cents,
                { hide: privacyMode }
              )}`
            : undefined
        }
        icon="edit"
      >
        {editingPurchase && (
          <form onSubmit={(e) => void handleSavePurchaseEdit(e)} className="space-y-4">
            {editingPurchase.bank_description &&
              editingPurchase.bank_description !== "__open_finance_invoice__" && (
                <div
                  className="p-2.5"
                  style={{
                    backgroundColor: "var(--fin-surface-alt)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <span
                    className="block text-[10px] font-bold uppercase"
                    style={{ color: "var(--fin-text-muted)" }}
                  >
                    Descrição original do banco
                  </span>
                  <p className="text-xs font-bold break-words mt-0.5">
                    {editingPurchase.bank_description}
                  </p>
                </div>
              )}

            <PixelInput
              label="Legenda da compra"
              icon="edit"
              placeholder="Ex.: Presente aniversário"
              value={editPurchaseLabel}
              onChange={(e) => setEditPurchaseLabel(e.target.value)}
              required
            />

            <PixelSelect
              label="Categoria"
              value={editPurchaseCategoryId}
              onChange={(e) => setEditPurchaseCategoryId(e.target.value)}
              options={[
                { value: "", label: "Sem categoria" },
                ...state.categories.map((cat) => ({
                  value: cat.id,
                  label: cat.name,
                })),
              ]}
            />

            <div className="flex items-center justify-end gap-2 pt-1">
              <PixelButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setEditingPurchase(null)}
              >
                Cancelar
              </PixelButton>
              <PixelButton
                type="submit"
                variant="primary"
                size="sm"
                icon="check"
                loading={savingPurchaseEdit}
              >
                Salvar alterações
              </PixelButton>
            </div>
          </form>
        )}
      </PixelModal>

      {/* Modal 2: + Lançar Compra Parcelada */}
      <NewPurchaseModal
        open={newPurchaseModalOpen}
        onClose={() => {
          setNewPurchaseModalOpen(false);
          setPurchasePrefill(null);
        }}
        cards={state.cards}
        categories={state.categories}
        defaultCardId={
          purchasePrefill?.cardId ||
          (effectiveSelectedCardId !== "all" ? effectiveSelectedCardId : state.cards[0]?.id ?? "")
        }
        prefill={purchasePrefill}
        privacyMode={privacyMode}
        onSubmit={async (payload) => {
          await addCardPurchase(payload);
          setNewPurchaseModalOpen(false);
          setPurchasePrefill(null);
        }}
      />

      {/* Modal 3: Simulador "Posso Comprar?" */}
      <PurchaseSimulatorModal
        open={simulatorModalOpen}
        onClose={() => setSimulatorModalOpen(false)}
        cards={state.cards}
        usedByCardMap={usedByCardMap}
        defaultCardId={
          effectiveSelectedCardId !== "all" ? effectiveSelectedCardId : state.cards[0]?.id ?? ""
        }
        financialContext={simulatorFinancialContext}
        privacyMode={privacyMode}
        onProceedToPurchase={(prefill) => {
          setSimulatorModalOpen(false);
          handleOpenNewPurchase(prefill);
        }}
      />
    </div>
  );
}

/* ========================================================================== */
/* Modal 1: + Novo Cartão                                                     */
/* ========================================================================== */

interface NewCardModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: {
    name: string;
    bank_name: string;
    last_four: string;
    credit_limit_cents: number;
    closing_day: number;
    due_day: number;
    color: string;
    sprite: string;
  }) => Promise<void>;
}

function NewCardModal({ open, onClose, onSubmit }: NewCardModalProps) {
  const [name, setName] = useState("");
  const [bankName, setBankName] = useState("");
  const [lastFour, setLastFour] = useState("");
  const [limitText, setLimitText] = useState("3000,00");
  const [closingDay, setClosingDay] = useState("25");
  const [dueDay, setDueDay] = useState("3");
  const [color, setColor] = useState<string>(CARD_COLOR_SWATCHES[0].hex);
  const [sprite, setSprite] = useState<PixelIconName>("card");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const previewInk = getCardInkColor(color);
  const previewDarkInk = previewInk === "#111827";

  function handleClose() {
    setError(null);
    onClose();
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const limitCents = parseBRLToCents(limitText);
    const closing = Number.parseInt(closingDay, 10);
    const due = Number.parseInt(dueDay, 10);
    const digits = lastFour.replace(/\D/g, "").slice(0, 4);

    if (!name.trim()) {
      setError("Informe um nome para identificar o cartão.");
      return;
    }
    if (!bankName.trim()) {
      setError("Informe o nome do banco emissor.");
      return;
    }
    if (digits.length !== 4) {
      setError("Informe exatamente os 4 últimos dígitos do cartão.");
      return;
    }
    if (limitCents <= 0) {
      setError("Informe um limite de crédito válido maior que R$ 0,00.");
      return;
    }
    if (!Number.isInteger(closing) || closing < 1 || closing > 31) {
      setError("Dia de fechamento deve estar entre 1 e 31.");
      return;
    }
    if (!Number.isInteger(due) || due < 1 || due > 31) {
      setError("Dia de vencimento deve estar entre 1 e 31.");
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSubmit({
        name: name.trim(),
        bank_name: bankName.trim(),
        last_four: digits,
        credit_limit_cents: limitCents,
        closing_day: closing,
        due_day: due,
        color,
        sprite,
      });
      setName("");
      setBankName("");
      setLastFour("");
      setLimitText("3000,00");
      setClosingDay("25");
      setDueDay("3");
      setColor(CARD_COLOR_SWATCHES[0].hex);
      setSprite("card");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PixelModal
      open={open}
      onClose={handleClose}
      title="Novo Cartão"
      subtitle="Personalize cor, sprite e datas de fechamento"
      icon="card"
    >
      <form onSubmit={handleSave} className="space-y-3.5">
        {/* Live Mini Pixel Card Preview */}
        <div
          className="p-3.5 flex items-center justify-between gap-3"
          style={{
            backgroundColor: color,
            color: previewInk,
            border: "var(--fin-border-width, 3px) solid var(--fin-border, #111827)",
            borderRadius: "var(--fin-border-radius, 6px)",
            boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
            backgroundImage:
              "radial-gradient(rgba(255,255,255,0.16) 1.5px, transparent 1.5px)",
            backgroundSize: "12px 12px",
          }}
        >
          <div className="space-y-1 min-w-0">
            <p className="text-[10px] font-bold uppercase opacity-80 truncate">
              {bankName.trim() || "Seu Banco"}
            </p>
            <p className="font-pixel-heading text-sm font-bold truncate">
              {name.trim() || "Meu Cartão Pixel"}
            </p>
            <div className="flex items-center gap-2 pt-0.5">
              <PixelCreditChip darkInk={previewDarkInk} />
              <span className="font-mono text-xs font-bold tracking-widest">
                •••• {lastFour.replace(/\D/g, "").padEnd(4, "•").slice(0, 4)}
              </span>
            </div>
          </div>
          <span
            className="w-10 h-10 flex items-center justify-center shrink-0"
            style={{
              backgroundColor: previewDarkInk ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.28)",
              border: `2px solid ${previewDarkInk ? "#111827" : "rgba(255,255,255,0.5)"}`,
            }}
          >
            <PixelIcon name={sprite} size={20} color={previewInk} />
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <PixelInput
            label="Nome do cartão"
            placeholder="Ex.: Nubank Roxinho"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <PixelInput
            label="Banco emissor"
            placeholder="Ex.: Nubank, Inter, Itaú"
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <PixelInput
            label="Últimos 4 dígitos"
            inputMode="numeric"
            maxLength={4}
            placeholder="4829"
            value={lastFour}
            onChange={(e) => setLastFour(e.target.value.replace(/\D/g, "").slice(0, 4))}
            required
          />
          <PixelInput
            label="Limite total (R$)"
            inputMode="decimal"
            placeholder="5.000,00"
            value={limitText}
            onChange={(e) => setLimitText(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <PixelInput
            label="Dia de fechamento"
            type="number"
            min={1}
            max={31}
            value={closingDay}
            onChange={(e) => setClosingDay(e.target.value)}
            helperText="Define o melhor dia de compra"
            required
          />
          <PixelInput
            label="Dia de vencimento"
            type="number"
            min={1}
            max={31}
            value={dueDay}
            onChange={(e) => setDueDay(e.target.value)}
            helperText="Dia do pagamento da fatura"
            required
          />
        </div>

        {/* Color Swatches */}
        <div className="space-y-1.5">
          <span className="block text-xs font-bold uppercase tracking-wide">Cor do cartão</span>
          <div className="grid grid-cols-8 gap-2">
            {CARD_COLOR_SWATCHES.map((swatch) => {
              const active = color === swatch.hex;
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  aria-label={`Cor ${swatch.label}`}
                  aria-pressed={active}
                  onClick={() => setColor(swatch.hex)}
                  className="h-9 flex items-center justify-center cursor-pointer pixel-press"
                  style={{
                    backgroundColor: swatch.hex,
                    border: active
                      ? "3px solid var(--fin-border)"
                      : "2px solid var(--fin-border)",
                    boxShadow: active ? "0 0 0 2px var(--fin-primary)" : "none",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  {active && (
                    <PixelIcon name="check" size={14} color={getCardInkColor(swatch.hex)} />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sprite Picker */}
        <div className="space-y-1.5">
          <span className="block text-xs font-bold uppercase tracking-wide">Ícone do cartão</span>
          <div className="grid grid-cols-4 gap-2">
            {CARD_SPRITE_OPTIONS.map((opt) => {
              const active = sprite === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSprite(opt.value)}
                  className="min-h-[48px] flex flex-col items-center justify-center gap-1 text-[10px] font-bold cursor-pointer pixel-press"
                  style={{
                    backgroundColor: active ? "var(--fin-primary)" : "var(--fin-surface-alt)",
                    color: active ? "var(--fin-primary-text)" : "var(--fin-text)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <PixelIcon name={opt.value} size={16} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="text-xs font-bold flex items-center gap-1.5 p-2.5"
            style={{
              backgroundColor: "color-mix(in srgb, var(--fin-expense-color) 12%, var(--fin-surface))",
              color: "var(--fin-expense-color)",
              border: "2px solid var(--fin-expense-color)",
            }}
          >
            <PixelIcon name="alert" size={14} className="shrink-0" />
            <span>{error}</span>
          </p>
        )}

        <div className="pt-1 flex gap-2">
          <PixelButton variant="ghost" onClick={handleClose} className="flex-1">
            Cancelar
          </PixelButton>
          <PixelButton
            type="submit"
            variant="primary"
            icon="check"
            loading={saving}
            className="flex-[2]"
          >
            Salvar Cartão (+10 XP)
          </PixelButton>
        </div>
      </form>
    </PixelModal>
  );
}

/* ========================================================================== */
/* Modal 1B: Personalizar Cartão (Manual e Open Finance)                      */
/* ========================================================================== */

interface EditCardModalProps {
  card: CreditCard | null;
  onClose: () => void;
  onSubmit: (
    cardId: string,
    patch: {
      name?: string;
      color?: string;
      sprite?: string;
      closing_day?: number;
      due_day?: number;
      credit_limit_cents?: number;
    }
  ) => Promise<void>;
}

function formatCentsForInput(cents: number): string {
  const safe = Number.isFinite(cents) && cents >= 0 ? cents : 0;
  return (safe / 100).toFixed(2).replace(".", ",");
}

function EditCardModal({ card, onClose, onSubmit }: EditCardModalProps) {
  const [name, setName] = useState("");
  const [limitText, setLimitText] = useState("0,00");
  const [closingDay, setClosingDay] = useState("25");
  const [dueDay, setDueDay] = useState("3");
  const [color, setColor] = useState<string>(CARD_COLOR_SWATCHES[0].hex);
  const [sprite, setSprite] = useState<PixelIconName>("card");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (!card) return;
    setName(card.name);
    setLimitText(formatCentsForInput(card.credit_limit_cents));
    setClosingDay(String(card.closing_day));
    setDueDay(String(card.due_day));
    setColor(card.color || CARD_COLOR_SWATCHES[0].hex);
    const validSprite = CARD_SPRITE_OPTIONS.some((opt) => opt.value === card.sprite)
      ? (card.sprite as PixelIconName)
      : "card";
    setSprite(validSprite);
    setError(null);
  }, [card]);

  const previewInk = getCardInkColor(color);
  const previewDarkInk = previewInk === "#111827";

  function handleClose() {
    setError(null);
    onClose();
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!card) return;

    const cleanName = name.trim();
    const limitCents = parseBRLToCents(limitText);
    const closing = Number.parseInt(closingDay, 10);
    const due = Number.parseInt(dueDay, 10);

    if (!cleanName) {
      setError("Informe um nome para identificar o cartão.");
      return;
    }
    if (!Number.isFinite(limitCents) || limitCents < 0) {
      setError("Informe um limite de crédito válido (R$ 0,00 ou maior).");
      return;
    }
    if (!Number.isInteger(closing) || closing < 1 || closing > 31) {
      setError("Dia de fechamento deve estar entre 1 e 31.");
      return;
    }
    if (!Number.isInteger(due) || due < 1 || due > 31) {
      setError("Dia de vencimento deve estar entre 1 e 31.");
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSubmit(card.id, {
        name: cleanName,
        color,
        sprite,
        closing_day: closing,
        due_day: due,
        credit_limit_cents: limitCents,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <PixelModal
      open={Boolean(card)}
      onClose={handleClose}
      title="Personalizar Cartão"
      subtitle={
        card
          ? `${card.bank_name} • Final ${card.last_four || "0000"}`
          : undefined
      }
      icon="edit"
    >
      {card && (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          {/* Live Mini Pixel Card Preview */}
          <div
            className="p-3.5 flex items-center justify-between gap-3"
            style={{
              backgroundColor: color,
              color: previewInk,
              border: "var(--fin-border-width, 3px) solid var(--fin-border, #111827)",
              borderRadius: "var(--fin-border-radius, 6px)",
              boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
              backgroundImage:
                "radial-gradient(rgba(255,255,255,0.16) 1.5px, transparent 1.5px)",
              backgroundSize: "12px 12px",
            }}
          >
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-[10px] font-bold uppercase opacity-80 truncate">
                  {card.bank_name}
                </p>
                <span
                  className="inline-flex items-center gap-1 px-1 py-0.5 text-[9px] font-bold uppercase"
                  style={{
                    backgroundColor: previewDarkInk
                      ? "rgba(255,255,255,0.75)"
                      : "rgba(17,24,39,0.55)",
                    color: previewDarkInk ? "#111827" : "#FFFFFF",
                    border: "1px solid currentColor",
                  }}
                >
                  <PixelIcon name={card.is_open_finance ? "bank" : "edit"} size={9} />
                  <span>{card.is_open_finance ? "Open Finance" : "Manual"}</span>
                </span>
              </div>
              <p className="font-pixel-heading text-sm font-bold truncate">
                {name.trim() || card.name}
              </p>
              <div className="flex items-center gap-2 pt-0.5">
                <PixelCreditChip darkInk={previewDarkInk} />
                <span className="font-mono text-xs font-bold tracking-widest">
                  •••• {card.last_four || "0000"}
                </span>
              </div>
              <p className="text-[10px] font-bold opacity-85">
                Fecha dia {closingDay || card.closing_day} · Vence dia {dueDay || card.due_day}
              </p>
            </div>
            <span
              className="w-10 h-10 flex items-center justify-center shrink-0"
              style={{
                backgroundColor: previewDarkInk
                  ? "rgba(255,255,255,0.45)"
                  : "rgba(0,0,0,0.28)",
                border: `2px solid ${
                  previewDarkInk ? "#111827" : "rgba(255,255,255,0.5)"
                }`,
              }}
            >
              <PixelIcon name={sprite} size={20} color={previewInk} />
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <PixelInput
              label="Nome do cartão"
              placeholder="Ex.: Nubank Roxinho"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <PixelInput
              label="Limite de crédito (R$)"
              inputMode="decimal"
              placeholder="5.000,00"
              value={limitText}
              onChange={(e) => setLimitText(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-3">
              <PixelInput
                label="Dia de fechamento"
                type="number"
                min={1}
                max={31}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
                required
              />
              <PixelInput
                label="Dia de vencimento"
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                required
              />
            </div>
            <p className="text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
              Corrija caso o Open Finance tenha trazido datas erradas; suas datas
              personalizadas ficam protegidas contra sobrescrita.
            </p>
          </div>

          {/* Color Swatches + Custom Color Picker */}
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-wide">
              Cor do cartão
            </span>
            <div className="grid grid-cols-8 gap-2">
              {CARD_COLOR_SWATCHES.map((swatch) => {
                const active = color.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    aria-label={`Cor ${swatch.label}`}
                    aria-pressed={active}
                    onClick={() => setColor(swatch.hex)}
                    className="h-9 flex items-center justify-center cursor-pointer pixel-press"
                    style={{
                      backgroundColor: swatch.hex,
                      border: active
                        ? "3px solid var(--fin-border)"
                        : "2px solid var(--fin-border)",
                      boxShadow: active ? "0 0 0 2px var(--fin-primary)" : "none",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    {active && (
                      <PixelIcon name="check" size={14} color={getCardInkColor(swatch.hex)} />
                    )}
                  </button>
                );
              })}
            </div>

            <label
              className="flex items-center justify-between gap-2 p-2.5 text-xs font-bold cursor-pointer"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <span className="flex items-center gap-1.5">
                <PixelIcon name="palette" size={14} />
                <span>Cor personalizada</span>
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] uppercase">{color}</span>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  aria-label="Escolher cor personalizada do cartão"
                  className="w-8 h-7 cursor-pointer bg-transparent border-0 p-0"
                />
              </div>
            </label>
          </div>

          {/* Sprite Picker */}
          <div className="space-y-1.5">
            <span className="block text-xs font-bold uppercase tracking-wide">
              Ícone do cartão
            </span>
            <div className="grid grid-cols-4 gap-2">
              {CARD_SPRITE_OPTIONS.map((opt) => {
                const active = sprite === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSprite(opt.value)}
                    className="min-h-[46px] flex flex-col items-center justify-center gap-1 text-[10px] font-bold cursor-pointer pixel-press"
                    style={{
                      backgroundColor: active
                        ? "var(--fin-primary)"
                        : "var(--fin-surface-alt)",
                      color: active ? "var(--fin-primary-text)" : "var(--fin-text)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <PixelIcon name={opt.value} size={16} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs font-bold flex items-center gap-1.5 p-2.5"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--fin-expense-color) 12%, var(--fin-surface))",
                color: "var(--fin-expense-color)",
                border: "2px solid var(--fin-expense-color)",
              }}
            >
              <PixelIcon name="alert" size={14} className="shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <div className="pt-1 flex gap-2">
            <PixelButton variant="ghost" onClick={handleClose} className="flex-1">
              Cancelar
            </PixelButton>
            <PixelButton
              type="submit"
              variant="primary"
              icon="check"
              loading={saving}
              className="flex-[2]"
            >
              Salvar Alterações
            </PixelButton>
          </div>
        </form>
      )}
    </PixelModal>
  );
}

/* ========================================================================== */
/* Modal 2: + Lançar Compra Parcelada                                         */
/* ========================================================================== */

interface NewPurchaseModalProps {
  open: boolean;
  onClose: () => void;
  cards: CreditCard[];
  categories: Category[];
  defaultCardId: string;
  prefill: SimulatorPrefill | null;
  privacyMode: boolean;
  onSubmit: (input: {
    card_id: string;
    category_id: string | null;
    user_label: string;
    bank_description?: string;
    installment_cents?: number;
    total_cents?: number;
    installment_count: number;
    purchased_on: string;
    notes?: string | null;
  }) => Promise<void>;
}

function NewPurchaseModal({
  open,
  onClose,
  cards,
  categories,
  defaultCardId,
  prefill,
  privacyMode,
  onSubmit,
}: NewPurchaseModalProps) {
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === "expense" || c.type === "both"),
    [categories]
  );

  const [cardId, setCardId] = useState(defaultCardId);
  const [userLabel, setUserLabel] = useState("");
  const [categoryId, setCategoryId] = useState(expenseCategories[0]?.id ?? "");
  const [purchaseDate, setPurchaseDate] = useState(getCurrentDateISO());
  const [installmentCount, setInstallmentCount] = useState("3");
  const [valueMode, setValueMode] = useState<"installment" | "total">("installment");
  const [amountText, setAmountText] = useState("");
  const [bankDescription, setBankDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Sync defaults only when modal opens or prefill changes
  React.useEffect(() => {
    if (!open) return;
    setError(null);
    if (prefill) {
      setCardId(prefill.cardId);
      setAmountText(prefill.amountInput);
      setValueMode(prefill.valueMode);
      setInstallmentCount(prefill.installmentCount);
      setPurchaseDate(prefill.purchaseDate);
    } else {
      setCardId(defaultCardId || cards[0]?.id || "");
    }
    setCategoryId((prev) => prev || expenseCategories[0]?.id || "");
  }, [cards, defaultCardId, expenseCategories, open, prefill]);

  const activeCard = useMemo(
    () => cards.find((c) => c.id === cardId) ?? cards[0] ?? null,
    [cardId, cards]
  );

  const safeCount = useMemo(() => {
    const parsed = Number.parseInt(installmentCount || "1", 10);
    if (!Number.isFinite(parsed)) return 1;
    return Math.max(1, Math.min(72, parsed));
  }, [installmentCount]);

  const livePreview = useMemo(() => {
    if (!activeCard) return null;
    const cents = parseBRLToCents(amountText);
    if (cents <= 0) return null;

    try {
      const plan = generateInstallmentPlan({
        installmentCents: valueMode === "installment" ? cents : undefined,
        totalCents: valueMode === "total" ? cents : undefined,
        installmentCount: safeCount,
        purchaseDateISO: purchaseDate,
        closingDay: activeCard.closing_day,
        userLabel: userLabel.trim() || "Compra",
      });
      const firstMonth =
        plan.installments[0]?.billingMonth ??
        determineFirstBillingMonth(purchaseDate, activeCard.closing_day);
      const explanation = buildClosingExplanation(
        purchaseDate,
        activeCard.closing_day,
        firstMonth
      );
      return { plan, firstMonth, explanation };
    } catch {
      return null;
    }
  }, [activeCard, amountText, purchaseDate, safeCount, userLabel, valueMode]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCard) {
      setError("Selecione um cartão.");
      return;
    }
    if (!userLabel.trim()) {
      setError("Dê uma legenda fácil de lembrar (ex.: Fone novo).");
      return;
    }
    const cents = parseBRLToCents(amountText);
    if (cents <= 0) {
      setError("Informe um valor maior que R$ 0,00.");
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSubmit({
        card_id: activeCard.id,
        category_id: categoryId || null,
        user_label: userLabel.trim(),
        bank_description: bankDescription.trim() || undefined,
        installment_cents: valueMode === "installment" ? cents : undefined,
        total_cents: valueMode === "total" ? cents : undefined,
        installment_count: safeCount,
        purchased_on: purchaseDate,
      });
      setUserLabel("");
      setAmountText("");
      setBankDescription("");
      setInstallmentCount("3");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PixelModal
      open={open}
      onClose={onClose}
      title="Lançar Compra Parcelada"
      subtitle="Veja na hora em quais faturas futuras cada parcela vai cair"
      icon="card"
    >
      <form onSubmit={handleSave} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <PixelSelect
            label="Cartão"
            value={activeCard?.id ?? ""}
            onChange={(e) => setCardId(e.target.value)}
            options={cards.map((c) => ({
              value: c.id,
              label: `${c.name} (fecha dia ${c.closing_day})`,
            }))}
            required
          />
          <PixelSelect
            label="Categoria"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            options={[
              ...expenseCategories.map((c) => ({ value: c.id, label: c.name })),
              { value: "", label: "Sem categoria" },
            ]}
          />
        </div>

        <PixelInput
          label="Legenda (o que você comprou?)"
          placeholder="Ex.: Fone novo, Tênis de corrida, Curso..."
          value={userLabel}
          onChange={(e) => setUserLabel(e.target.value)}
          required
        />

        {/* Value Mode Toggle */}
        <div className="space-y-1.5">
          <span className="block text-xs font-bold uppercase tracking-wide">
            Como informar o valor?
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setValueMode("installment")}
              className="min-h-[44px] px-2.5 py-2 text-xs font-bold cursor-pointer pixel-press text-center"
              style={{
                backgroundColor:
                  valueMode === "installment" ? "var(--fin-secondary)" : "var(--fin-surface)",
                color: "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              Valor da parcela (ex.: R$ 150)
            </button>
            <button
              type="button"
              onClick={() => setValueMode("total")}
              className="min-h-[44px] px-2.5 py-2 text-xs font-bold cursor-pointer pixel-press text-center"
              style={{
                backgroundColor:
                  valueMode === "total" ? "var(--fin-secondary)" : "var(--fin-surface)",
                color: "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              Valor total
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <PixelInput
            label={valueMode === "installment" ? "Valor da parcela (R$)" : "Valor total (R$)"}
            inputMode="decimal"
            placeholder={valueMode === "installment" ? "150,00" : "450,00"}
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            required
          />
          <PixelInput
            label="Data da compra"
            type="date"
            value={purchaseDate}
            onChange={(e) => setPurchaseDate(e.target.value)}
            required
          />
        </div>

        {/* Installment Count + Quick Presets */}
        <div className="space-y-2">
          <PixelInput
            label="Número de parcelas (1 a 72)"
            type="number"
            min={1}
            max={72}
            value={installmentCount}
            onChange={(e) => setInstallmentCount(e.target.value)}
            required
          />
          <div className="flex flex-wrap gap-1.5">
            {INSTALLMENT_PRESETS.map((preset) => {
              const active = safeCount === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setInstallmentCount(String(preset))}
                  className="min-h-[34px] px-3 text-xs font-bold cursor-pointer pixel-press"
                  style={{
                    backgroundColor: active ? "var(--fin-primary)" : "var(--fin-surface-alt)",
                    color: active ? "var(--fin-primary-text)" : "var(--fin-text)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  {preset}x
                </button>
              );
            })}
          </div>
        </div>

        <PixelInput
          label="Descrição na fatura (opcional, ajuda na conciliação)"
          placeholder="Ex.: PAG*LOJAFONE"
          value={bankDescription}
          onChange={(e) => setBankDescription(e.target.value)}
        />

        {/* Live Preview Box */}
        {livePreview && (
          <div
            className="p-3.5 space-y-2.5"
            style={{
              backgroundColor: "var(--fin-surface-alt)",
              border: "var(--fin-border-width, 3px) solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <PixelIcon name="calendar" size={15} color="var(--fin-accent)" />
                <span className="font-pixel-heading text-xs sm:text-sm font-bold">
                  Prévia das Parcelas ({livePreview.plan.installments.length}x)
                </span>
              </div>
              <PixelBadge variant="accent">
                Total: {formatBRL(livePreview.plan.totalCents, { hide: privacyMode })}
              </PixelBadge>
            </div>

            <p className="text-xs font-semibold leading-snug" style={{ color: "var(--fin-text)" }}>
              {livePreview.explanation}
            </p>

            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {livePreview.plan.installments.map((inst) => (
                <PixelBadge
                  key={inst.number}
                  variant={inst.number === 1 ? "warning" : "default"}
                >
                  {formatMonthLabel(inst.billingMonth, true)}{" "}
                  {formatBRL(inst.amountCents, { hide: privacyMode })}
                </PixelBadge>
              ))}
            </div>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="text-xs font-bold flex items-center gap-1.5 p-2.5"
            style={{
              backgroundColor: "color-mix(in srgb, var(--fin-expense-color) 12%, var(--fin-surface))",
              color: "var(--fin-expense-color)",
              border: "2px solid var(--fin-expense-color)",
            }}
          >
            <PixelIcon name="alert" size={14} className="shrink-0" />
            <span>{error}</span>
          </p>
        )}

        <div className="pt-1 flex gap-2">
          <PixelButton variant="ghost" onClick={onClose} className="flex-1">
            Cancelar
          </PixelButton>
          <PixelButton
            type="submit"
            variant="primary"
            icon="check"
            loading={saving}
            className="flex-[2]"
          >
            Lançar Parcelas (+8 XP)
          </PixelButton>
        </div>
      </form>
    </PixelModal>
  );
}

/* ========================================================================== */
/* Modal 3: Simulador "Posso Comprar?"                                        */
/* ========================================================================== */

interface PurchaseSimulatorModalProps {
  open: boolean;
  onClose: () => void;
  cards: CreditCard[];
  usedByCardMap: Map<string, number>;
  defaultCardId: string;
  financialContext: {
    monthlyIncomeCents: number;
    monthlyFixedBillsCents: number;
    currentMonthInstallmentsCents: number;
    monthlyFreeCashCents: number;
    primaryGoal: Goal | null;
    primaryGoalMonthlyCents: number;
    primaryGoalRemainingCents: number;
  };
  privacyMode: boolean;
  onProceedToPurchase: (prefill: SimulatorPrefill) => void;
}

function PurchaseSimulatorModal({
  open,
  onClose,
  cards,
  usedByCardMap,
  defaultCardId,
  financialContext,
  privacyMode,
  onProceedToPurchase,
}: PurchaseSimulatorModalProps) {
  const [cardId, setCardId] = useState(defaultCardId);
  const [valueMode, setValueMode] = useState<"total" | "installment">("total");
  const [amountText, setAmountText] = useState("1200,00");
  const [installmentCount, setInstallmentCount] = useState("6");
  const [purchaseDate, setPurchaseDate] = useState(getCurrentDateISO());

  React.useEffect(() => {
    if (!open) return;
    setCardId(defaultCardId || cards[0]?.id || "");
  }, [cards, defaultCardId, open]);

  const activeCard = useMemo(
    () => cards.find((c) => c.id === cardId) ?? cards[0] ?? null,
    [cardId, cards]
  );

  const safeCount = useMemo(() => {
    const parsed = Number.parseInt(installmentCount || "1", 10);
    if (!Number.isFinite(parsed)) return 1;
    return Math.max(1, Math.min(72, parsed));
  }, [installmentCount]);

  const simulation = useMemo(() => {
    if (!activeCard) return null;
    const rawCents = parseBRLToCents(amountText);
    if (rawCents <= 0) return null;

    const totalCents = valueMode === "total" ? rawCents : rawCents * safeCount;
    const currentUsedCents = usedByCardMap.get(activeCard.id) ?? 0;

    try {
      const result = simulatePurchaseImpact({
        cardLimitCents: activeCard.credit_limit_cents,
        currentUsedCents,
        newPurchaseTotalCents: totalCents,
        installmentCount: safeCount,
        purchaseDateISO: purchaseDate,
        closingDay: activeCard.closing_day,
        monthlyFreeCashCents: financialContext.monthlyFreeCashCents,
        primaryGoalMonthlyCents: financialContext.primaryGoalMonthlyCents,
        primaryGoalRemainingCents: financialContext.primaryGoalRemainingCents,
      });

      return { result, totalCents, currentUsedCents };
    } catch {
      return null;
    }
  }, [
    activeCard,
    amountText,
    financialContext.monthlyFreeCashCents,
    financialContext.primaryGoalMonthlyCents,
    financialContext.primaryGoalRemainingCents,
    purchaseDate,
    safeCount,
    usedByCardMap,
    valueMode,
  ]);

  const verdictUi = useMemo(() => {
    if (!simulation) return null;
    const v = simulation.result.verdict;
    if (v === "safe") {
      return {
        label: "Seguro",
        variant: "income" as PixelBadgeVariant,
        icon: "shield" as PixelIconName,
        accentColor: "var(--fin-income-color, #15803D)",
      };
    }
    if (v === "caution") {
      return {
        label: "Atenção",
        variant: "warning" as PixelBadgeVariant,
        icon: "alert" as PixelIconName,
        accentColor: "#D97706",
      };
    }
    return {
      label: "Perigo",
      variant: "expense" as PixelBadgeVariant,
      icon: "flame" as PixelIconName,
      accentColor: "var(--fin-expense-color, #B91C1C)",
    };
  }, [simulation]);

  const privacySafeSummary = useMemo(() => {
    if (!simulation) return "";
    const { result } = simulation;
    const firstLabel = formatMonthLabel(result.firstBillingMonth, true);
    const parcelText = `${safeCount}x de ${formatBRL(result.monthlyInstallmentCents, { hide: privacyMode })} a partir de ${firstLabel}`;
    if (!result.fitsLimit) {
      return `Compra excede o limite do cartão (${parcelText}).`;
    }
    if (!result.fitsMonthlyFreeCash) {
      return `Parcela ultrapassa seu caixa livre mensal (${parcelText}).`;
    }
    if (result.verdict === "caution") {
      return `Cabe no orçamento (${parcelText}), mas exige atenção ao limite ou folga mensal.`;
    }
    return `Compra segura! Cabe no limite e no caixa livre (${parcelText}).`;
  }, [privacyMode, safeCount, simulation]);

  return (
    <PixelModal
      open={open}
      onClose={onClose}
      title='Simulador "Posso Comprar?"'
      subtitle="Teste o impacto no limite, no caixa livre e na sua meta principal"
      icon="shield"
    >
      <div className="space-y-4">
        {/* Inputs */}
        <div className="space-y-3">
          <PixelSelect
            label="Cartão da simulação"
            value={activeCard?.id ?? ""}
            onChange={(e) => setCardId(e.target.value)}
            options={cards.map((c) => ({
              value: c.id,
              label: `${c.name} (limite ${formatBRL(c.credit_limit_cents, { hide: privacyMode, compact: true })})`,
            }))}
          />

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setValueMode("total")}
              className="min-h-[40px] px-2 text-xs font-bold cursor-pointer pixel-press"
              style={{
                backgroundColor:
                  valueMode === "total" ? "var(--fin-secondary)" : "var(--fin-surface)",
                color: "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              Valor total
            </button>
            <button
              type="button"
              onClick={() => setValueMode("installment")}
              className="min-h-[40px] px-2 text-xs font-bold cursor-pointer pixel-press"
              style={{
                backgroundColor:
                  valueMode === "installment" ? "var(--fin-secondary)" : "var(--fin-surface)",
                color: "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              Valor por parcela
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <PixelInput
              label={valueMode === "total" ? "Valor total (R$)" : "Valor da parcela (R$)"}
              inputMode="decimal"
              placeholder="1.200,00"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
            />
            <PixelInput
              label="Data da compra"
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <PixelInput
              label="Parcelas (1 a 72)"
              type="number"
              min={1}
              max={72}
              value={installmentCount}
              onChange={(e) => setInstallmentCount(e.target.value)}
            />
            <div className="flex flex-wrap gap-1.5">
              {INSTALLMENT_PRESETS.map((preset) => {
                const active = safeCount === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setInstallmentCount(String(preset))}
                    className="min-h-[34px] px-3 text-xs font-bold cursor-pointer pixel-press"
                    style={{
                      backgroundColor: active ? "var(--fin-accent)" : "var(--fin-surface-alt)",
                      color: active ? "#FFFFFF" : "var(--fin-text)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    {preset}x
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Real Monthly Free Cash Breakdown */}
        <div
          className="p-3 text-xs space-y-1"
          style={{
            backgroundColor: "var(--fin-surface-alt)",
            border: "2px solid var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          <div className="flex items-center justify-between font-bold">
            <span>Seu caixa livre mensal real</span>
            <span
              className="tabular-nums"
              style={{
                color:
                  financialContext.monthlyFreeCashCents >= 0
                    ? "var(--fin-income-color)"
                    : "var(--fin-expense-color)",
              }}
            >
              {formatBRL(financialContext.monthlyFreeCashCents, { hide: privacyMode })}
            </span>
          </div>
          <p className="text-[11px] tabular-nums" style={{ color: "var(--fin-text-muted)" }}>
            Rendas {formatBRL(financialContext.monthlyIncomeCents, { hide: privacyMode })} − Contas
            fixas {formatBRL(financialContext.monthlyFixedBillsCents, { hide: privacyMode })} −
            Parcelas atuais{" "}
            {formatBRL(financialContext.currentMonthInstallmentsCents, { hide: privacyMode })}
          </p>
        </div>

        {/* Simulation Verdict Result */}
        {simulation && verdictUi && activeCard ? (
          <div
            className="p-4 space-y-3"
            style={{
              backgroundColor: "var(--fin-surface)",
              borderWidth: "var(--fin-border-width, 3px)",
              borderStyle: "solid",
              borderColor: verdictUi.accentColor,
              borderRadius: "var(--fin-border-radius)",
              boxShadow: "var(--fin-shadow)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-pixel-heading text-sm font-bold">Veredito</span>
              <PixelBadge variant={verdictUi.variant} icon={verdictUi.icon} size="md">
                {verdictUi.label}
              </PixelBadge>
            </div>

            <p className="text-xs sm:text-sm font-semibold leading-snug">{privacySafeSummary}</p>

            {/* New Limit Usage Bar */}
            <PixelBar
              value={simulation.result.newUsedCents}
              max={Math.max(1, activeCard.credit_limit_cents)}
              color={getLimitBarColor(simulation.result.limitUsagePercent)}
              label="Novo uso do limite do cartão"
              rightLabel={`${simulation.result.limitUsagePercent}%`}
              segments={10}
              height={18}
              pulse={simulation.result.limitUsagePercent > HIGH_LIMIT_ALERT_THRESHOLD}
            />

            {/* Impact Metrics Grid */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div
                className="p-2.5"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span className="block text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
                  Impacto mensal
                </span>
                <span className="font-bold tabular-nums text-sm">
                  {formatBRL(simulation.result.monthlyInstallmentCents, { hide: privacyMode })}/mês
                </span>
                <span className="block text-[10px] font-semibold mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                  1ª em {formatMonthLabel(simulation.result.firstBillingMonth, true)}
                </span>
              </div>

              <div
                className="p-2.5"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span className="block text-[10px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
                  Caixa livre após parcela
                </span>
                <span
                  className="font-bold tabular-nums text-sm"
                  style={{
                    color: simulation.result.fitsMonthlyFreeCash
                      ? "var(--fin-income-color)"
                      : "var(--fin-expense-color)",
                  }}
                >
                  {formatBRL(
                    financialContext.monthlyFreeCashCents -
                      simulation.result.monthlyInstallmentCents,
                    { hide: privacyMode }
                  )}
                </span>
                <span className="block text-[10px] font-semibold mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                  {simulation.result.fitsLimit ? "Cabe no limite" : "Estoura o limite!"}
                </span>
              </div>
            </div>

            {/* Primary Goal Delay Banner */}
            {financialContext.primaryGoal && (
              <div
                className="p-3 flex items-start gap-2.5"
                style={{
                  backgroundColor:
                    simulation.result.primaryGoalDelayMonths > 0
                      ? "color-mix(in srgb, var(--fin-expense-color) 14%, var(--fin-surface))"
                      : "color-mix(in srgb, var(--fin-income-color) 12%, var(--fin-surface))",
                  border: `2px solid ${
                    simulation.result.primaryGoalDelayMonths > 0
                      ? "var(--fin-expense-color)"
                      : "var(--fin-income-color)"
                  }`,
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon
                  name={financialContext.primaryGoal.sprite || "target"}
                  size={18}
                  color={
                    simulation.result.primaryGoalDelayMonths > 0
                      ? "var(--fin-expense-color)"
                      : "var(--fin-income-color)"
                  }
                  className="shrink-0 mt-0.5"
                />
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-bold leading-snug">
                    {simulation.result.primaryGoalDelayMonths > 0
                      ? `Sua meta '${financialContext.primaryGoal.name}' atrasa ${
                          simulation.result.primaryGoalDelayMonths
                        } ${simulation.result.primaryGoalDelayMonths === 1 ? "mês" : "meses"}`
                      : `Sua meta '${financialContext.primaryGoal.name}' não atrasa!`}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                    Aporte alvo da meta:{" "}
                    {formatBRL(financialContext.primaryGoalMonthlyCents, { hide: privacyMode })}/mês
                  </p>
                </div>
              </div>
            )}

            <div className="pt-1 flex gap-2">
              <PixelButton variant="ghost" onClick={onClose} className="flex-1">
                Fechar
              </PixelButton>
              <PixelButton
                variant="primary"
                icon="plus"
                className="flex-[2]"
                onClick={() =>
                  onProceedToPurchase({
                    cardId: activeCard.id,
                    amountInput: amountText,
                    valueMode,
                    installmentCount: String(safeCount),
                    purchaseDate,
                  })
                }
              >
                Lançar esta compra
              </PixelButton>
            </div>
          </div>
        ) : (
          <p className="text-xs text-center py-3" style={{ color: "var(--fin-text-muted)" }}>
            Digite um valor acima para ver o impacto em tempo real.
          </p>
        )}
      </div>
    </PixelModal>
  );
}
