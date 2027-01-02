"use client";

import React, { useMemo, useRef, useState } from "react";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import { formatBRL, parseBRLToCents } from "@/lib/domain/money";
import {
  applyLabelRules,
  parseCSV,
  parseOFX,
  type ParsedBankTransaction,
} from "@/lib/domain/ofx-csv";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { PixelModal } from "@/components/pixel/PixelModal";
import { PixelInput, PixelSelect } from "@/components/pixel/PixelInput";
import type { Account, AccountType, BankConnection } from "@/types/finance";

const BRAZILIAN_BANKS: ReadonlyArray<{ name: string; color: string }> = [
  { name: "Nubank", color: "#8B5CF6" },
  { name: "Banco Inter", color: "#F97316" },
  { name: "Itaú", color: "#EA580C" },
  { name: "Bradesco", color: "#DC2626" },
  { name: "Santander", color: "#B91C1C" },
  { name: "C6 Bank", color: "#1F2937" },
  { name: "BTG Pactual", color: "#1D4ED8" },
  { name: "Mercado Pago", color: "#0284C7" },
  { name: "Banco do Brasil", color: "#EAB308" },
  { name: "Caixa Econômica", color: "#2563EB" },
  { name: "XP Investimentos", color: "#111827" },
  { name: "PicPay", color: "#16A34A" },
];

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: "Conta Corrente",
  savings: "Poupança",
  investment: "Investimentos / Caixinha",
  cash: "Carteira / Dinheiro",
  credit_card: "Cartão de Crédito",
};

const ACCOUNT_TYPE_ICONS: Record<AccountType, PixelIconName> = {
  checking: "bank",
  savings: "chest",
  investment: "gem",
  cash: "wallet",
  credit_card: "card",
};

const ACCOUNT_COLORS = [
  "#8B5CF6",
  "#F97316",
  "#15803D",
  "#0284C7",
  "#EC4899",
  "#EAB308",
  "#DC2626",
  "#111827",
  "#6366F1",
  "#14B8A6",
];

const ACCOUNT_SPRITE_OPTIONS: ReadonlyArray<{ value: PixelIconName; label: string }> = [
  { value: "bank", label: "Banco" },
  { value: "chest", label: "Baú" },
  { value: "wallet", label: "Carteira" },
  { value: "coin", label: "Moeda" },
  { value: "gem", label: "Gema" },
  { value: "shield", label: "Escudo" },
];

function formatSyncTime(iso: string | null): string {
  if (!iso) return "Nunca sincronizado";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "Recente";
  }
}

function getConnectionStatusBadge(status: BankConnection["status"]): {
  label: string;
  variant: "income" | "warning" | "expense" | "muted";
} {
  switch (status) {
    case "connected":
      return { label: "Conectado", variant: "income" };
    case "syncing":
      return { label: "Sincronizando", variant: "warning" };
    case "consent_expiring":
      return { label: "Consentimento expirando", variant: "warning" };
    case "error":
      return { label: "Erro de conexão", variant: "expense" };
    case "disconnected":
    default:
      return { label: "Desconectado", variant: "muted" };
  }
}

function getProviderLabel(provider: BankConnection["provider"]): string {
  switch (provider) {
    case "meupluggy":
      return "MeuPluggy";
    case "pluggy":
      return "Pluggy";
    case "sandbox":
      return "Sandbox Grátis";
    default:
      return "Manual";
  }
}

