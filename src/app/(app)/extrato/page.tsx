"use client";

import React, { useMemo, useState } from "react";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import { createClient } from "@/lib/supabase/client";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelBar } from "@/components/pixel/PixelBar";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import {
  PixelInput,
  PixelSelect,
  PixelTextarea,
} from "@/components/pixel/PixelInput";
import { PixelMascot } from "@/components/pixel/PixelMascot";
import { PixelModal } from "@/components/pixel/PixelModal";
import { QuickAddModal } from "@/components/shell/QuickAddModal";
import { BankFilterBar } from "@/components/shell/BankFilterBar";
import { filterFinanceStateByBank } from "@/lib/domain/bank-filter";
import { detectInternalTransferPairs } from "@/lib/domain/ofx-csv";
import { getContrastRatio } from "@/lib/domain/theme";
import {
  formatBRL,
  getCurrentDateISO,
  parseBRLToCents,
  parseDateParts,
  splitCentsEvenly,
} from "@/lib/domain/money";
import type {
  Category,
  Transaction,
  TransactionSource,
} from "@/types/finance";

type FilterChip = "all" | "unlabeled" | "income" | "expense" | "transfer";

interface SplitPartDraft {
  id: string;
  userLabel: string;
  categoryId: string;
  amountInput: string;
}

const SOURCE_LABELS: Record<TransactionSource, string> = {
  open_finance: "Open Finance",
  ofx_csv: "OFX",
  manual: "Manual",
  installment: "Parcela",
};

const MATCH_TYPE_LABELS: Record<"contains" | "starts_with" | "exact", string> =
  {
    contains: "Contém",
    starts_with: "Começa com",
    exact: "Exato",
  };

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function extractSuggestedPattern(bankDescription: string): string {
  const cleaned = bankDescription
    .toUpperCase()
    .replace(
      /^(PIX\s+(ENVIADO|RECEBIDO)|COMPRA\s+CARTAO|COMPRA\s+DEBITO|DEB\s+AUTOMATICO|PAGTO|TED|DOC)\s*[-:*]?\s*/i,
      ""
    )
    .replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, "")
    .replace(/\b\d{4,}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return bankDescription.trim().toUpperCase().slice(0, 18);
  }
  const tokens = cleaned.split(" ").filter((t) => t.length >= 2);
  if (tokens.length === 0) return cleaned.slice(0, 18);
  return tokens.slice(0, 2).join(" ").slice(0, 24);
}

function formatDateHeading(isoDate: string, todayISO: string): string {
  try {
    const parts = parseDateParts(isoDate);
    const dd = String(parts.day).padStart(2, "0");
    const mm = String(parts.month).padStart(2, "0");
    if (isoDate === todayISO) {
      return `Hoje • ${dd}/${mm}`;
    }

    const todayParts = parseDateParts(todayISO);
    const todayUtc = Date.UTC(
      todayParts.year,
      todayParts.month - 1,
      todayParts.day
    );
    const dateUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
    const diffDays = Math.round((todayUtc - dateUtc) / (24 * 60 * 60 * 1000));

    if (diffDays === 1) {
      return `Ontem • ${dd}/${mm}`;
    }
    return `${dd}/${mm}/${parts.year}`;
  } catch {
    return isoDate;
  }
}

