"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import { getCurrentDateISO } from "@/lib/domain/money";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import { PixelInput } from "@/components/pixel/PixelInput";

const FUTURE_AI_PROMPTS: ReadonlyArray<string> = [
  "Quanto gastei com Uber este mês?",
  "Posso comprar um celular em 10x sem atrasar minha loja?",
  "Qual assinatura quase não uso e posso cancelar?",
  "Se eu guardar R$ 300 a mais por mês, quando quito meu chefão de dívida?",
];

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function ConfigPage() {
  const {
    state,
    updateProfile,
    togglePrivacyMode,
    loadSampleData,
    signOut,
    pushToast,
  } = useFinance();
  const { tokens, themeName, setTokens, playSfx } = useTheme();
  const currentLanguageMode = tokens.languageMode ?? "direct";

  const handleLanguageModeChange = (mode: "direct" | "rpg") => {
    setTokens({ ...tokens, languageMode: mode }, themeName);
    playSfx("click");
    pushToast({
      message:
        mode === "direct"
          ? "Modo Português Direto ativado!"
          : "Modo RPG Clássico ativado!",
      variant: "success",
    });
  };

  const [displayNameDraft, setDisplayNameDraft] = useState(state.profile.display_name);
  const [savingName, setSavingName] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setDisplayNameDraft(state.profile.display_name);
  }, [state.profile.display_name]);

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayNameDraft.trim();
    if (!trimmed) {
      pushToast({ message: "Informe um nome de exibição válido.", variant: "warning" });
      return;
    }
    setSavingName(true);
    try {
      await updateProfile({ display_name: trimmed });
      playSfx("coin");
      pushToast({ message: "Nome atualizado com sucesso!", variant: "success" });
    } finally {
      setSavingName(false);
    }
  };

  const handleExportJson = () => {
    const today = getCurrentDateISO();
    const payload = {
      exportedAt: new Date().toISOString(),
      app: "FINANCEE",
      version: "1.0",
      theme: {
        name: themeName,
        tokens,
      },
      data: state,
    };
    triggerFileDownload(
      `financee-dados-${today}.json`,
      JSON.stringify(payload, null, 2),
      "application/json;charset=utf-8"
    );
    playSfx("chest");
    pushToast({ message: "Backup completo (JSON) baixado!", variant: "success" });
  };

  const handleExportCsv = () => {
    const today = getCurrentDateISO();
    const catMap = new Map(state.categories.map((c) => [c.id, c.name]));
    const accMap = new Map(state.accounts.map((a) => [a.id, a.name]));

    const header = [
      "Data",
      "Legenda",
      "Descricao Banco",
      "Categoria",
      "Conta",
      "Tipo",
      "Valor (R$)",
      "Origem",
      "Notas",
    ].join(";");

    const rows = state.transactions.map((tx) => {
      const signedReais =
        (tx.type === "expense" ? -tx.amount_cents : tx.amount_cents) / 100;
      const formattedVal = signedReais.toFixed(2).replace(".", ",");
      const typePt =
        tx.type === "income"
          ? "Entrada"
          : tx.type === "expense"
            ? "Saída"
            : "Transferência";

      return [
        escapeCsvCell(tx.occurred_on),
        escapeCsvCell(tx.user_label ?? ""),
        escapeCsvCell(tx.bank_description),
        escapeCsvCell(tx.category_id ? (catMap.get(tx.category_id) ?? "") : "Sem categoria"),
        escapeCsvCell(tx.account_id ? (accMap.get(tx.account_id) ?? "") : ""),
        escapeCsvCell(typePt),
        escapeCsvCell(formattedVal),
        escapeCsvCell(tx.source),
        escapeCsvCell(tx.notes ?? ""),
      ].join(";");
    });

    // UTF-8 BOM for proper accent rendering in Brazilian Excel
    const csvContent = `\uFEFF${[header, ...rows].join("\r\n")}`;
    triggerFileDownload(
      `financee-extrato-${today}.csv`,
      csvContent,
      "text/csv;charset=utf-8"
    );
    playSfx("coin");
    pushToast({
      message: `Extrato CSV exportado (${state.transactions.length} lançamentos)!`,
      variant: "success",
    });
  };

  const handleLoadSample = async () => {
    setLoadingSample(true);
    try {
      await loadSampleData();
    } finally {
      setLoadingSample(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div>
        <h1 className="font-pixel-heading text-xl sm:text-2xl font-bold leading-tight">
          Configurações & Privacidade
        </h1>
        <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
          Gerencie sua conta, exporte seus dados (LGPD) e acompanhe a chegada da IA Fase 5.
        </p>
      </div>

      {/* Account Card */}
      <PixelCard padding="md" className="space-y-4">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <PixelIcon name="settings" size={18} />
            <div>
              <h2 className="font-pixel-heading text-base font-bold leading-tight">
                Sua Conta
              </h2>
              <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                {state.isDemo
                  ? "Você está usando o Modo Demonstração local"
                  : (state.email ?? "Conta conectada na nuvem")}
              </p>
            </div>
          </div>
          <PixelBadge variant={state.isDemo ? "warning" : "income"} icon={state.isDemo ? "sparkle" : "check"}>
            {state.isDemo ? "Modo Demonstração" : "Supabase Nuvem"}
          </PixelBadge>
        </div>

        {state.isDemo ? (
          <div
            className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            style={{
              backgroundColor: "var(--fin-surface-alt)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="text-xs">
              <div className="font-bold">Quer salvar seus dados na nuvem?</div>
              <p className="text-[11px] mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                Crie sua conta gratuita no Supabase para sincronizar entre celular e computador.
              </p>
            </div>
            <Link href="/login" className="shrink-0">
              <PixelButton size="sm" variant="primary" icon="crown">
                Criar Conta Real
              </PixelButton>
            </Link>
          </div>
        ) : null}

        <form onSubmit={handleSaveDisplayName} className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2 items-end">
            <PixelInput
              label="Nome de Exibição"
              placeholder="Como quer ser chamado?"
              value={displayNameDraft}
              onChange={(e) => setDisplayNameDraft(e.target.value)}
              containerClassName="flex-1"
            />
            <PixelButton
              type="submit"
              variant="primary"
              icon="check"
              loading={savingName}
              className="w-full sm:w-auto shrink-0"
            >
              Salvar Nome
            </PixelButton>
          </div>
        </form>

        <div
          className="pt-3 flex flex-wrap items-center justify-between gap-2"
          style={{ borderTop: "2px dashed var(--fin-border)" }}
        >
          <Link href="/estudio">
            <PixelButton size="sm" variant="secondary" icon="palette">
              Personalizar Aparência
            </PixelButton>
          </Link>
          <PixelButton
            size="sm"
            variant="danger"
            icon="x"
            loading={signingOut}
            onClick={() => void handleSignOut()}
          >
            Sair da Conta
          </PixelButton>
        </div>
      </PixelCard>

      {/* Modo de Linguagem */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <PixelIcon name="scroll" size={18} />
            <div>
              <h2 className="font-pixel-heading text-base font-bold leading-tight">
                Modo de Linguagem
              </h2>
              <p className="text-[11px] mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
                Escolha entre termos financeiros diretos ou o vocabulário RPG clássico.
              </p>
            </div>
          </div>
          <PixelBadge variant="accent">
            {currentLanguageMode === "direct" ? "Português Direto" : "RPG Clássico"}
          </PixelBadge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleLanguageModeChange("direct")}
            className="p-3 text-left space-y-1 cursor-pointer pixel-press"
            style={{
              backgroundColor:
                currentLanguageMode === "direct"
                  ? "var(--fin-primary)"
                  : "var(--fin-surface-alt)",
              color:
                currentLanguageMode === "direct"
                  ? "var(--fin-primary-text)"
                  : "var(--fin-text)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
              boxShadow:
                currentLanguageMode === "direct"
                  ? "2px 2px 0px var(--fin-border)"
                  : "none",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold">Português Direto</span>
              {currentLanguageMode === "direct" ? (
                <PixelIcon name="check" size={14} />
              ) : null}
            </div>
            <p className="text-[11px] leading-snug opacity-90 m-0">
              Termos claros de finanças mantendo 100% do pixel art.
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleLanguageModeChange("rpg")}
            className="p-3 text-left space-y-1 cursor-pointer pixel-press"
            style={{
              backgroundColor:
                currentLanguageMode === "rpg"
                  ? "var(--fin-primary)"
                  : "var(--fin-surface-alt)",
              color:
                currentLanguageMode === "rpg"
                  ? "var(--fin-primary-text)"
                  : "var(--fin-text)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
              boxShadow:
                currentLanguageMode === "rpg"
                  ? "2px 2px 0px var(--fin-border)"
                  : "none",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold">Modo RPG Clássico</span>
              {currentLanguageMode === "rpg" ? (
                <PixelIcon name="check" size={14} />
              ) : null}
            </div>
            <p className="text-[11px] leading-snug opacity-90 m-0">
              Ativa Tesouro, HP/MP, Chefão, Poções e Mochila.
            </p>
          </button>
        </div>
      </PixelCard>

      {/* Privacidade & Dados (LGPD) */}
      <PixelCard padding="md" className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PixelIcon name="shield" size={18} />
            <h2 className="font-pixel-heading text-base font-bold">
              Privacidade & Dados (LGPD)
            </h2>
          </div>
          <PixelBadge variant="income">Seus dados são seus</PixelBadge>
        </div>

        {/* Modo Privado Toggle */}
        <div
          className="p-3 flex items-center justify-between gap-3"
          style={{
            backgroundColor: "var(--fin-surface-alt)",
            border: "2px solid var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          <div className="min-w-0">
            <div className="font-bold text-sm flex items-center gap-1.5">
              <PixelIcon name={state.profile.privacy_mode ? "eye-off" : "eye"} size={15} />
              <span>Modo Privado</span>
            </div>
            <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
              Oculta todos os valores em R$ (exibe R$ •••••) para usar o app em público.
            </p>
          </div>
          <PixelButton
            size="sm"
            variant={state.profile.privacy_mode ? "primary" : "secondary"}
            onClick={() => void togglePrivacyMode()}
            className="shrink-0"
          >
            {state.profile.privacy_mode ? "Ativado" : "Desativado"}
          </PixelButton>
        </div>

        {/* Exportações LGPD */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <PixelButton
            fullWidth
            variant="primary"
            icon="download"
            onClick={handleExportJson}
          >
            Exportar todos os meus dados (JSON)
          </PixelButton>
          <PixelButton
            fullWidth
            variant="secondary"
            icon="receipt"
            onClick={handleExportCsv}
          >
            Exportar Extrato (CSV)
          </PixelButton>
        </div>

        {/* Carregar / Restaurar Dados de Exemplo */}
        <div
          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          style={{
            backgroundColor: "var(--fin-surface)",
            border: "2px dashed var(--fin-border)",
            borderRadius: "var(--fin-border-radius)",
          }}
        >
          <div className="text-xs">
            <div className="font-bold">Dados de Exemplo para Testes</div>
            <p className="text-[11px] mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
              {state.isDemo
                ? "Restaura o cenário completo de demonstração (contas, parcelas, metas e foguinho)."
                : "Carrega contas, cartões e metas de exemplo na sua conta para explorar rapidamente."}
            </p>
          </div>
          <PixelButton
            size="sm"
            variant="accent"
            icon="refresh"
            loading={loadingSample}
            onClick={() => void handleLoadSample()}
            className="shrink-0"
          >
            Carregar / Restaurar Exemplo
          </PixelButton>
        </div>
      </PixelCard>

      {/* Assistente IA & MCP FINANCEE (Fase 5 — Em breve) */}
      <PixelCard variant="hero" padding="md" className="space-y-3.5">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5">
            <span
              className="w-11 h-11 flex items-center justify-center shrink-0"
              style={{
                backgroundColor: "var(--fin-surface)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelIcon name="bot" size={22} />
            </span>
            <div>
              <h2 className="font-pixel-heading text-base font-bold leading-tight">
                Assistente IA & MCP FINANCEE
              </h2>
              <p className="text-xs font-semibold mt-0.5">
                Fase 5 — Em breve (Etapa Final)
              </p>
            </div>
          </div>
          <PixelBadge variant="accent" icon="sparkle" size="md">
            Fase 5
          </PixelBadge>
        </div>

        <p className="text-xs leading-relaxed">
          Conforme planejado, o Assistente de IA ficou reservado para a fase final do projeto para
          garantir que toda a base financeira, cartões, metas e personalização funcionem com
          perfeição primeiro. Quando ativado, ele se conectará via <strong>MCP (Model Context Protocol)</strong>{" "}
          com ferramentas seguras somente-leitura para responder perguntas sobre sua vida financeira.
        </p>

        <div className="flex flex-wrap gap-1.5">
          <PixelBadge variant="default" icon="shield">
            Pronto para MCP Server
          </PixelBadge>
          <PixelBadge variant="default" icon="lock">
            Sem envio sem consentimento
          </PixelBadge>
          <PixelBadge variant="default" icon="chart">
            Simulações de Parcelas & Metas
          </PixelBadge>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wide">
            Exemplos do que você poderá perguntar na Fase 5:
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {FUTURE_AI_PROMPTS.map((prompt) => (
              <div
                key={prompt}
                className="p-2.5 text-xs font-medium flex items-start gap-2"
                style={{
                  backgroundColor: "var(--fin-surface)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <PixelIcon name="sparkle" size={14} className="shrink-0 mt-0.5" />
                <span>&ldquo;{prompt}&rdquo;</span>
              </div>
            ))}
          </div>
        </div>
      </PixelCard>
    </div>
  );
}