export default function BancosPage() {
  const {
    state,
    lastSyncDiagnostics,
    addBankConnection,
    syncBankConnection,
    syncAllBankConnections,
    disconnectBank,
    updateBankColor,
    addAccount,
    updateAccountVisual,
    deleteAccount,
    cleanupZeroPlaceholderAccounts,
    importBankTransactions,
    pushToast,
  } = useFinance();
  const { playSfx } = useTheme();

  const hide = state.profile.privacy_mode;
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Per-user Pluggy Passport credentials (encrypted AES-256-GCM in Supabase, zero code for end users!)
  const [credsStatus, setCredsStatus] = useState<{
    loaded: boolean;
    hasPersonalCredentials: boolean;
    hasGlobalServerPluggy: boolean;
    clientIdMasked: string | null;
  }>({
    loaded: false,
    hasPersonalCredentials: false,
    hasGlobalServerPluggy: false,
    clientIdMasked: null,
  });
  const [credsModalOpen, setCredsModalOpen] = useState(false);
  const [inputClientId, setInputClientId] = useState("");
  const [inputClientSecret, setInputClientSecret] = useState("");
  const [savingCreds, setSavingCreds] = useState(false);
  const [credsError, setCredsError] = useState("");

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/open-finance/credentials");
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          hasPersonalCredentials?: boolean;
          hasGlobalServerPluggy?: boolean;
          clientIdMasked?: string | null;
        };
        if (active) {
          setCredsStatus({
            loaded: true,
            hasPersonalCredentials: Boolean(data.hasPersonalCredentials),
            hasGlobalServerPluggy: Boolean(data.hasGlobalServerPluggy),
            clientIdMasked: data.clientIdMasked ?? null,
          });
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, [state.userId]);

  const handleSavePersonalCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredsError("");
    if (!inputClientId.trim() || !inputClientSecret.trim()) {
      setCredsError("Preencha o Client ID e o Client Secret.");
      return;
    }
    setSavingCreds(true);
    try {
      const res = await fetch("/api/open-finance/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: inputClientId.trim(),
          clientSecret: inputClientSecret.trim(),
        }),
      });
      const data = (await res.json()) as {
        saved?: boolean;
        clientIdMasked?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setCredsError(data.error ?? "Erro ao validar chaves na Pluggy.");
        playSfx("error");
        return;
      }
      setCredsStatus((prev) => ({
        ...prev,
        loaded: true,
        hasPersonalCredentials: true,
        clientIdMasked: data.clientIdMasked ?? "••••",
      }));
      setInputClientId("");
      setInputClientSecret("");
      setCredsModalOpen(false);
      playSfx("chest");
      pushToast({
        message: data.message ?? "Pluggy Passport conectado à sua conta!",
        variant: "chest",
      });
    } catch {
      setCredsError("Falha de rede ao salvar credenciais.");
    } finally {
      setSavingCreds(false);
    }
  };

  const handleRemovePersonalCreds = async () => {
    const res = await fetch("/api/open-finance/credentials", { method: "DELETE" });
    if (res.ok) {
      setCredsStatus((prev) => ({
        ...prev,
        hasPersonalCredentials: false,
        clientIdMasked: null,
      }));
      pushToast({ message: "Chaves Pluggy removidas da sua conta.", variant: "info" });
    }
  };

  // Pluggy status check
  const [pluggyStatus, setPluggyStatus] = useState<{
    checked: boolean;
    loading: boolean;
    mode?: "sandbox" | "pluggy";
    message?: string;
  }>({ checked: false, loading: false });

  // Bank syncing state
  const [syncingIds, setSyncingIds] = useState<Record<string, boolean>>({});
  const [syncingAll, setSyncingAll] = useState(false);
  const [cleaningZeroAccounts, setCleaningZeroAccounts] = useState(false);

  // Real-time mobile capture webhook token (Apple Pay iOS Shortcuts & Android MacroDroid)
  const [webhookOrigin, setWebhookOrigin] = useState("");
  const [webhookStatus, setWebhookStatus] = useState<{
    loaded: boolean;
    authenticated: boolean;
    hasToken: boolean;
    tokenPrefix: string | null;
    lastUsedAt: string | null;
  }>({
    loaded: false,
    authenticated: true,
    hasToken: false,
    tokenPrefix: null,
    lastUsedAt: null,
  });
  const [freshWebhookToken, setFreshWebhookToken] = useState<string | null>(null);
  const [generatingWebhook, setGeneratingWebhook] = useState(false);
  const [revokingWebhook, setRevokingWebhook] = useState(false);
  const [webhookError, setWebhookError] = useState("");
  const [copiedWebhookField, setCopiedWebhookField] = useState<"token" | "url" | null>(null);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setWebhookOrigin(window.location.origin);
    }
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/webhooks/token");
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          authenticated?: boolean;
          hasToken?: boolean;
          tokenPrefix?: string | null;
          lastUsedAt?: string | null;
        };
        if (active) {
          setWebhookStatus({
            loaded: true,
            authenticated: data.authenticated !== false,
            hasToken: Boolean(data.hasToken),
            tokenPrefix: data.tokenPrefix ?? null,
            lastUsedAt: data.lastUsedAt ?? null,
          });
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, [state.userId]);

  const mobileCaptureUrl = webhookOrigin
    ? `${webhookOrigin}/api/webhooks/mobile-capture`
    : "/api/webhooks/mobile-capture";

  const handleGenerateWebhookToken = async () => {
    setWebhookError("");
    setGeneratingWebhook(true);
    try {
      const res = await fetch("/api/webhooks/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defaultAccountId: state.accounts[0]?.id ?? null }),
      });
      const data = (await res.json()) as {
        token?: string;
        tokenPrefix?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setWebhookError(data.error ?? "Não foi possível gerar o token agora.");
        playSfx("error");
        return;
      }
      setFreshWebhookToken(data.token);
      setWebhookStatus((prev) => ({
        ...prev,
        loaded: true,
        authenticated: true,
        hasToken: true,
        tokenPrefix: data.tokenPrefix ?? null,
      }));
      playSfx("chest");
      pushToast({
        message: data.message ?? "Token pessoal gerado! Copie agora.",
        variant: "chest",
      });
    } catch {
      setWebhookError("Falha de rede ao gerar token pessoal.");
      playSfx("error");
    } finally {
      setGeneratingWebhook(false);
    }
  };

  const handleRevokeWebhookToken = async () => {
    setWebhookError("");
    setRevokingWebhook(true);
    try {
      const res = await fetch("/api/webhooks/token", { method: "DELETE" });
      if (!res.ok) {
        setWebhookError("Não foi possível revogar o token.");
        playSfx("error");
        return;
      }
      setFreshWebhookToken(null);
      setWebhookStatus((prev) => ({
        ...prev,
        hasToken: false,
        tokenPrefix: null,
        lastUsedAt: null,
      }));
      playSfx("click");
      pushToast({ message: "Token de captura revogado com sucesso.", variant: "info" });
    } catch {
      setWebhookError("Falha de rede ao revogar token.");
    } finally {
      setRevokingWebhook(false);
    }
  };

  const handleCopyWebhookValue = async (field: "token" | "url", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedWebhookField(field);
      playSfx("coin");
      pushToast({
        message: field === "token" ? "Token copiado!" : "URL do Webhook copiada!",
        variant: "success",
      });
      setTimeout(() => {
        setCopiedWebhookField((curr) => (curr === field ? null : curr));
      }, 2400);
    } catch {
      pushToast({ message: "Copie manualmente no campo exibido.", variant: "warning" });
    }
  };

  // Connect bank modal
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [selectedBank, setSelectedBank] = useState("Nubank");
  const [customBankName, setCustomBankName] = useState("");
  const [providerMode, setProviderMode] = useState<"sandbox" | "meupluggy">("sandbox");
  const [pluggyItemId, setPluggyItemId] = useState("");
  const [connectingBank, setConnectingBank] = useState(false);

  // Manual account modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accName, setAccName] = useState("");
  const [accInstitution, setAccInstitution] = useState("");
  const [accType, setAccType] = useState<AccountType>("checking");
  const [accBalanceStr, setAccBalanceStr] = useState("");
  const [accColor, setAccColor] = useState("#8B5CF6");

  // Customize connected bank modal
  const [editingBank, setEditingBank] = useState<BankConnection | null>(null);
  const [editBankName, setEditBankName] = useState("");
  const [editBankColor, setEditBankColor] = useState("#6366F1");
  const [savingBankEdit, setSavingBankEdit] = useState(false);

  // Customize account visual modal
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccColor, setEditAccColor] = useState("#8B5CF6");
  const [editAccSprite, setEditAccSprite] = useState<PixelIconName>("bank");
  const [savingAccountEdit, setSavingAccountEdit] = useState(false);

  // OFX/CSV Importer state
  const [importAccountId, setImportAccountId] = useState<string>(
    state.accounts[0]?.id ?? ""
  );
  const [importFileName, setImportFileName] = useState<string>("");
  const [parsedTxs, setParsedTxs] = useState<ParsedBankTransaction[]>([]);
  const [importError, setImportError] = useState<string>("");
  const [importingFile, setImportingFile] = useState(false);

  const effectiveImportAccountId =
    importAccountId && state.accounts.some((a) => a.id === importAccountId)
      ? importAccountId
      : (state.accounts[0]?.id ?? "");

  const totalNetWorthCents = useMemo(
    () => state.accounts.reduce((sum, acc) => sum + acc.balance_cents, 0),
    [state.accounts]
  );

  const hasZeroOrDuplicateAccounts = useMemo(() => {
    const seenKeys = new Set<string>();
    for (const acc of state.accounts) {
      if (acc.balance_cents === 0) return true;
      const key = `${acc.institution_name.trim().toLowerCase()}::${acc.name.trim().toLowerCase()}`;
      if (seenKeys.has(key)) return true;
      seenKeys.add(key);
    }
    return false;
  }, [state.accounts]);

  const handleCleanupZeroAccounts = async () => {
    setCleaningZeroAccounts(true);
    try {
      await cleanupZeroPlaceholderAccounts();
    } finally {
      setCleaningZeroAccounts(false);
    }
  };

  const activeRules = useMemo(
    () =>
      state.labelRules.map((r) => ({
        matchPattern: r.match_pattern,
        matchType: r.match_type,
        targetLabel: r.target_label,
        categoryId: r.category_id,
        isActive: r.is_active,
      })),
    [state.labelRules]
  );

  const categoryMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );

  const handleCheckPluggy = async () => {
    setPluggyStatus({ checked: false, loading: true });
    try {
      const res = await fetch("/api/open-finance/connect-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        mode?: "sandbox" | "pluggy";
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setPluggyStatus({
          checked: true,
          loading: false,
          mode: "sandbox",
          message: data.error ?? "Não foi possível validar o MeuPluggy agora.",
        });
        return;
      }
      setPluggyStatus({
        checked: true,
        loading: false,
        mode: data.mode ?? "sandbox",
        message:
          data.mode === "pluggy"
            ? "Pluggy / MeuPluggy configurado e pronto para conectar bancos reais!"
            : (data.message ??
              "Chaves PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET ainda não configuradas."),
      });
    } catch {
      setPluggyStatus({
        checked: true,
        loading: false,
        mode: "sandbox",
        message: "Erro ao consultar /api/open-finance/connect-token.",
      });
    }
  };

  const handleSyncBank = async (connectionId: string) => {
    setSyncingIds((prev) => ({ ...prev, [connectionId]: true }));
    try {
      await syncBankConnection(connectionId);
    } finally {
      setSyncingIds((prev) => ({ ...prev, [connectionId]: false }));
    }
  };

  const handleSyncAllBanks = async () => {
    setSyncingAll(true);
    try {
      await syncAllBankConnections();
    } finally {
      setSyncingAll(false);
    }
  };

  const handleConnectBank = async (e: React.FormEvent) => {
    e.preventDefault();
    const institution = (customBankName.trim() || selectedBank).trim();
    if (!institution) return;

    setConnectingBank(true);
    try {
      const conn = await addBankConnection({
        provider: providerMode,
        institution_name: institution,
        external_item_id:
          providerMode === "meupluggy" && pluggyItemId.trim()
            ? pluggyItemId.trim()
            : null,
      });
      setConnectModalOpen(false);
      setCustomBankName("");
      setPluggyItemId("");
      // Immediately sync the newly connected bank (all accounts/cards at once)
      void syncBankConnection(conn.id);
    } finally {
      setConnectingBank(false);
    }
  };

  const handleAddManualAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    const balanceCents = parseBRLToCents(accBalanceStr);

    await addAccount({
      bank_connection_id: null,
      external_account_id: null,
      name: accName.trim(),
      institution_name: accInstitution.trim() || "Manual",
      type: accType,
      balance_cents: balanceCents,
      color: accColor,
      sprite: ACCOUNT_TYPE_ICONS[accType],
    });

    setAccountModalOpen(false);
    setAccName("");
    setAccInstitution("");
    setAccBalanceStr("");
  };

  const getBankActiveColor = (conn: BankConnection): string => {
    const linked =
      state.accounts.find((acc) => acc.bank_connection_id === conn.id) ??
      state.accounts.find(
        (acc) =>
          acc.institution_name.trim().toLowerCase() ===
          conn.institution_name.trim().toLowerCase()
      );
    return linked?.color || "#6366F1";
  };

  const openEditBankModal = (conn: BankConnection) => {
    playSfx("click");
    setEditingBank(conn);
    setEditBankName(conn.institution_name);
    setEditBankColor(getBankActiveColor(conn));
  };

  const handleSaveBankEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBank) return;
    const cleanName = editBankName.trim() || editingBank.institution_name;
    setSavingBankEdit(true);
    try {
      await updateBankColor(editingBank.id, editBankColor, cleanName);
      setEditingBank(null);
    } finally {
      setSavingBankEdit(false);
    }
  };

  const openEditAccountModal = (acc: Account) => {
    playSfx("click");
    setEditingAccount(acc);
    setEditAccName(acc.name);
    setEditAccColor(acc.color || "#6366F1");
    const validSprite = ACCOUNT_SPRITE_OPTIONS.some((opt) => opt.value === acc.sprite)
      ? (acc.sprite as PixelIconName)
      : ACCOUNT_TYPE_ICONS[acc.type];
    setEditAccSprite(validSprite);
  };

  const handleSaveAccountEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    const cleanName = editAccName.trim();
    if (!cleanName) return;
    setSavingAccountEdit(true);
    try {
      await updateAccountVisual(editingAccount.id, {
        name: cleanName,
        color: editAccColor,
        sprite: editAccSprite,
      });
      setEditingAccount(null);
    } finally {
      setSavingAccountEdit(false);
    }
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setImportError("");
    setImportFileName(file.name);
    try {
      const content = await file.text();
      const lowerName = file.name.toLowerCase();
      const parsed =
        lowerName.endsWith(".ofx") || content.includes("<OFX>") || content.includes("<STMTTRN>")
          ? parseOFX(content)
          : parseCSV(content);

      if (parsed.length === 0) {
        setParsedTxs([]);
        setImportError(
          "Nenhuma transação encontrada neste arquivo. Verifique se é um extrato OFX ou CSV com colunas Data e Valor."
        );
        playSfx("error");
        return;
      }

      setParsedTxs(parsed);
      playSfx("coin");
    } catch {
      setParsedTxs([]);
      setImportError("Não foi possível ler o arquivo selecionado.");
      playSfx("error");
    }
  };

  const handleConfirmImport = async () => {
    if (!effectiveImportAccountId) {
      pushToast({
        message: "Crie ou selecione uma conta antes de importar o extrato.",
        variant: "warning",
      });
      return;
    }
    if (parsedTxs.length === 0) return;

    setImportingFile(true);
    try {
      await importBankTransactions(
        effectiveImportAccountId,
        parsedTxs.map((tx) => ({
          externalId: tx.externalId,
          description: tx.bankDescription,
          amountCents: Math.abs(tx.amountCents),
          type: tx.type,
          occurredOn: tx.occurredOn,
        })),
        "ofx_csv"
      );
      setParsedTxs([]);
      setImportFileName("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } finally {
      setImportingFile(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Page Title */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="font-pixel-heading text-xl sm:text-2xl font-bold leading-tight">
            Bancos & Open Finance
          </h1>
          <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
            Conecte quantos bancos quiser, sincronize transações ou importe extratos OFX/CSV de graça.
          </p>
        </div>
        <PixelButton
          size="sm"
          variant="primary"
          icon="plus"
          onClick={() => setConnectModalOpen(true)}
        >
          Banco
        </PixelButton>
      </div>

      {/* Zero-Cost Open Finance Banner */}
      <PixelCard variant="hero" padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <PixelIcon name="bank" size={20} />
            <h2 className="font-pixel-heading text-sm sm:text-base font-bold">
              Open Finance Custo Zero — 3 Formas Gratuitas
            </h2>
          </div>
          <PixelBadge variant="income" icon="check">
            100% Grátis
          </PixelBadge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div
            className="p-2.5 space-y-1"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="font-bold flex items-center gap-1.5">
              <PixelIcon name="sparkle" size={14} />
              <span>1. Sandbox Agora</span>
            </div>
            <p className="text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
              Conecte bancos simulados (Nubank, Inter, Itaú, C6, BTG...) para testar sync e regras automáticas na hora.
            </p>
          </div>

          <div
            className="p-2.5 space-y-1"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="font-bold flex items-center gap-1.5">
              <PixelIcon name="shield" size={14} />
              <span>2. MeuPluggy Pessoal</span>
            </div>
            <p className="text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
              Conecte seus bancos reais grátis via Open Finance Brasil configurando suas chaves pessoais do MeuPluggy.
            </p>
          </div>

          <div
            className="p-2.5 space-y-1"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="font-bold flex items-center gap-1.5">
              <PixelIcon name="upload" size={14} />
              <span>3. Extrato OFX / CSV</span>
            </div>
            <p className="text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
              Baixe o extrato de qualquer banco brasileiro e importe localmente com detecção automática de regras.
            </p>
          </div>
        </div>

        {/* Per-User Pluggy Passport Configuration (No code, no .env for end users!) */}
        <div
          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
          style={{
            backgroundColor: "var(--fin-surface)",
            border: "2px solid var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <PixelIcon name="shield" size={14} />
              <span className="font-bold">Seu Pluggy Passport (Grátis — até 5 bancos)</span>
              {credsStatus.hasPersonalCredentials ? (
                <PixelBadge variant="income" icon="check">
                  Ativo ({credsStatus.clientIdMasked})
                </PixelBadge>
              ) : null}
            </div>
            <p className="text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
              {credsStatus.hasPersonalCredentials
                ? "Suas chaves estão criptografadas (AES-256) na sua conta. Basta adicionar o Item ID de cada banco abaixo e sincronizar!"
                : "Cada pessoa conecta os próprios bancos grátis pelo celular: crie conta em passport.pluggy.ai e cole suas chaves aqui (sem mexer em código)."}
            </p>
            {pluggyStatus.checked && pluggyStatus.message ? (
              <p className="text-[11px] font-semibold" style={{ color: "var(--fin-accent)" }}>
                {pluggyStatus.message}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <PixelButton
              size="sm"
              variant="primary"
              icon="lock"
              onClick={() => {
                setCredsError("");
                setCredsModalOpen(true);
              }}
            >
              {credsStatus.hasPersonalCredentials ? "Trocar Chaves" : "Configurar Agora"}
            </PixelButton>
            {credsStatus.hasPersonalCredentials ? (
              <PixelButton
                size="sm"
                variant="ghost"
                icon="trash"
                aria-label="Remover chaves Pluggy"
                onClick={() => void handleRemovePersonalCreds()}
              />
            ) : (
              <PixelButton
                size="sm"
                variant="secondary"
                icon="refresh"
                loading={pluggyStatus.loading}
                onClick={() => void handleCheckPluggy()}
              >
                Status
              </PixelButton>
            )}
          </div>
        </div>
      </PixelCard>

      {/* Bancos Conectados */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PixelIcon name="refresh" size={18} />
            <h2 className="font-pixel-heading text-base font-bold">
              Bancos Conectados ({state.bankConnections.length})
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 justify-end">
            {state.bankConnections.length > 0 && (
              <PixelButton
                size="sm"
                variant="secondary"
                icon="refresh"
                loading={syncingAll}
                onClick={() => void handleSyncAllBanks()}
              >
                Sincronizar Todos (6 meses)
              </PixelButton>
            )}
            <PixelButton
              size="sm"
              variant="primary"
              icon="plus"
              onClick={() => setConnectModalOpen(true)}
            >
              Conectar Novo
            </PixelButton>
          </div>
        </div>

        <p className="text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
          Ao sincronizar, o FINANCEE solicita atualização imediata ao banco e puxa até 6 meses de extrato + compras individuais dos cartões. Compras feitas há poucos minutos podem levar alguns instantes para o banco liberar no Open Finance.
        </p>

        {state.bankConnections.length === 0 ? (
          <div
            className="p-4 text-center space-y-2"
            style={{
              backgroundColor: "var(--fin-surface-alt)",
              border: "2px dashed var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <p className="text-xs font-bold">Nenhum banco conectado ainda.</p>
            <p className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
              Conecte bancos no modo Sandbox gratuito ou via MeuPluggy para sincronizar movimentações.
            </p>
            <PixelButton
              size="sm"
              variant="primary"
              icon="bank"
              onClick={() => setConnectModalOpen(true)}
            >
              Conectar primeiro banco
            </PixelButton>
          </div>
        ) : (
          <div className="space-y-2.5">
            {state.bankConnections.map((conn) => {
              const statusInfo = getConnectionStatusBadge(conn.status);
              const isSyncing = Boolean(syncingIds[conn.id]);
              const diag = lastSyncDiagnostics[conn.id];
              const bankColor = getBankActiveColor(conn);
              return (
                <div
                  key={conn.id}
                  className="p-3 space-y-2.5 relative overflow-hidden"
                  style={{
                    backgroundColor: "var(--fin-surface-alt)",
                    border: "2px solid var(--fin-border)",
                    borderLeftWidth: "6px",
                    borderLeftColor: bankColor,
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className="w-9 h-9 flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          backgroundColor: bankColor,
                          color: "#FFFFFF",
                          border: "2px solid var(--fin-border)",
                          borderRadius: "var(--fin-border-radius)",
                        }}
                      >
                        <PixelIcon name="bank" size={16} color="#FFFFFF" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm truncate">
                            {conn.institution_name}
                          </span>
                          <PixelBadge variant={statusInfo.variant}>
                            {statusInfo.label}
                          </PixelBadge>
                        </div>
                        <div
                          className="text-[11px] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5"
                          style={{ color: "var(--fin-text-muted)" }}
                        >
                          <span>Via {getProviderLabel(conn.provider)}</span>
                          <span>•</span>
                          <span>Última sync: {formatSyncTime(conn.last_synced_at)}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {diag ? (
                    <div
                      className="p-2.5 text-[11px] space-y-1"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      <div className="font-bold flex items-center justify-between gap-2 flex-wrap">
                        <span>Diagnóstico Pluggy</span>
                        <span>
                          Status: {diag.itemStatus ?? "?"} ({diag.executionStatus ?? "?"})
                        </span>
                      </div>
                      <div style={{ color: "var(--fin-text-muted)" }}>
                        Contas: <strong>{diag.accountsFound ?? 0}</strong> • Transações retornadas:{" "}
                        <strong>{diag.transactionsFetched ?? 0}</strong> (Cartão:{" "}
                        <strong>{diag.creditCardTransactionsFetched ?? 0}</strong>)
                      </div>
                      {diag.products && diag.products.length > 0 ? (
                        <div style={{ color: "var(--fin-text-muted)" }}>
                          Permissões ativas: {diag.products.join(", ")}
                        </div>
                      ) : null}
                      {diag.perAccount && diag.perAccount.length > 0 ? (
                        <div className="space-y-0.5 pt-1">
                          {diag.perAccount.map((pa, idx) => (
                            <div
                              key={`${pa.accountName}-${idx}`}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="truncate">
                                {pa.accountName} ({pa.accountType})
                              </span>
                              <span className="shrink-0 font-mono">
                                {pa.txCount} txs [{pa.endpointUsed}]
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                      {diag.txErrors && diag.txErrors.length > 0 ? (
                        <div
                          className="font-bold pt-1"
                          style={{ color: "var(--fin-expense-color)" }}
                        >
                          Erro Pluggy: {diag.txErrors[0]}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {conn.error_message ? (
                    <p
                      className="text-[11px] font-bold p-2"
                      style={{
                        backgroundColor: "var(--fin-surface)",
                        border: "2px solid var(--fin-danger, #DC2626)",
                        borderRadius: "var(--fin-border-radius)",
                        color: "var(--fin-danger, #DC2626)",
                      }}
                    >
                      {conn.error_message}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    <PixelButton
                      size="sm"
                      variant="primary"
                      icon="refresh"
                      loading={isSyncing}
                      onClick={() => void handleSyncBank(conn.id)}
                    >
                      Sincronizar agora
                    </PixelButton>
                    <PixelButton
                      size="sm"
                      variant="secondary"
                      icon="palette"
                      onClick={() => openEditBankModal(conn)}
                    >
                      Personalizar
                    </PixelButton>
                    <PixelButton
                      size="sm"
                      variant="secondary"
                      icon="x"
                      onClick={() => void disconnectBank(conn.id)}
                    >
                      Desconectar
                    </PixelButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PixelCard>

      {/* Importador OFX / CSV */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PixelIcon name="upload" size={18} />
            <h2 className="font-pixel-heading text-base font-bold">
              Importar Extrato OFX ou CSV
            </h2>
          </div>
          <PixelBadge variant="accent">Local & Grátis</PixelBadge>
        </div>

        <p className="text-xs" style={{ color: "var(--fin-text-muted)" }}>
          Funciona com extratos de Nubank, Inter, Itaú, Bradesco, Santander, C6, BTG e qualquer banco. Suas regras de legenda são aplicadas automaticamente.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <PixelSelect
            label="Conta de Destino"
            value={effectiveImportAccountId}
            onChange={(e) => setImportAccountId(e.target.value)}
            options={
              state.accounts.length > 0
                ? state.accounts.map((acc) => ({
                    value: acc.id,
                    label: `${acc.name} (${acc.institution_name})`,
                  }))
                : [{ value: "", label: "Crie uma conta abaixo primeiro" }]
            }
          />

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".ofx,.csv,text/csv,application/x-ofx"
              onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
              className="hidden"
              id="ofx-csv-file-input"
            />
            <PixelButton
              fullWidth
              variant="secondary"
              icon="upload"
              onClick={() => fileInputRef.current?.click()}
            >
              {importFileName ? `Trocar (${importFileName})` : "Escolher arquivo .OFX / .CSV"}
            </PixelButton>
          </div>
        </div>

        {importError ? (
          <div
            role="alert"
            className="p-2.5 text-xs font-bold flex items-center gap-2"
            style={{
              backgroundColor:
                "color-mix(in srgb, var(--fin-expense-color) 14%, var(--fin-surface))",
              border: "2px solid var(--fin-expense-color)",
              borderRadius: "var(--fin-border-radius)",
              color: "var(--fin-expense-color)",
            }}
          >
            <PixelIcon name="alert" size={16} className="shrink-0" />
            <span>{importError}</span>
          </div>
        ) : null}

        {parsedTxs.length > 0 ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <PixelBadge variant="income" icon="check" size="md">
                {parsedTxs.length} transações lidas de {importFileName}
              </PixelBadge>
              <PixelButton
                size="sm"
                variant="ghost"
                icon="x"
                onClick={() => {
                  setParsedTxs([]);
                  setImportFileName("");
                }}
              >
                Limpar
              </PixelButton>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
              {parsedTxs.slice(0, 20).map((tx) => {
                const matched = applyLabelRules(tx.bankDescription, activeRules);
                const cat = matched?.categoryId ? categoryMap.get(matched.categoryId) : null;
                return (
                  <div
                    key={tx.externalId}
                    className="p-2 flex items-center justify-between gap-2 text-xs"
                    style={{
                      backgroundColor: "var(--fin-surface-alt)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">
                        {matched ? matched.userLabel : tx.bankDescription}
                      </div>
                      <div
                        className="text-[10px] flex items-center gap-1.5 flex-wrap"
                        style={{ color: "var(--fin-text-muted)" }}
                      >
                        <span>{tx.occurredOn}</span>
                        {matched ? (
                          <PixelBadge variant="accent">Regra: {cat?.name ?? "Auto"}</PixelBadge>
                        ) : (
                          <span>Sem regra (vai para pilha)</span>
                        )}
                      </div>
                    </div>
                    <span
                      className="font-bold tabular-nums shrink-0"
                      style={{
                        color:
                          tx.type === "income"
                            ? "var(--fin-income-color)"
                            : "var(--fin-expense-color)",
                      }}
                    >
                      {formatBRL(tx.type === "income" ? Math.abs(tx.amountCents) : -Math.abs(tx.amountCents), {
                        hide,
                        showSign: true,
                      })}
                    </span>
                  </div>
                );
              })}
              {parsedTxs.length > 20 ? (
                <p className="text-[11px] text-center font-semibold" style={{ color: "var(--fin-text-muted)" }}>
                  + {parsedTxs.length - 20} transações adicionais prontas para importação
                </p>
              ) : null}
            </div>

            <PixelButton
              fullWidth
              variant="primary"
              icon="check"
              loading={importingFile}
              onClick={() => void handleConfirmImport()}
            >
              Importar {parsedTxs.length} transações agora
            </PixelButton>
          </div>
        ) : null}
      </PixelCard>

      {/* Minhas Contas & Patrimônio */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PixelIcon name="chest" size={18} />
            <h2 className="font-pixel-heading text-base font-bold">
              Minhas Contas & Patrimônio
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {hasZeroOrDuplicateAccounts ? (
              <PixelButton
                size="sm"
                variant="ghost"
                icon="trash"
                loading={cleaningZeroAccounts}
                onClick={() => void handleCleanupZeroAccounts()}
              >
                Limpar zeradas
              </PixelButton>
            ) : null}
            <PixelButton
              size="sm"
              variant="secondary"
              icon="plus"
              onClick={() => setAccountModalOpen(true)}
            >
              Conta Manual
            </PixelButton>
          </div>
        </div>

        {/* Total Net Worth Summary */}
        <div
          className="p-3 flex items-center justify-between gap-2"
          style={{
            backgroundColor: "var(--fin-surface-alt)",
            border: "2px solid var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          <div>
            <div className="text-[11px] font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
              Patrimônio Total em Contas
            </div>
            <div className="font-pixel-heading text-xl font-bold tabular-nums mt-0.5">
              {formatBRL(totalNetWorthCents, { hide })}
            </div>
          </div>
          <PixelBadge variant="default" icon="wallet" size="md">
            {state.accounts.length} {state.accounts.length === 1 ? "conta" : "contas"}
          </PixelBadge>
        </div>

        {/* Accounts List */}
        {state.accounts.length === 0 ? (
          <p className="text-xs text-center py-3" style={{ color: "var(--fin-text-muted)" }}>
            Nenhuma conta cadastrada. Adicione uma conta manual ou conecte um banco acima.
          </p>
        ) : (
          <div className="space-y-2">
            {state.accounts.map((acc) => (
              <div
                key={acc.id}
                className="p-3 flex items-center justify-between gap-2.5"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-10 h-10 flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: acc.color,
                      color: "#FFFFFF",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <PixelIcon name={acc.sprite || ACCOUNT_TYPE_ICONS[acc.type]} size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{acc.name}</div>
                    <div className="text-[11px] flex items-center gap-1.5 flex-wrap" style={{ color: "var(--fin-text-muted)" }}>
                      <span>{acc.institution_name}</span>
                      <span>•</span>
                      <span>{ACCOUNT_TYPE_LABELS[acc.type]}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className="font-bold text-xs sm:text-sm tabular-nums"
                    style={{
                      color:
                        acc.balance_cents >= 0
                          ? "var(--fin-income-color)"
                          : "var(--fin-expense-color)",
                    }}
                  >
                    {formatBRL(acc.balance_cents, { hide })}
                  </span>
                  <PixelButton
                    size="sm"
                    variant="secondary"
                    icon="palette"
                    aria-label={`Editar visual da conta ${acc.name}`}
                    onClick={() => openEditAccountModal(acc)}
                  >
                    <span className="hidden sm:inline">Editar</span>
                  </PixelButton>
                  <PixelButton
                    size="sm"
                    variant="ghost"
                    icon="trash"
                    aria-label={`Arquivar conta ${acc.name}`}
                    onClick={() => void deleteAccount(acc.id)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </PixelCard>

      {/* Captura em Tempo Real (Apple Pay iOS & Android — Grátis) */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PixelIcon name="bolt" size={18} />
            <h2 className="font-pixel-heading text-base font-bold leading-tight">
              Captura em Tempo Real (Apple Pay iOS & Android — Grátis)
            </h2>
          </div>
          <PixelBadge variant={webhookStatus.hasToken ? "income" : "accent"} icon={webhookStatus.hasToken ? "check" : "sparkle"}>
            {webhookStatus.hasToken ? "Token Ativo" : "Instantâneo"}
          </PixelBadge>
        </div>

        <p className="text-xs leading-snug" style={{ color: "var(--fin-text-muted)" }}>
          Registre gastos automaticamente segundos após passar o cartão no Apple Pay (Atalhos do iOS) ou receber notificação do banco no Android (MacroDroid), sem depender do atraso do Open Finance.
        </p>

        {/* Status / Token Box */}
        <div
          className="p-3 space-y-2.5"
          style={{
            backgroundColor: "var(--fin-surface-alt)",
            border: "2px solid var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-bold flex items-center gap-1.5 flex-wrap">
                <PixelIcon name="lock" size={14} />
                <span>
                  {webhookStatus.hasToken
                    ? `Token pessoal ativo: ${webhookStatus.tokenPrefix ?? "fin_wh_••••"}`
                    : "Nenhum token pessoal gerado ainda"}
                </span>
              </div>
              <div className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                {webhookStatus.hasToken
                  ? `Último uso: ${formatSyncTime(webhookStatus.lastUsedAt)}`
                  : "Gere um token pessoal seguro para autorizar seu celular."}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <PixelButton
                size="sm"
                variant="primary"
                icon="bolt"
                loading={generatingWebhook}
                onClick={() => void handleGenerateWebhookToken()}
              >
                {webhookStatus.hasToken ? "Gerar Novo Token" : "Gerar Token Pessoal"}
              </PixelButton>
              {webhookStatus.hasToken ? (
                <PixelButton
                  size="sm"
                  variant="danger"
                  icon="trash"
                  loading={revokingWebhook}
                  onClick={() => void handleRevokeWebhookToken()}
                >
                  Revogar Token
                </PixelButton>
              ) : null}
            </div>
          </div>

          {webhookError ? (
            <div
              role="alert"
              className="p-2 text-xs font-bold flex items-center gap-1.5"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--fin-expense-color) 14%, var(--fin-surface))",
                border: "2px solid var(--fin-expense-color)",
                borderRadius: "var(--fin-border-radius)",
                color: "var(--fin-expense-color)",
              }}
            >
              <PixelIcon name="alert" size={14} className="shrink-0" />
              <span>{webhookError}</span>
            </div>
          ) : null}

          {freshWebhookToken ? (
            <div
              className="p-2.5 space-y-2"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--fin-income-color) 12%, var(--fin-surface))",
                border: "2px solid var(--fin-income-color)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <PixelIcon name="shield" size={14} />
                <span>Copie seu token agora — ele aparece apenas uma vez!</span>
              </div>
              <div
                className="p-2 font-mono text-[11px] break-all select-all"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                {freshWebhookToken}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <PixelButton
                  fullWidth
                  size="sm"
                  variant="primary"
                  icon={copiedWebhookField === "token" ? "check" : "share"}
                  onClick={() => void handleCopyWebhookValue("token", freshWebhookToken)}
                >
                  {copiedWebhookField === "token" ? "Token Copiado!" : "Copiar Token"}
                </PixelButton>
                <PixelButton
                  fullWidth
                  size="sm"
                  variant="secondary"
                  icon={copiedWebhookField === "url" ? "check" : "share"}
                  onClick={() => void handleCopyWebhookValue("url", mobileCaptureUrl)}
                >
                  {copiedWebhookField === "url" ? "URL Copiada!" : "Copiar URL do Webhook"}
                </PixelButton>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
              <div
                className="p-2 font-mono text-[11px] break-all flex-1"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                POST {mobileCaptureUrl}
              </div>
              <PixelButton
                size="sm"
                variant="secondary"
                icon={copiedWebhookField === "url" ? "check" : "share"}
                onClick={() => void handleCopyWebhookValue("url", mobileCaptureUrl)}
                className="shrink-0"
              >
                {copiedWebhookField === "url" ? "URL Copiada!" : "Copiar URL do Webhook"}
              </PixelButton>
            </div>
          )}
        </div>

        {/* 3-Step Guide: iOS Apple Pay & Android MacroDroid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div
            className="p-2.5 space-y-1.5"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="font-bold flex items-center gap-1.5">
              <PixelIcon name="card" size={14} />
              <span>Atalhos do iOS (Apple Pay)</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
              <li>Abra o app <strong>Atalhos</strong> &rarr; <strong>Automação</strong> &rarr; <strong>Transação</strong> (Apple Pay) &rarr; Executar Imediatamente.</li>
              <li>Adicione a ação <strong>Obter Conteúdo do URL</strong> com método <strong>POST</strong> para a URL acima.</li>
              <li>No cabeçalho, informe <code>Authorization</code> e no corpo JSON envie <code>valor</code> e <code>estabelecimento</code> do gatilho.</li>
            </ol>
          </div>

          <div
            className="p-2.5 space-y-1.5"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="font-bold flex items-center gap-1.5">
              <PixelIcon name="bolt" size={14} />
              <span>MacroDroid (Android)</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-[11px] leading-snug" style={{ color: "var(--fin-text-muted)" }}>
              <li>Crie uma macro com gatilho <strong>Notificação Recebida</strong> dos apps do seu banco (Nubank, Inter, Itaú...).</li>
              <li>Adicione ação <strong>Solicitação HTTP (POST)</strong> apontando para a URL do Webhook.</li>
              <li>Configure o cabeçalho <code>Authorization</code> e o corpo JSON com valor e estabelecimento da notificação.</li>
            </ol>
          </div>
        </div>

        {/* Exact Header + JSON Payload Reference */}
        <div
          className="p-2.5 space-y-1.5 font-mono text-[11px]"
          style={{
            backgroundColor: "var(--fin-surface-alt)",
            border: "2px dashed var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          <div className="font-sans text-[11px] font-bold">
            Cabeçalho e Corpo JSON esperados:
          </div>
          <div className="break-all">
            Authorization: Bearer {freshWebhookToken ?? "fin_wh_..."}
          </div>
          <pre className="m-0 whitespace-pre-wrap break-all">
{`{ "valor": "45,90", "estabelecimento": "Padaria" }`}
          </pre>
        </div>
      </PixelCard>

      {/* Modal: + Conectar Novo Banco */}
      <PixelModal
        open={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        title="Conectar Novo Banco"
        subtitle="Conecte bancos ilimitados via Sandbox ou MeuPluggy"
        icon="bank"
      >
        <form onSubmit={handleConnectBank} className="space-y-4">
          <div>
            <span className="block text-xs font-bold uppercase mb-1.5">
              Escolha a Instituição
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {BRAZILIAN_BANKS.map((bank) => {
                const isSelected = !customBankName && selectedBank === bank.name;
                return (
                  <button
                    key={bank.name}
                    type="button"
                    onClick={() => {
                      playSfx("click");
                      setSelectedBank(bank.name);
                      setCustomBankName("");
                    }}
                    className="p-2 text-xs font-bold text-left flex items-center gap-2 cursor-pointer pixel-press"
                    style={{
                      backgroundColor: isSelected
                        ? "var(--fin-primary)"
                        : "var(--fin-surface-alt)",
                      color: isSelected ? "var(--fin-primary-text)" : "var(--fin-text)",
                      border: "2px solid var(--fin-border)",
                      borderRadius: "var(--fin-border-radius)",
                    }}
                  >
                    <span
                      className="w-3 h-3 shrink-0"
                      style={{
                        backgroundColor: bank.color,
                        border: "1.5px solid var(--fin-border)",
                      }}
                    />
                    <span className="truncate">{bank.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <PixelInput
            label="Ou digite outro banco / corretora"
            placeholder="Ex: Banco Pan, Rico, PagBank..."
            value={customBankName}
            onChange={(e) => setCustomBankName(e.target.value)}
          />

          <div>
            <span className="block text-xs font-bold uppercase mb-1.5">
              Tipo de Conexão
            </span>
            <div className="grid grid-cols-2 gap-2">
              <PixelButton
                size="sm"
                variant={providerMode === "sandbox" ? "primary" : "secondary"}
                icon="sparkle"
                onClick={() => setProviderMode("sandbox")}
              >
                Sandbox Grátis
              </PixelButton>
              <PixelButton
                size="sm"
                variant={providerMode === "meupluggy" ? "primary" : "secondary"}
                icon="shield"
                onClick={() => setProviderMode("meupluggy")}
              >
                MeuPluggy Real
              </PixelButton>
            </div>
          </div>

          {providerMode === "meupluggy" ? (
            <PixelInput
              label="Pluggy / MeuPluggy Item ID (opcional)"
              placeholder="Ex: 1a2b3c4d-..."
              value={pluggyItemId}
              onChange={(e) => setPluggyItemId(e.target.value)}
              helperText="Cole o Item ID do seu banco conectado no dashboard do MeuPluggy."
            />
          ) : null}

          <PixelButton
            type="submit"
            fullWidth
            variant="primary"
            icon="check"
            loading={connectingBank}
          >
            Conectar {customBankName.trim() || selectedBank}
          </PixelButton>
        </form>
      </PixelModal>

      {/* Modal: + Conta Manual */}
      <PixelModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        title="Nova Conta Manual"
        subtitle="Acompanhe contas, caixinhas ou dinheiro vivo"
        icon="wallet"
      >
        <form onSubmit={handleAddManualAccount} className="space-y-3.5">
          <PixelInput
            label="Nome da Conta"
            placeholder="Ex: Reserva de Emergência"
            value={accName}
            onChange={(e) => setAccName(e.target.value)}
            required
          />

          <PixelInput
            label="Instituição / Banco"
            placeholder="Ex: Nubank, Inter, Carteira..."
            value={accInstitution}
            onChange={(e) => setAccInstitution(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <PixelSelect
              label="Tipo de Conta"
              value={accType}
              onChange={(e) => setAccType(e.target.value as AccountType)}
              options={[
                { value: "checking", label: "Conta Corrente" },
                { value: "savings", label: "Poupança" },
                { value: "investment", label: "Investimentos / Caixinha" },
                { value: "cash", label: "Carteira / Dinheiro" },
              ]}
            />

            <PixelInput
              label="Saldo Inicial (R$)"
              placeholder="Ex: 1.500,00"
              value={accBalanceStr}
              onChange={(e) => setAccBalanceStr(e.target.value)}
              inputMode="decimal"
            />
          </div>

          <div>
            <span className="block text-xs font-bold uppercase mb-1.5">Cor do Ícone</span>
            <div className="flex flex-wrap gap-2">
              {ACCOUNT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setAccColor(hex)}
                  aria-label={`Selecionar cor ${hex}`}
                  className="w-8 h-8 cursor-pointer"
                  style={{
                    backgroundColor: hex,
                    border:
                      accColor === hex
                        ? "3px solid var(--fin-text)"
                        : "2px solid var(--fin-border)",
                    boxShadow: accColor === hex ? "2px 2px 0px var(--fin-border)" : "none",
                    borderRadius: "4px",
                  }}
                />
              ))}
            </div>
          </div>

          <PixelButton type="submit" fullWidth variant="primary" icon="check">
            Salvar Conta
          </PixelButton>
        </form>
      </PixelModal>

      {/* Modal: Personalizar Banco */}
      <PixelModal
        open={Boolean(editingBank)}
        onClose={() => setEditingBank(null)}
        title="Personalizar Banco"
        subtitle="A cor escolhida atualiza todas as contas, cartões e selos no Extrato"
        icon="palette"
      >
        {editingBank && (
          <form onSubmit={(e) => void handleSaveBankEdit(e)} className="space-y-4">
            {/* Live Preview */}
            <div
              className="p-3 flex items-center gap-2.5"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderLeftWidth: "6px",
                borderLeftColor: editBankColor,
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <span
                className="w-9 h-9 flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: editBankColor,
                  color: "#FFFFFF",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name="bank" size={16} color="#FFFFFF" />
              </span>
              <div className="min-w-0">
                <p className="font-bold text-sm truncate">
                  {editBankName.trim() || editingBank.institution_name}
                </p>
                <p className="text-[11px] font-mono" style={{ color: "var(--fin-text-muted)" }}>
                  Cor ativa: {editBankColor.toUpperCase()}
                </p>
              </div>
            </div>

            <PixelInput
              label="Apelido / Nome do banco"
              placeholder="Ex.: Nubank Principal"
              value={editBankName}
              onChange={(e) => setEditBankName(e.target.value)}
              required
            />

            <div className="space-y-2">
              <span className="block text-xs font-bold uppercase tracking-wide">
                Cor do banco
              </span>
              <div className="grid grid-cols-5 gap-2">
                {ACCOUNT_COLORS.map((hex) => {
                  const active = editBankColor.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => {
                        playSfx("click");
                        setEditBankColor(hex);
                      }}
                      aria-label={`Selecionar cor ${hex}`}
                      aria-pressed={active}
                      className="h-9 flex items-center justify-center cursor-pointer pixel-press"
                      style={{
                        backgroundColor: hex,
                        border: active
                          ? "3px solid var(--fin-text)"
                          : "2px solid var(--fin-border)",
                        boxShadow: active ? "0 0 0 2px var(--fin-primary)" : "none",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      {active && <PixelIcon name="check" size={14} color="#FFFFFF" />}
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
                  <span className="font-mono text-[11px] uppercase">
                    {editBankColor}
                  </span>
                  <input
                    type="color"
                    value={editBankColor}
                    onChange={(e) => setEditBankColor(e.target.value)}
                    aria-label="Escolher cor personalizada do banco"
                    className="w-8 h-7 cursor-pointer bg-transparent border-0 p-0"
                  />
                </div>
              </label>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <PixelButton
                type="button"
                variant="ghost"
                onClick={() => setEditingBank(null)}
                className="flex-1"
              >
                Cancelar
              </PixelButton>
              <PixelButton
                type="submit"
                variant="primary"
                icon="check"
                loading={savingBankEdit}
                className="flex-[2]"
              >
                Salvar cor do banco
              </PixelButton>
            </div>
          </form>
        )}
      </PixelModal>

      {/* Modal: Personalizar Conta */}
      <PixelModal
        open={Boolean(editingAccount)}
        onClose={() => setEditingAccount(null)}
        title="Personalizar Conta"
        subtitle="Edite o nome, a cor e o ícone pixel desta conta"
        icon="palette"
      >
        {editingAccount && (
          <form onSubmit={(e) => void handleSaveAccountEdit(e)} className="space-y-4">
            {/* Live Preview */}
            <div
              className="p-3 flex items-center gap-2.5"
              style={{
                backgroundColor: "var(--fin-surface-alt)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <span
                className="w-10 h-10 flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: editAccColor,
                  color: "#FFFFFF",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name={editAccSprite} size={18} color="#FFFFFF" />
              </span>
              <div className="min-w-0">
                <p className="font-bold text-sm truncate">
                  {editAccName.trim() || editingAccount.name}
                </p>
                <p className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                  {editingAccount.institution_name} • {ACCOUNT_TYPE_LABELS[editingAccount.type]}
                </p>
              </div>
            </div>

            <PixelInput
              label="Nome da conta"
              placeholder="Ex.: Conta Corrente Principal"
              value={editAccName}
              onChange={(e) => setEditAccName(e.target.value)}
              required
            />

            <div className="space-y-2">
              <span className="block text-xs font-bold uppercase tracking-wide">
                Cor da conta
              </span>
              <div className="grid grid-cols-5 gap-2">
                {ACCOUNT_COLORS.map((hex) => {
                  const active = editAccColor.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => {
                        playSfx("click");
                        setEditAccColor(hex);
                      }}
                      aria-label={`Selecionar cor ${hex}`}
                      aria-pressed={active}
                      className="h-9 flex items-center justify-center cursor-pointer pixel-press"
                      style={{
                        backgroundColor: hex,
                        border: active
                          ? "3px solid var(--fin-text)"
                          : "2px solid var(--fin-border)",
                        boxShadow: active ? "0 0 0 2px var(--fin-primary)" : "none",
                        borderRadius: "var(--fin-border-radius)",
                      }}
                    >
                      {active && <PixelIcon name="check" size={14} color="#FFFFFF" />}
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
                  <span className="font-mono text-[11px] uppercase">
                    {editAccColor}
                  </span>
                  <input
                    type="color"
                    value={editAccColor}
                    onChange={(e) => setEditAccColor(e.target.value)}
                    aria-label="Escolher cor personalizada da conta"
                    className="w-8 h-7 cursor-pointer bg-transparent border-0 p-0"
                  />
                </div>
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-wide">
                Ícone da conta
              </span>
              <div className="grid grid-cols-3 gap-2">
                {ACCOUNT_SPRITE_OPTIONS.map((opt) => {
                  const active = editAccSprite === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        playSfx("click");
                        setEditAccSprite(opt.value);
                      }}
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

            <div className="flex items-center gap-2 pt-1">
              <PixelButton
                type="button"
                variant="ghost"
                onClick={() => setEditingAccount(null)}
                className="flex-1"
              >
                Cancelar
              </PixelButton>
              <PixelButton
                type="submit"
                variant="primary"
                icon="check"
                loading={savingAccountEdit}
                className="flex-[2]"
              >
                Salvar Conta
              </PixelButton>
            </div>
          </form>
        )}
      </PixelModal>

      {/* Modal: Configurar Pluggy Passport Pessoal (Grátis para cada usuário!) */}
      <PixelModal
        open={credsModalOpen}
        onClose={() => setCredsModalOpen(false)}
        title="Conectar Pluggy Passport"
        subtitle="100% grátis para cada usuário (até 5 bancos reais)"
        icon="shield"
      >
        <div className="space-y-3.5">
          <div
            className="p-3 text-xs space-y-1.5"
            style={{
              backgroundColor: "var(--fin-surface-alt)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <p className="font-bold">Passo a passo pelo celular (2 minutos):</p>
            <ol className="list-decimal list-inside space-y-1 text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
              <li>
                Acesse{" "}
                <a
                  href="https://passport.pluggy.ai"
                  target="_blank"
                  rel="noreferrer"
                  className="underline font-bold"
                  style={{ color: "var(--fin-accent)" }}
                >
                  passport.pluggy.ai
                </a>{" "}
                e conecte seus bancos via Open Finance.
              </li>
              <li>Abra a aba <strong>Acesso via API</strong> no Pluggy Passport.</li>
              <li>Copie seu <strong>Client ID</strong> e <strong>Client Secret</strong> e cole abaixo.</li>
            </ol>
          </div>

          {state.isDemo ? (
            <div
              className="p-3 text-xs font-semibold"
              style={{
                backgroundColor: "color-mix(in srgb, var(--fin-expense-color) 14%, var(--fin-surface))",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              Você está no Modo Demo. Crie ou entre na sua conta real na tela de Login para salvar suas chaves com criptografia.
            </div>
          ) : (
            <form onSubmit={handleSavePersonalCreds} className="space-y-3">
              <PixelInput
                label="Pluggy Client ID"
                placeholder="ex: 1a2b3c4d-..."
                value={inputClientId}
                onChange={(e) => setInputClientId(e.target.value)}
                required
              />
              <PixelInput
                label="Pluggy Client Secret"
                type="password"
                placeholder="Cole seu Client Secret"
                value={inputClientSecret}
                onChange={(e) => setInputClientSecret(e.target.value)}
                required
                helperText="Validado na hora e criptografado com AES-256-GCM no servidor."
              />

              {credsError ? (
                <p
                  role="alert"
                  className="text-xs font-bold"
                  style={{ color: "var(--fin-expense-color)" }}
                >
                  {credsError}
                </p>
              ) : null}

              <PixelButton
                type="submit"
                fullWidth
                variant="primary"
                icon="check"
                loading={savingCreds}
              >
                Validar e Salvar Chaves
              </PixelButton>
            </form>
          )}
        </div>
      </PixelModal>
    </div>
  );
}