function formatCentsForInput(cents: number): string {
  const abs = Math.abs(Math.round(cents));
  const reais = Math.trunc(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${reais},${frac}`;
}

function getReadableBadgeTextColor(bgHex: string): string {
  const cleaned = bgHex.trim();
  if (!/^#[0-9A-Fa-f]{6}$/.test(cleaned)) {
    return "#FFFFFF";
  }
  const whiteRatio = getContrastRatio("#FFFFFF", cleaned);
  const darkRatio = getContrastRatio("#111827", cleaned);
  return whiteRatio >= darkRatio ? "#FFFFFF" : "#111827";
}

export default function ExtratoPage() {
  const {
    state: fullState,
    bankFilter,
    labelTransaction,
    splitTransaction,
    deleteTransaction,
    createLabelRule,
    deleteLabelRule,
    autoCategorizeExistingTransactions,
    syncAllBankConnections,
    pushToast,
  } = useFinance();
  const state = useMemo(
    () => filterFinanceStateByBank(fullState, bankFilter),
    [fullState, bankFilter]
  );
  const { tokens, playSfx } = useTheme();

  const hide = state.profile.privacy_mode;
  const todayISO = useMemo(() => getCurrentDateISO(), []);

  // Filters & search
  const [search, setSearch] = useState("");
  const [activeChip, setActiveChip] = useState<FilterChip>("all");
  const [selectedAccountId, setSelectedAccountId] = useState<string>("all");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");

  // Modals
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [labelModeOpen, setLabelModeOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  // Edit/Detail Modal state
  const [detailTab, setDetailTab] = useState<"edit" | "split">("edit");
  const [editLabel, setEditLabel] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editAlwaysRule, setEditAlwaysRule] = useState(false);
  const [editRulePattern, setEditRulePattern] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Receipt upload state
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(
    null
  );
  const [receiptStatusMsg, setReceiptStatusMsg] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  // Split state
  const [splitParts, setSplitParts] = useState<SplitPartDraft[]>([]);
  const [savingSplit, setSavingSplit] = useState(false);

  // Modo Legendar state
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [stackLabel, setStackLabel] = useState("");
  const [stackCategoryId, setStackCategoryId] = useState("");
  const [stackAlwaysRule, setStackAlwaysRule] = useState(false);
  const [stackRulePattern, setStackRulePattern] = useState("");
  const [savingStack, setSavingStack] = useState(false);
  const [stackInitialTotal, setStackInitialTotal] = useState(0);
  const [stackLabeledSession, setStackLabeledSession] = useState(0);

  // Auto-categorize & Open Finance sync states
  const [autoCategorizing, setAutoCategorizing] = useState(false);
  const [syncingBanks, setSyncingBanks] = useState(false);

  // New Rule form state
  const [rulePattern, setRulePattern] = useState("");
  const [ruleMatchType, setRuleMatchType] = useState<
    "contains" | "starts_with" | "exact"
  >("contains");
  const [ruleTargetLabel, setRuleTargetLabel] = useState("");
  const [ruleCategoryId, setRuleCategoryId] = useState(
    state.categories[0]?.id ?? ""
  );
  const [savingRule, setSavingRule] = useState(false);

  // Lookup maps
  const categoryMap = useMemo(
    () => new Map<string, Category>(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );

  const accountMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a])),
    [state.accounts]
  );

  // Detect internal transfer pairs across accounts
  const internalTransferPairMap = useMemo(() => {
    const candidates = state.transactions
      .filter((tx) => Boolean(tx.account_id))
      .map((tx) => ({
        id: tx.id,
        accountId: tx.account_id as string,
        amountCents:
          tx.type === "expense"
            ? -Math.abs(tx.amount_cents)
            : Math.abs(tx.amount_cents),
        type: tx.type,
        occurredOn: tx.occurred_on,
      }));

    const pairs = detectInternalTransferPairs(candidates);
    const map = new Map<string, string>();
    for (const [idA, idB] of pairs) {
      map.set(idA, idB);
      map.set(idB, idA);
    }
    return map;
  }, [state.transactions]);

  const unlabeledTransactions = useMemo(
    () => state.transactions.filter((tx) => !tx.is_labeled),
    [state.transactions]
  );

  const uncategorizedCount = useMemo(
    () => state.transactions.filter((tx) => tx.category_id === null).length,
    [state.transactions]
  );

  async function handleAutoCategorize() {
    setAutoCategorizing(true);
    try {
      await autoCategorizeExistingTransactions();
    } finally {
      setAutoCategorizing(false);
    }
  }

  async function handleSyncAllBanks() {
    setSyncingBanks(true);
    try {
      await syncAllBankConnections();
    } finally {
      setSyncingBanks(false);
    }
  }

  // Filtered transactions
  const filteredTransactions = useMemo(() => {
    const query = normalizeSearch(search);

    return state.transactions.filter((tx) => {
      const isTransfer =
        tx.type === "transfer" ||
        Boolean(tx.transfer_pair_id) ||
        internalTransferPairMap.has(tx.id);

      if (activeChip === "unlabeled" && tx.is_labeled) return false;
      if (activeChip === "income" && tx.type !== "income") return false;
      if (activeChip === "expense" && tx.type !== "expense") return false;
      if (activeChip === "transfer" && !isTransfer) return false;

      if (
        selectedAccountId !== "all" &&
        state.accounts.some((a) => a.id === selectedAccountId) &&
        tx.account_id !== selectedAccountId
      ) {
        return false;
      }

      if (
        selectedCategoryId !== "all" &&
        tx.category_id !== selectedCategoryId
      ) {
        return false;
      }

      if (query) {
        const haystack = normalizeSearch(
          `${tx.user_label ?? ""} ${tx.bank_description} ${tx.notes ?? ""} ${(tx.tags ?? []).join(" ")}`
        );
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [
    activeChip,
    internalTransferPairMap,
    search,
    selectedAccountId,
    selectedCategoryId,
    state.accounts,
    state.transactions,
  ]);

  // Group filtered transactions by occurred_on (newest date first)
  const groupedByDate = useMemo(() => {
    const groups = new Map<string, Transaction[]>();

    for (const tx of filteredTransactions) {
      const existing = groups.get(tx.occurred_on);
      if (existing) {
        existing.push(tx);
      } else {
        groups.set(tx.occurred_on, [tx]);
      }
    }

    return Array.from(groups.entries())
      .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
      .map(([date, items]) => {
        const subtotalCents = items.reduce((sum, tx) => {
          if (tx.type === "income") return sum + tx.amount_cents;
          if (tx.type === "expense") return sum - tx.amount_cents;
          return sum;
        }, 0);
        return { date, items, subtotalCents };
      });
  }, [filteredTransactions]);

  // Current quest card in Modo Legendar
  const orderedUnlabeledQueue = useMemo(() => {
    const skippedSet = new Set(skippedIds);
    const notSkipped = unlabeledTransactions.filter(
      (tx) => !skippedSet.has(tx.id)
    );
    const skipped = unlabeledTransactions.filter((tx) =>
      skippedSet.has(tx.id)
    );
    return [...notSkipped, ...skipped];
  }, [skippedIds, unlabeledTransactions]);

  const currentStackTx = orderedUnlabeledQueue[0] ?? null;

  function openEditModal(tx: Transaction) {
    playSfx("click");
    setEditingTx(tx);
    setDetailTab("edit");
    setEditLabel(tx.user_label ?? "");
    setEditCategoryId(tx.category_id ?? state.categories[0]?.id ?? "");
    setEditNotes(tx.notes ?? "");
    setEditTags((tx.tags ?? []).join(", "));
    setEditAlwaysRule(false);
    setEditRulePattern(extractSuggestedPattern(tx.bank_description));
    setConfirmDelete(false);
    setReceiptPreviewUrl(null);
    setReceiptStatusMsg(
      tx.receipt_path ? `Comprovante salvo: ${tx.receipt_path}` : null
    );

    const halves = splitCentsEvenly(tx.amount_cents, 2);
    setSplitParts([
      {
        id: "part-1",
        userLabel: `${tx.user_label || "Parte"} (1)`,
        categoryId: tx.category_id ?? state.categories[0]?.id ?? "",
        amountInput: formatCentsForInput(halves[0]),
      },
      {
        id: "part-2",
        userLabel: `${tx.user_label || "Parte"} (2)`,
        categoryId: state.categories[1]?.id ?? state.categories[0]?.id ?? "",
        amountInput: formatCentsForInput(halves[1]),
      },
    ]);
  }

  function closeEditModal() {
    if (receiptPreviewUrl) {
      URL.revokeObjectURL(receiptPreviewUrl);
    }
    setReceiptPreviewUrl(null);
    setEditingTx(null);
    setConfirmDelete(false);
  }

  function openLabelMode() {
    playSfx("click");
    const first = unlabeledTransactions[0] ?? null;
    setSkippedIds([]);
    setStackInitialTotal(unlabeledTransactions.length);
    setStackLabeledSession(0);
    setStackLabel("");
    setStackCategoryId(
      first?.category_id ?? state.categories[0]?.id ?? ""
    );
    setStackAlwaysRule(false);
    setStackRulePattern(
      first ? extractSuggestedPattern(first.bank_description) : ""
    );
    setLabelModeOpen(true);
  }

  function primeNextStackCard(nextTx: Transaction | null) {
    setStackLabel("");
    setStackCategoryId(
      nextTx?.category_id ?? state.categories[0]?.id ?? ""
    );
    setStackAlwaysRule(false);
    setStackRulePattern(
      nextTx ? extractSuggestedPattern(nextTx.bank_description) : ""
    );
  }

  async function handleSaveStackCard(e: React.FormEvent) {
    e.preventDefault();
    if (!currentStackTx || !stackLabel.trim()) return;

    setSavingStack(true);
    try {
      const nextCandidate = orderedUnlabeledQueue[1] ?? null;
      await labelTransaction(
        currentStackTx.id,
        stackLabel.trim(),
        stackCategoryId || null,
        {
          createRulePattern: stackAlwaysRule
            ? stackRulePattern.trim()
            : undefined,
        }
      );
      setStackLabeledSession((prev) => prev + 1);
      primeNextStackCard(nextCandidate);
    } finally {
      setSavingStack(false);
    }
  }

  function handleSkipStackCard() {
    if (!currentStackTx || orderedUnlabeledQueue.length <= 1) return;
    playSfx("click");
    const nextCandidate = orderedUnlabeledQueue[1] ?? null;
    setSkippedIds((prev) => [
      ...prev.filter((id) => id !== currentStackTx.id),
      currentStackTx.id,
    ]);
    primeNextStackCard(nextCandidate);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTx) return;
    const cleanLabel = editLabel.trim() || editingTx.bank_description;
    const parsedTags = editTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setSavingEdit(true);
    try {
      await labelTransaction(
        editingTx.id,
        cleanLabel,
        editCategoryId || null,
        {
          notes: editNotes.trim() || undefined,
          tags: parsedTags,
          createRulePattern: editAlwaysRule
            ? editRulePattern.trim()
            : undefined,
        }
      );
      closeEditModal();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleReceiptFileChange(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file || !editingTx) return;

    if (receiptPreviewUrl) {
      URL.revokeObjectURL(receiptPreviewUrl);
    }
    const localUrl = URL.createObjectURL(file);
    setReceiptPreviewUrl(localUrl);

    if (state.isDemo) {
      const noteTag = `[Comprovante: ${file.name}]`;
      setEditNotes((prev) =>
        prev.includes(noteTag)
          ? prev
          : prev.trim()
            ? `${prev.trim()}\n${noteTag}`
            : noteTag
      );
      setReceiptStatusMsg(
        `Prévia anexada no modo demo (${file.name}). Salve para registrar nas notas.`
      );
      return;
    }

    setUploadingReceipt(true);
    setReceiptStatusMsg("Enviando comprovante para o cofre...");
    try {
      const supabase = createClient();
      const safeExt =
        file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "jpg";
      const storagePath = `${state.userId}/${editingTx.id}-${Date.now()}.${safeExt}`;
      const { error: uploadError } = await supabase.storage
        .from("receipts")
        .upload(storagePath, file, { upsert: true });

      if (uploadError) {
        const noteTag = `[Comprovante local: ${file.name}]`;
        setEditNotes((prev) =>
          prev.includes(noteTag)
            ? prev
            : prev.trim()
              ? `${prev.trim()}\n${noteTag}`
              : noteTag
        );
        setReceiptStatusMsg(
          "Armazenamento indisponível no momento; referência adicionada às notas."
        );
        pushToast({
          message: "Não foi possível enviar ao Storage; salvo como nota.",
          variant: "info",
        });
      } else {
        await supabase
          .from("transactions")
          .update({ receipt_path: storagePath })
          .eq("id", editingTx.id);
        setReceiptStatusMsg(`Comprovante enviado com sucesso (${file.name}).`);
        pushToast({
          message: "Comprovante anexado ao lançamento!",
          variant: "success",
        });
      }
    } catch {
      setReceiptStatusMsg("Falha ao enviar comprovante; prévia mantida.");
    } finally {
      setUploadingReceipt(false);
    }
  }

  async function handleDeleteEditingTx() {
    if (!editingTx) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    await deleteTransaction(editingTx.id);
    closeEditModal();
  }

  // Split helpers
  const splitSumCents = useMemo(
    () =>
      splitParts.reduce(
        (sum, part) => sum + Math.abs(parseBRLToCents(part.amountInput)),
        0
      ),
    [splitParts]
  );

  const splitDiffCents = editingTx
    ? editingTx.amount_cents - splitSumCents
    : 0;

  function handleUpdateSplitPart(
    partId: string,
    patch: Partial<SplitPartDraft>
  ) {
    setSplitParts((prev) =>
      prev.map((part) => (part.id === partId ? { ...part, ...patch } : part))
    );
  }

  function handleAddSplitPart() {
    setSplitParts((prev) => [
      ...prev,
      {
        id: `part-${Date.now()}-${prev.length + 1}`,
        userLabel: `Parte ${prev.length + 1}`,
        categoryId: state.categories[0]?.id ?? "",
        amountInput:
          splitDiffCents > 0 ? formatCentsForInput(splitDiffCents) : "0,00",
      },
    ]);
  }

  function handleRemoveSplitPart(partId: string) {
    setSplitParts((prev) =>
      prev.length <= 2 ? prev : prev.filter((p) => p.id !== partId)
    );
  }

  function handleDistributeSplitEvenly() {
    if (!editingTx) return;
    const amounts = splitCentsEvenly(editingTx.amount_cents, splitParts.length);
    setSplitParts((prev) =>
      prev.map((part, idx) => ({
        ...part,
        amountInput: formatCentsForInput(amounts[idx] ?? 0),
      }))
    );
  }

  async function handleConfirmSplit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTx || splitParts.length < 2 || splitDiffCents !== 0) return;

    const prepared = splitParts.map((part) => ({
      userLabel: part.userLabel.trim() || "Parte dividida",
      categoryId: part.categoryId || null,
      amountCents: Math.abs(parseBRLToCents(part.amountInput)),
    }));

    if (prepared.some((p) => p.amountCents <= 0)) return;

    setSavingSplit(true);
    try {
      await splitTransaction(editingTx.id, prepared);
      closeEditModal();
    } finally {
      setSavingSplit(false);
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    if (!rulePattern.trim() || !ruleTargetLabel.trim()) return;

    setSavingRule(true);
    try {
      await createLabelRule({
        match_pattern: rulePattern.trim().toUpperCase(),
        match_type: ruleMatchType,
        target_label: ruleTargetLabel.trim(),
        category_id: (ruleCategoryId || state.categories[0]?.id) ?? null,
      });
      setRulePattern("");
      setRuleTargetLabel("");
    } finally {
      setSavingRule(false);
    }
  }

  const filterChips: Array<{ id: FilterChip; label: string; count?: number }> =
    [
      { id: "all", label: "Todas" },
      {
        id: "unlabeled",
        label: "Sem legenda",
        count: unlabeledTransactions.length,
      },
      { id: "income", label: "Entradas" },
      { id: "expense", label: "Saídas" },
      { id: "transfer", label: "Transferências" },
    ];

  return (
    <div className="space-y-4">
      <BankFilterBar />
      {/* Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-pixel-heading text-xl font-bold truncate">
              Extrato
            </h1>
          </div>

          <span
            className="text-xs font-bold tabular-nums"
            style={{ color: "var(--fin-text-muted)" }}
          >
            {filteredTransactions.length}{" "}
            {filteredTransactions.length === 1 ? "item" : "itens"}
          </span>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-3 gap-2">
          <PixelButton
            variant="primary"
            size="sm"
            icon="plus"
            fullWidth
            onClick={() => setQuickAddOpen(true)}
          >
            + Novo
          </PixelButton>
          <PixelButton
            variant="secondary"
            size="sm"
            icon="edit"
            fullWidth
            onClick={openLabelMode}
          >
            Legendar
          </PixelButton>
          <PixelButton
            variant="secondary"
            size="sm"
            icon="sliders"
            fullWidth
            onClick={() => setRulesModalOpen(true)}
          >
            Regras ({state.labelRules.length})
          </PixelButton>
          {uncategorizedCount > 0 && (
            <PixelButton
              variant="secondary"
              size="sm"
              icon="tag"
              fullWidth
              loading={autoCategorizing}
              onClick={() => void handleAutoCategorize()}
              className="col-span-3"
            >
              Auto-Categorizar ({uncategorizedCount})
            </PixelButton>
          )}
        </div>
      </div>

      {/* Search + Horizontal Chips + Account/Category Dropdowns */}
      <PixelCard padding="sm" className="space-y-2.5">
        <PixelInput
          icon="receipt"
          placeholder="Buscar por legenda ou texto do banco..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Buscar movimentações por legenda ou descrição bancária"
        />

        {/* Horizontal Filter Chips */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          role="tablist"
          aria-label="Filtrar tipo de movimentação"
        >
          {filterChips.map((chip) => {
            const active = activeChip === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  playSfx("click");
                  setActiveChip(chip.id);
                }}
                className="shrink-0 min-h-[36px] px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer pixel-press"
                style={{
                  backgroundColor: active
                    ? "var(--fin-primary)"
                    : "var(--fin-surface-alt)",
                  color: active
                    ? "var(--fin-primary-text)"
                    : "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span>{chip.label}</span>
                {typeof chip.count === "number" && chip.count > 0 ? (
                  <span
                    className="px-1.5 py-0.5 text-[10px] leading-none font-bold"
                    style={{
                      backgroundColor: "var(--fin-surface)",
                      color: "var(--fin-text)",
                      border: "1.5px solid var(--fin-border)",
                    }}
                  >
                    {chip.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Account & Category Filters */}
        <div className="grid grid-cols-2 gap-2">
          <PixelSelect
            aria-label="Filtrar por conta"
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            options={[
              { value: "all", label: "Todas as contas" },
              ...state.accounts.map((acc) => ({
                value: acc.id,
                label: acc.name,
              })),
            ]}
          />
          <PixelSelect
            aria-label="Filtrar por categoria"
            value={selectedCategoryId}
            onChange={(e) => setSelectedCategoryId(e.target.value)}
            options={[
              { value: "all", label: "Todas categorias" },
              ...state.categories.map((cat) => ({
                value: cat.id,
                label: cat.name,
              })),
            ]}
          />
        </div>
      </PixelCard>

      {/* Unified Transaction List Grouped by Date */}
      {groupedByDate.length === 0 ? (
        state.transactions.length === 0 && state.bankConnections.length > 0 ? (
          <PixelCard variant="alt" padding="lg" className="text-center space-y-3">
            <div className="flex justify-center">
              <PixelIcon name="bank" size={28} />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-sm">
                Seu banco está conectado, mas o extrato ainda não foi puxado
              </p>
              <p
                className="text-xs"
                style={{ color: "var(--fin-text-muted)" }}
              >
                Toque abaixo para solicitar atualização imediata ao banco e
                importar até 6 meses de movimentações automaticamente.
              </p>
            </div>
            <div className="flex justify-center">
              <PixelButton
                size="sm"
                variant="primary"
                icon="refresh"
                loading={syncingBanks}
                onClick={() => void handleSyncAllBanks()}
              >
                Puxar Extrato (6 meses)
              </PixelButton>
            </div>
          </PixelCard>
        ) : (
          <PixelCard variant="alt" padding="lg" className="text-center space-y-3">
            <div className="flex justify-center">
              <PixelIcon name="receipt" size={28} />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-sm">Nenhuma movimentação encontrada</p>
              <p
                className="text-xs"
                style={{ color: "var(--fin-text-muted)" }}
              >
                Ajuste os filtros acima ou faça um novo lançamento para preencher
                seu diário financeiro.
              </p>
            </div>
            {(search ||
              activeChip !== "all" ||
              selectedAccountId !== "all" ||
              selectedCategoryId !== "all") && (
              <PixelButton
                size="sm"
                variant="secondary"
                icon="refresh"
                onClick={() => {
                  setSearch("");
                  setActiveChip("all");
                  setSelectedAccountId("all");
                  setSelectedCategoryId("all");
                }}
              >
                Limpar filtros
              </PixelButton>
            )}
          </PixelCard>
        )
      ) : (
        <div className="space-y-4">
          {groupedByDate.map(({ date, items, subtotalCents }) => (
            <section key={date} className="space-y-2">
              {/* Date Group Header with Daily Subtotal */}
              <div className="flex items-center justify-between gap-2 px-1">
                <h2
                  className="font-pixel-heading text-xs font-bold uppercase tracking-wide"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  {formatDateHeading(date, todayISO)}
                </h2>
                <span
                  className="text-xs font-bold tabular-nums"
                  style={{
                    color:
                      subtotalCents >= 0
                        ? "var(--fin-income-color)"
                        : "var(--fin-expense-color)",
                  }}
                >
                  Subtotal:{" "}
                  {formatBRL(subtotalCents, { hide, showSign: true })}
                </span>
              </div>

              {/* Transactions for this day */}
              <div className="space-y-2">
                {items.map((tx) => {
                  const category = tx.category_id
                    ? categoryMap.get(tx.category_id)
                    : undefined;
                  const account = tx.account_id
                    ? accountMap.get(tx.account_id)
                    : undefined;
                  const isInternalTransfer =
                    tx.type === "transfer" ||
                    Boolean(tx.transfer_pair_id) ||
                    internalTransferPairMap.has(tx.id);

                  const signedAmount =
                    tx.type === "expense"
                      ? -tx.amount_cents
                      : tx.amount_cents;

                  const amountColor =
                    tx.type === "income"
                      ? "var(--fin-income-color)"
                      : tx.type === "expense"
                        ? "var(--fin-expense-color)"
                        : "var(--fin-mp-color)";

                  const normalizedLabel = tx.user_label?.trim() ?? "";
                  const hasCustomLabel = Boolean(normalizedLabel);
                  const showBankSubline =
                    hasCustomLabel &&
                    normalizedLabel.toLowerCase() !==
                      tx.bank_description.trim().toLowerCase();

                  const bankBadgeName = account
                    ? account.institution_name?.trim() || account.name
                    : null;
                  const bankAccentColor = account?.color?.trim() || null;
                  const bankBadgeBg =
                    bankAccentColor ?? "var(--fin-surface-alt)";
                  const bankBadgeFg = bankAccentColor
                    ? getReadableBadgeTextColor(bankAccentColor)
                    : "var(--fin-text)";

                  return (
                    <PixelCard
                      key={tx.id}
                      interactive
                      padding="sm"
                      onClick={() => openEditModal(tx)}
                      className="w-full group"
                      style={
                        bankAccentColor
                          ? {
                              borderLeftWidth: "4px",
                              borderLeftColor: bankAccentColor,
                            }
                          : undefined
                      }
                    >
                      <div className="flex items-start gap-2.5">
                        {/* Category Pixel Icon in Colored Square */}
                        <div
                          className="w-10 h-10 shrink-0 flex items-center justify-center mt-0.5"
                          style={{
                            backgroundColor:
                              category?.color ?? "var(--fin-surface-alt)",
                            border: "2px solid var(--fin-border)",
                            borderRadius: "var(--fin-border-radius)",
                          }}
                        >
                          <PixelIcon
                            name={category?.icon ?? "tag"}
                            size={18}
                            color={category ? "#FFFFFF" : "var(--fin-text)"}
                          />
                        </div>

                        {/* Labels & Bank Identification */}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              {hasCustomLabel ? (
                                <>
                                  <p
                                    className="text-sm font-bold leading-snug truncate"
                                    title={normalizedLabel}
                                  >
                                    {normalizedLabel}
                                  </p>
                                  {showBankSubline && (
                                    <p
                                      className="text-[11px] font-medium truncate mt-0.5"
                                      style={{ color: "var(--fin-text-muted)" }}
                                      title={tx.bank_description}
                                    >
                                      {tx.bank_description}
                                    </p>
                                  )}
                                </>
                              ) : (
                                <p
                                  className="text-sm font-bold leading-snug truncate"
                                  title={tx.bank_description}
                                >
                                  {tx.bank_description}
                                </p>
                              )}
                            </div>

                            {/* Amount */}
                            <div className="shrink-0 text-right">
                              <p
                                className="text-sm font-bold tabular-nums whitespace-nowrap"
                                style={{ color: amountColor }}
                              >
                                {formatBRL(signedAmount, {
                                  hide,
                                  showSign: tx.type !== "transfer",
                                })}
                              </p>
                              {category ? (
                                <span
                                  className="block text-[10px] font-semibold truncate max-w-[92px]"
                                  style={{ color: "var(--fin-text-muted)" }}
                                >
                                  {category.name}
                                </span>
                              ) : null}
                            </div>
                          </div>

                          {/* Bank Identification & Subtle Metadata */}
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {account && bankBadgeName && bankBadgeBg && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold leading-tight max-w-[170px]"
                                style={{
                                  backgroundColor: bankBadgeBg,
                                  color: bankBadgeFg,
                                  border: "1.5px solid var(--fin-border)",
                                  borderRadius: "var(--fin-border-radius)",
                                }}
                                title={
                                  account.name &&
                                  account.name !== bankBadgeName
                                    ? `${bankBadgeName} • ${account.name}`
                                    : bankBadgeName
                                }
                              >
                                <PixelIcon
                                  name="bank"
                                  size={10}
                                  color={bankBadgeFg}
                                />
                                <span className="truncate">
                                  {bankBadgeName}
                                </span>
                              </span>
                            )}

                            {isInternalTransfer && (
                              <PixelBadge variant="accent" icon="transfer">
                                Transf. interna
                              </PixelBadge>
                            )}

                            {(tx.receipt_path ||
                              tx.notes?.includes("[Comprovante")) && (
                              <PixelIcon
                                name="receipt"
                                size={12}
                                color="var(--fin-accent)"
                              />
                            )}

                            {!hasCustomLabel && (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] font-medium opacity-65 group-hover:opacity-100 transition-opacity"
                                style={{ color: "var(--fin-text-muted)" }}
                              >
                                <PixelIcon
                                  name="edit"
                                  size={11}
                                  color="var(--fin-text-muted)"
                                />
                                <span>legendar</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </PixelCard>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Quick Add Modal (+ Novo) */}
      <QuickAddModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
      />

      {/* Transaction Edit / Detail / Split Modal */}
      <PixelModal
        open={Boolean(editingTx)}
        onClose={closeEditModal}
        title={
          editingTx?.is_labeled && editingTx.user_label
            ? editingTx.user_label
            : "Identificar Transação"
        }
        subtitle={
          editingTx
            ? `${formatDateHeading(editingTx.occurred_on, todayISO)} • ${
                accountMap.get(editingTx.account_id ?? "")?.name ?? "Sem conta"
              }`
            : undefined
        }
        icon="edit"
      >
        {editingTx && (
          <div className="space-y-4">
            {/* Raw Bank Banner */}
            <div
              className="p-3 flex items-center justify-between gap-2"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div className="min-w-0">
                <span
                  className="block text-[10px] font-bold uppercase"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  Texto original do banco ({SOURCE_LABELS[editingTx.source]})
                </span>
                <p className="text-xs font-bold break-words mt-0.5">
                  {editingTx.bank_description}
                </p>
              </div>
              <span
                className="text-sm font-bold tabular-nums shrink-0"
                style={{
                  color:
                    editingTx.type === "income"
                      ? "var(--fin-income-color)"
                      : editingTx.type === "expense"
                        ? "var(--fin-expense-color)"
                        : "var(--fin-mp-color)",
                }}
              >
                {formatBRL(
                  editingTx.type === "expense"
                    ? -editingTx.amount_cents
                    : editingTx.amount_cents,
                  { hide, showSign: editingTx.type !== "transfer" }
                )}
              </span>
            </div>

            {internalTransferPairMap.has(editingTx.id) && (
              <div
                className="p-2.5 flex items-center gap-2 text-xs font-semibold"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--fin-accent) 14%, var(--fin-surface))",
                  border: "2px solid var(--fin-accent)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name="transfer" size={16} />
                <span>
                  Transferência interna detectada automaticamente entre suas
                  contas!
                </span>
              </div>
            )}

            {/* Mode Switch: Detalhes vs Dividir (Split) */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDetailTab("edit")}
                className="min-h-[40px] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  backgroundColor:
                    detailTab === "edit"
                      ? "var(--fin-primary)"
                      : "var(--fin-surface-alt)",
                  color:
                    detailTab === "edit"
                      ? "var(--fin-primary-text)"
                      : "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name="edit" size={14} />
                <span>Legenda & Detalhes</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailTab("split")}
                className="min-h-[40px] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  backgroundColor:
                    detailTab === "split"
                      ? "var(--fin-primary)"
                      : "var(--fin-surface-alt)",
                  color:
                    detailTab === "split"
                      ? "var(--fin-primary-text)"
                      : "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name="sliders" size={14} />
                <span>Dividir (Split)</span>
              </button>
            </div>

            {detailTab === "edit" ? (
              <form onSubmit={handleSaveEdit} className="space-y-3">
                <PixelInput
                  label="Sua legenda (opcional)"
                  placeholder="Ex.: Café da tarde na padaria"
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                />

                <PixelSelect
                  label="Categoria"
                  value={editCategoryId}
                  onChange={(e) => setEditCategoryId(e.target.value)}
                  options={state.categories.map((cat) => ({
                    value: cat.id,
                    label: cat.name,
                  }))}
                />

                {/* Always label like this toggle */}
                <div
                  className="p-3 space-y-2"
                  style={{
                    backgroundColor: "var(--fin-surface-alt)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <label className="flex items-center gap-2.5 cursor-pointer text-xs font-bold">
                    <input
                      type="checkbox"
                      checked={editAlwaysRule}
                      onChange={(e) => setEditAlwaysRule(e.target.checked)}
                      className="w-4 h-4 accent-[var(--fin-primary)]"
                    />
                    <span>Sempre legendar assim (criar regra automática)</span>
                  </label>

                  {editAlwaysRule && (
                    <PixelInput
                      label="Quando a descrição do banco contiver:"
                      value={editRulePattern}
                      onChange={(e) => setEditRulePattern(e.target.value)}
                      placeholder="Ex.: UBER, IFOOD, SPOTIFY"
                      required
                    />
                  )}
                </div>

                <PixelTextarea
                  label="Notas (opcional)"
                  placeholder="Detalhes adicionais sobre este gasto..."
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                />

                <PixelInput
                  label="Tags (separadas por vírgula)"
                  placeholder="viagem, reembolso, trabalho"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                />

                {/* Receipt Upload & Preview */}
                <div
                  className="p-3 space-y-2"
                  style={{
                    backgroundColor: "var(--fin-surface)",
                    border: "2px dashed var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <PixelIcon name="upload" size={14} />
                      <span>Comprovante (foto)</span>
                    </span>
                    <label
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold cursor-pointer pixel-press"
                      style={{
                        backgroundColor: "var(--fin-secondary)",
                        color: "var(--fin-secondary-text)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <PixelIcon name="upload" size={12} />
                      <span>
                        {uploadingReceipt ? "Enviando..." : "Escolher foto"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleReceiptFileChange(e)}
                        disabled={uploadingReceipt}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {receiptPreviewUrl && (
                    <div
                      className="overflow-hidden"
                      style={{
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <img
                        src={receiptPreviewUrl}
                        alt="Prévia do comprovante anexado"
                        className="w-full max-h-40 object-cover block"
                      />
                    </div>
                  )}

                  {receiptStatusMsg && (
                    <p
                      className="text-[11px] font-medium"
                      style={{ color: "var(--fin-text-muted)" }}
                    >
                      {receiptStatusMsg}
                    </p>
                  )}
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-2 pt-2">
                  <PixelButton
                    type="button"
                    variant="danger"
                    size="sm"
                    icon="trash"
                    onClick={() => void handleDeleteEditingTx()}
                  >
                    {confirmDelete ? "Confirmar?" : "Excluir"}
                  </PixelButton>
                  <PixelButton
                    type="submit"
                    variant="primary"
                    fullWidth
                    icon="check"
                    loading={savingEdit}
                  >
                    Salvar Alterações
                  </PixelButton>
                </div>
              </form>
            ) : (
              /* Split Transaction Form */
              <form onSubmit={handleConfirmSplit} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p
                    className="text-xs font-semibold"
                    style={{ color: "var(--fin-text-muted)" }}
                  >
                    Divida o total de{" "}
                    <strong>{formatBRL(editingTx.amount_cents, { hide })}</strong>{" "}
                    em partes:
                  </p>
                  <button
                    type="button"
                    onClick={handleDistributeSplitEvenly}
                    className="text-[11px] font-bold underline cursor-pointer shrink-0"
                    style={{ color: "var(--fin-accent)" }}
                  >
                    Dividir igual
                  </button>
                </div>

                <div className="space-y-2.5">
                  {splitParts.map((part, idx) => (
                    <div
                      key={part.id}
                      className="p-2.5 space-y-2"
                      style={{
                        backgroundColor: "var(--fin-surface-alt)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">
                          Parte {idx + 1}
                        </span>
                        {splitParts.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSplitPart(part.id)}
                            className="text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            style={{ color: "var(--fin-expense-color)" }}
                          >
                            <PixelIcon name="trash" size={12} />
                            <span>Remover</span>
                          </button>
                        )}
                      </div>

                      <PixelInput
                        placeholder="Legenda da parte"
                        value={part.userLabel}
                        onChange={(e) =>
                          handleUpdateSplitPart(part.id, {
                            userLabel: e.target.value,
                          })
                        }
                        required
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <PixelSelect
                          value={part.categoryId}
                          onChange={(e) =>
                            handleUpdateSplitPart(part.id, {
                              categoryId: e.target.value,
                            })
                          }
                          options={state.categories.map((cat) => ({
                            value: cat.id,
                            label: cat.name,
                          }))}
                        />
                        <PixelInput
                          inputMode="decimal"
                          placeholder="0,00"
                          value={part.amountInput}
                          onChange={(e) =>
                            handleUpdateSplitPart(part.id, {
                              amountInput: e.target.value,
                            })
                          }
                          required
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <PixelButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon="plus"
                  fullWidth
                  onClick={handleAddSplitPart}
                >
                  Adicionar outra parte
                </PixelButton>

                <div
                  className="p-2.5 flex items-center justify-between text-xs font-bold"
                  style={{
                    backgroundColor:
                      splitDiffCents === 0
                        ? "color-mix(in srgb, var(--fin-income-color) 14%, var(--fin-surface))"
                        : "color-mix(in srgb, var(--fin-expense-color) 14%, var(--fin-surface))",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <span>Soma das partes:</span>
                  <span className="tabular-nums">
                    {formatBRL(splitSumCents, { hide })}{" "}
                    {splitDiffCents !== 0 &&
                      `(dif: ${formatBRL(splitDiffCents, {
                        hide,
                        showSign: true,
                      })})`}
                  </span>
                </div>

                <PixelButton
                  type="submit"
                  variant="primary"
                  fullWidth
                  icon="check"
                  loading={savingSplit}
                  disabled={splitDiffCents !== 0 || splitParts.length < 2}
                >
                  Confirmar Divisão
                </PixelButton>
              </form>
            )}
          </div>
        )}
      </PixelModal>

      {/* Modo Legendar Modal (RPG Quest Card Stack) */}
      <PixelModal
        open={labelModeOpen}
        onClose={() => setLabelModeOpen(false)}
        title="Modo Legendar"
        subtitle={
          currentStackTx
            ? `Missão ${Math.min(
                stackLabeledSession + 1,
                Math.max(stackInitialTotal, orderedUnlabeledQueue.length)
              )} de ${Math.max(
                stackInitialTotal,
                stackLabeledSession + orderedUnlabeledQueue.length
              )} • Zere para abrir o Baú (+20 XP)`
            : "Pilha zerada com sucesso!"
        }
        icon="sparkle"
      >
        {!currentStackTx ? (
          <div className="py-4 text-center space-y-4">
            <div className="flex justify-center">
              <div
                className="w-16 h-16 flex items-center justify-center"
                style={{
                  backgroundColor: "var(--fin-secondary)",
                  border: "var(--fin-border-width) solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  boxShadow: "var(--fin-shadow)",
                }}
              >
                <PixelIcon name="chest" size={34} />
              </div>
            </div>
            <PixelMascot
              mascot={tokens.mascot}
              size={58}
              speech="Pilha 100% zerada! Todas as movimentações estão identificadas e seu diário financeiro está brilhando."
            />
            <PixelButton
              variant="primary"
              fullWidth
              icon="check"
              onClick={() => setLabelModeOpen(false)}
            >
              Voltar para o Extrato
            </PixelButton>
          </div>
        ) : (
          <form onSubmit={handleSaveStackCard} className="space-y-4">
            {/* Progress Bar */}
            <PixelBar
              value={stackLabeledSession}
              max={Math.max(
                1,
                stackLabeledSession + orderedUnlabeledQueue.length
              )}
              color="var(--fin-primary)"
              label={`Carta ${stackLabeledSession + 1} de ${
                stackLabeledSession + orderedUnlabeledQueue.length
              }`}
              rightLabel={`Restam ${orderedUnlabeledQueue.length}`}
              icon="chest"
              segments={Math.min(
                12,
                Math.max(
                  4,
                  stackLabeledSession + orderedUnlabeledQueue.length
                )
              )}
            />

            {/* RPG Quest Card */}
            <PixelCard variant="hero" padding="md" className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <PixelBadge variant="default" icon="calendar">
                  {formatDateHeading(currentStackTx.occurred_on, todayISO)}
                </PixelBadge>
                <PixelBadge variant="muted">
                  {accountMap.get(currentStackTx.account_id ?? "")?.name ??
                    "Conta"}
                </PixelBadge>
              </div>

              <div
                className="p-3"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <span
                  className="block text-[10px] font-bold uppercase"
                  style={{ color: "var(--fin-text-muted)" }}
                >
                  O banco enviou:
                </span>
                <p className="text-sm font-bold break-words mt-0.5">
                  {currentStackTx.bank_description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-bold uppercase">Valor:</span>
                <span
                  className="font-pixel-heading text-xl font-bold tabular-nums"
                  style={{
                    color:
                      currentStackTx.type === "income"
                        ? "var(--fin-income-color)"
                        : "var(--fin-expense-color)",
                  }}
                >
                  {formatBRL(
                    currentStackTx.type === "expense"
                      ? -currentStackTx.amount_cents
                      : currentStackTx.amount_cents,
                    { hide, showSign: true }
                  )}
                </span>
              </div>
            </PixelCard>

            {/* Legend Input */}
            <PixelInput
              label="Como você quer chamar isso?"
              placeholder="Ex.: Almoço, Mercado, Uber trabalho..."
              value={stackLabel}
              onChange={(e) => setStackLabel(e.target.value)}
              required
            />

            {/* Quick Category Icon Grid */}
            <div className="space-y-1.5">
              <span
                className="block text-xs font-bold uppercase"
                style={{ color: "var(--fin-text)" }}
              >
                Categoria rápida
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {state.categories.slice(0, 12).map((cat) => {
                  const selected = stackCategoryId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        playSfx("click");
                        setStackCategoryId(cat.id);
                      }}
                      className="flex flex-col items-center justify-center gap-1 p-2 min-h-[58px] cursor-pointer pixel-press"
                      style={{
                        backgroundColor: selected
                          ? cat.color
                          : "var(--fin-surface-alt)",
                        color: selected ? "#FFFFFF" : "var(--fin-text)",
                        border: selected
                          ? "3px solid var(--fin-border)"
                          : "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <PixelIcon
                        name={cat.icon}
                        size={16}
                        color={selected ? "#FFFFFF" : cat.color}
                      />
                      <span className="text-[10px] font-bold leading-tight truncate max-w-full">
                        {cat.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Always Label Like This Toggle */}
            <div
              className="p-2.5 space-y-2"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <label className="flex items-center gap-2 cursor-pointer text-xs font-bold">
                <input
                  type="checkbox"
                  checked={stackAlwaysRule}
                  onChange={(e) => setStackAlwaysRule(e.target.checked)}
                  className="w-4 h-4 accent-[var(--fin-primary)]"
                />
                <span>Sempre legendar assim nas próximas importações</span>
              </label>

              {stackAlwaysRule && (
                <PixelInput
                  label="Palavra-chave no extrato"
                  value={stackRulePattern}
                  onChange={(e) => setStackRulePattern(e.target.value)}
                  required
                />
              )}
            </div>

            {/* Stack Controls */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <PixelButton
                type="button"
                variant="secondary"
                onClick={handleSkipStackCard}
                disabled={orderedUnlabeledQueue.length <= 1}
              >
                Pular
              </PixelButton>
              <PixelButton
                type="submit"
                variant="primary"
                icon="sparkle"
                loading={savingStack}
                className="col-span-2"
              >
                Salvar (+2 XP)
              </PixelButton>
            </div>
          </form>
        )}
      </PixelModal>

      {/* Regras Automáticas Modal */}
      <PixelModal
        open={rulesModalOpen}
        onClose={() => setRulesModalOpen(false)}
        title="Regras Automáticas"
        subtitle="Legende lançamentos do banco automaticamente"
        icon="sliders"
      >
        <div className="space-y-4">
          {/* New Rule Form */}
          <form
            onSubmit={handleCreateRule}
            className="p-3 space-y-3"
            style={{
              backgroundColor: "var(--fin-surface-alt)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <p className="text-xs font-bold uppercase flex items-center gap-1.5">
              <PixelIcon name="plus" size={14} />
              <span>Nova Regra</span>
            </p>

            <div className="grid grid-cols-2 gap-2">
              <PixelInput
                label="Texto do banco"
                placeholder="Ex.: IFD*, UBER"
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                required
              />
              <PixelSelect
                label="Correspondência"
                value={ruleMatchType}
                onChange={(e) =>
                  setRuleMatchType(
                    e.target.value as "contains" | "starts_with" | "exact"
                  )
                }
                options={[
                  { value: "contains", label: "Contém" },
                  { value: "starts_with", label: "Começa com" },
                  { value: "exact", label: "Exato" },
                ]}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <PixelInput
                label="Legenda final"
                placeholder="Ex.: iFood, Uber"
                value={ruleTargetLabel}
                onChange={(e) => setRuleTargetLabel(e.target.value)}
                required
              />
              <PixelSelect
                label="Categoria"
                value={ruleCategoryId || state.categories[0]?.id || ""}
                onChange={(e) => setRuleCategoryId(e.target.value)}
                options={state.categories.map((cat) => ({
                  value: cat.id,
                  label: cat.name,
                }))}
              />
            </div>

            <PixelButton
              type="submit"
              variant="primary"
              size="sm"
              icon="check"
              fullWidth
              loading={savingRule}
            >
              Criar Regra Automática
            </PixelButton>
          </form>

          {/* Existing Rules List */}
          <div className="space-y-2">
            <p
              className="text-xs font-bold uppercase"
              style={{ color: "var(--fin-text-muted)" }}
            >
              Regras ativas ({state.labelRules.length})
            </p>

            {state.labelRules.length === 0 ? (
              <p
                className="text-xs py-3 text-center"
                style={{ color: "var(--fin-text-muted)" }}
              >
                Nenhuma regra cadastrada ainda. Crie sua primeira regra acima!
              </p>
            ) : (
              state.labelRules.map((rule) => {
                const cat = rule.category_id
                  ? categoryMap.get(rule.category_id)
                  : undefined;

                return (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 p-2.5"
                    style={{
                      backgroundColor: "var(--fin-surface)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <PixelBadge variant="muted">
                          {MATCH_TYPE_LABELS[rule.match_type]}
                        </PixelBadge>
                        <code className="text-xs font-bold break-all">
                          {rule.match_pattern}
                        </code>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs font-bold flex-wrap">
                        <PixelIcon name="arrow" size={12} />
                        <span>{rule.target_label}</span>
                        {cat && (
                          <PixelBadge variant="default" icon="tag">
                            {cat.name}
                          </PixelBadge>
                        )}
                      </div>
                    </div>

                    <PixelButton
                      size="sm"
                      variant="danger"
                      icon="trash"
                      aria-label={`Excluir regra ${rule.match_pattern}`}
                      onClick={() => void deleteLabelRule(rule.id)}
                      className="shrink-0"
                    />
                  </div>
                );
              })
            )}
          </div>
        </div>
      </PixelModal>
    </div>
  );
}
