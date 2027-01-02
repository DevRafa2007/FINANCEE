"use client";

import React, { useMemo, useState } from "react";
import { useFinance } from "@/lib/store/FinanceContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  getCurrentMonthKey,
} from "@/lib/domain/money";
import { calculateLevelFromXp, getFlameStage } from "@/lib/domain/gamification";
import { buildSixMonthReport } from "@/lib/domain/analytics-6m";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelBar } from "@/components/pixel/PixelBar";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import { PixelMascot } from "@/components/pixel/PixelMascot";
import { PixelBarChart, type PixelChartPoint } from "@/components/pixel/PixelCharts";
import { BankFilterBar } from "@/components/shell/BankFilterBar";
import { filterFinanceStateByBank } from "@/lib/domain/bank-filter";

export default function RelatoriosPage() {
  const { state: fullState, bankFilter, pushToast } = useFinance();
  const state = useMemo(
    () => filterFinanceStateByBank(fullState, bankFilter),
    [fullState, bankFilter]
  );
  const { tokens, playSfx } = useTheme();

  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey);
  const [copiedWrapped, setCopiedWrapped] = useState(false);

  const hide = state.profile.privacy_mode;
  const levelInfo = useMemo(
    () => calculateLevelFromXp(state.profile.xp),
    [state.profile.xp]
  );
  const flame = useMemo(
    () => getFlameStage(state.streak.current_months),
    [state.streak.current_months]
  );

  const categoryMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );

  // 6-month analytics report (evolution, top merchants, category comparison, savings rate)
  const sixMonthReport = useMemo(
    () =>
      buildSixMonthReport({
        transactions: state.transactions,
        categories: state.categories,
        referenceMonth: selectedMonth,
      }),
    [state.transactions, state.categories, selectedMonth]
  );

  const sixMonthChartData: PixelChartPoint[] = useMemo(
    () =>
      sixMonthReport.months.map((m) => ({
        label: m.label,
        value: Math.round(m.incomeCents / 100),
        secondaryValue: Math.round(m.expenseCents / 100),
        meta: `Saldo: ${formatBRL(m.netCents, { hide, showSign: true })} • Poupança: ${m.savingsRatePercent}%`,
      })),
    [sixMonthReport.months, hide]
  );

  // Filter transactions for selected month (excluding internal transfers)
  const monthTransactions = useMemo(
    () =>
      state.transactions.filter(
        (tx) => tx.occurred_on.startsWith(selectedMonth) && tx.type !== "transfer"
      ),
    [state.transactions, selectedMonth]
  );

  const totals = useMemo(() => {
    let incomeCents = 0;
    let expenseCents = 0;
    for (const tx of monthTransactions) {
      if (tx.type === "income") {
        incomeCents += tx.amount_cents;
      } else if (tx.type === "expense") {
        expenseCents += tx.amount_cents;
      }
    }
    const netSavingsCents = incomeCents - expenseCents;
    const savingsRate =
      incomeCents > 0 ? Math.round((netSavingsCents / incomeCents) * 100) : 0;

    return { incomeCents, expenseCents, netSavingsCents, savingsRate };
  }, [monthTransactions]);

  // Expenses by Category
  const categoryBreakdown = useMemo(() => {
    const sums = new Map<string, number>();
    for (const tx of monthTransactions) {
      if (tx.type !== "expense") continue;
      const key = tx.category_id ?? "uncategorized";
      sums.set(key, (sums.get(key) ?? 0) + tx.amount_cents);
    }

    const list = Array.from(sums.entries())
      .map(([catId, amountCents]) => {
        const cat = categoryMap.get(catId);
        return {
          id: catId,
          name: cat?.name ?? "Sem categoria",
          icon: cat?.icon ?? "tag",
          color: cat?.color ?? "#64748B",
          amountCents,
          percent:
            totals.expenseCents > 0
              ? Math.round((amountCents / totals.expenseCents) * 100)
              : 0,
        };
      })
      .sort((a, b) => b.amountCents - a.amountCents);

    return list;
  }, [categoryMap, monthTransactions, totals.expenseCents]);

  const categoryChartData: PixelChartPoint[] = useMemo(
    () =>
      categoryBreakdown.slice(0, 6).map((item) => ({
        label: item.name.length > 9 ? `${item.name.slice(0, 8)}.` : item.name,
        value: Math.round(item.amountCents / 100),
        color: item.color,
        meta: `${item.name} • ${item.percent}% das saídas`,
      })),
    [categoryBreakdown]
  );

  // Spending by Credit Card for selected billing month
  const cardBreakdown = useMemo(() => {
    const monthInsts = state.cardInstallments.filter(
      (inst) => inst.billing_month === selectedMonth
    );
    const totalCardsCents = monthInsts.reduce((sum, i) => sum + i.amount_cents, 0);

    const perCard = state.cards.map((card) => {
      const cardInsts = monthInsts.filter((i) => i.card_id === card.id);
      const amountCents = cardInsts.reduce((sum, i) => sum + i.amount_cents, 0);
      const usagePercent =
        card.credit_limit_cents > 0
          ? Math.min(100, Math.round((amountCents / card.credit_limit_cents) * 100))
          : 0;
      return {
        card,
        amountCents,
        installmentsCount: cardInsts.length,
        usagePercent,
      };
    });

    return { totalCardsCents, perCard };
  }, [selectedMonth, state.cardInstallments, state.cards]);

  // Recurring Bills & Subscriptions
  const recurringSummary = useMemo(() => {
    const activeBills = state.recurringBills.filter((b) => b.is_active);
    const paidIds = new Set(
      state.billPayments
        .filter((bp) => bp.month === selectedMonth && bp.status === "paid")
        .map((bp) => bp.bill_id)
    );
    const totalMonthlyCents = activeBills.reduce((sum, b) => sum + b.amount_cents, 0);
    const paidCents = activeBills
      .filter((b) => paidIds.has(b.id))
      .reduce((sum, b) => sum + b.amount_cents, 0);

    return {
      activeBills,
      paidIds,
      totalMonthlyCents,
      paidCents,
      paidCount: activeBills.filter((b) => paidIds.has(b.id)).length,
    };
  }, [selectedMonth, state.billPayments, state.recurringBills]);

  // Goals total saved for Wrapped
  const totalSavedInGoalsCents = useMemo(
    () =>
      state.goals
        .filter((g) => g.kind === "savings")
        .reduce((sum, g) => sum + g.current_cents, 0),
    [state.goals]
  );

  const topCategory = categoryBreakdown[0] ?? null;

  const handleCopyRetro = async () => {
    const lines = [
      `RETROSPECTIVA FINANCEE — ${formatMonthLabel(selectedMonth)}`,
      `Jogador: ${state.profile.display_name} | Nível ${levelInfo.level} (${levelInfo.title})`,
      `Foguinho: ${state.streak.current_months} meses (${flame.label})`,
      `Economia do mês: ${formatBRL(totals.netSavingsCents, { hide })}`,
      `Guardado nas metas: ${formatBRL(totalSavedInGoalsCents, { hide })}`,
      topCategory
        ? `Maior categoria: ${topCategory.name} (${topCategory.percent}%)`
        : "Maior categoria: Sem gastos registrados",
      `Feito no FINANCEE (Pixel Finance RPG)`,
    ];

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedWrapped(true);
      playSfx("chest");
      pushToast({ message: "Resumo da Retrospectiva copiado!", variant: "chest" });
      setTimeout(() => setCopiedWrapped(false), 2400);
    } catch {
      pushToast({ message: "Não foi possível copiar automaticamente.", variant: "warning" });
    }
  };

  return (
    <div className="space-y-4">
      <BankFilterBar />
      {/* Header + Month Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h1 className="font-pixel-heading text-xl sm:text-2xl font-bold leading-tight">
            Relatórios & Retrospectiva
          </h1>
          <p className="text-xs mt-0.5" style={{ color: "var(--fin-text-muted)" }}>
            Entenda para onde vai seu dinheiro e celebre sua evolução mensal.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <PixelButton
            size="sm"
            variant="secondary"
            icon="chevron-left"
            aria-label="Mês anterior"
            onClick={() => setSelectedMonth((m) => addMonths(m, -1))}
          />
          <button
            type="button"
            onClick={() => {
              playSfx("click");
              setSelectedMonth(currentMonthKey);
            }}
            className="min-h-[44px] px-3 text-xs font-bold cursor-pointer"
            style={{
              backgroundColor: "var(--fin-surface)",
              color: "var(--fin-text)",
              border: "var(--fin-border-width) solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            {formatMonthLabel(selectedMonth)}
          </button>
          <PixelButton
            size="sm"
            variant="secondary"
            icon="chevron-right"
            aria-label="Próximo mês"
            onClick={() => setSelectedMonth((m) => addMonths(m, 1))}
          />
        </div>
      </div>

      {/* Income vs Expense vs Net Savings vs Savings Rate */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <PixelCard padding="sm">
          <div className="flex items-center justify-between text-xs font-bold" style={{ color: "var(--fin-text-muted)" }}>
            <span>Entradas</span>
            <PixelIcon name="coin" size={14} color="var(--fin-income-color)" />
          </div>
          <div
            className="font-pixel-heading text-base sm:text-lg font-bold tabular-nums mt-1 truncate"
            style={{ color: "var(--fin-income-color)" }}
          >
            {formatBRL(totals.incomeCents, { hide })}
          </div>
        </PixelCard>

        <PixelCard padding="sm">
          <div className="flex items-center justify-between text-xs font-bold" style={{ color: "var(--fin-text-muted)" }}>
            <span>Saídas</span>
            <PixelIcon name="receipt" size={14} color="var(--fin-expense-color)" />
          </div>
          <div
            className="font-pixel-heading text-base sm:text-lg font-bold tabular-nums mt-1 truncate"
            style={{ color: "var(--fin-expense-color)" }}
          >
            {formatBRL(totals.expenseCents, { hide })}
          </div>
        </PixelCard>

        <PixelCard padding="sm" variant="alt">
          <div className="flex items-center justify-between text-xs font-bold" style={{ color: "var(--fin-text-muted)" }}>
            <span className="truncate">Economia Líquida</span>
            <PixelIcon name="chest" size={14} color="#D97706" />
          </div>
          <div
            className="font-pixel-heading text-base sm:text-lg font-bold tabular-nums mt-1 truncate"
            style={{
              color:
                totals.netSavingsCents >= 0
                  ? "var(--fin-income-color)"
                  : "var(--fin-expense-color)",
            }}
          >
            {formatBRL(totals.netSavingsCents, { hide, showSign: true })}
          </div>
        </PixelCard>

        <PixelCard padding="sm" variant="alt">
          <div className="flex items-center justify-between gap-1 text-xs font-bold" style={{ color: "var(--fin-text-muted)" }}>
            <span className="truncate">Taxa de Poupança</span>
            <PixelBadge
              variant={
                sixMonthReport.currentMonthSavingsRate >= 20
                  ? "income"
                  : sixMonthReport.currentMonthSavingsRate >= 0
                    ? "warning"
                    : "expense"
              }
            >
              {sixMonthReport.currentMonthSavingsRate >= 20
                ? "Ótima"
                : sixMonthReport.currentMonthSavingsRate >= 0
                  ? "No azul"
                  : "Atenção"}
            </PixelBadge>
          </div>
          <div
            className="font-pixel-heading text-base sm:text-lg font-bold tabular-nums mt-1"
            style={{
              color:
                sixMonthReport.currentMonthSavingsRate >= 0
                  ? "var(--fin-income-color)"
                  : "var(--fin-expense-color)",
            }}
          >
            {sixMonthReport.currentMonthSavingsRate}%
          </div>
        </PixelCard>
      </div>

      {/* Evolução dos Últimos 6 Meses */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PixelIcon name="chart" size={18} color="var(--fin-income-color)" />
            <h2 className="font-pixel-heading text-base font-bold">
              Evolução dos Últimos 6 Meses
            </h2>
          </div>
          <PixelBadge variant="warning" icon="receipt">
            Média saídas: {formatBRL(sixMonthReport.avgMonthlyExpenseCents, { hide })}/mês
          </PixelBadge>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] font-semibold">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5"
                style={{
                  backgroundColor: "var(--fin-income-color)",
                  border: "1px solid var(--fin-border)",
                }}
              />
              Entradas
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5"
                style={{
                  backgroundColor: "var(--fin-expense-color)",
                  border: "1px solid var(--fin-border)",
                }}
              />
              Saídas
            </span>
          </div>
          <span className="tabular-nums" style={{ color: "var(--fin-text-muted)" }}>
            Média entradas: {formatBRL(sixMonthReport.avgMonthlyIncomeCents, { hide })}/mês
          </span>
        </div>

        <PixelBarChart
          data={sixMonthChartData}
          height={210}
          color="var(--fin-income-color)"
          secondaryColor="var(--fin-expense-color)"
          valueLabel="Entradas"
          secondaryLabel="Saídas"
          formatValue={(val) => formatBRL(Math.round(val * 100), { hide })}
          emptyMessage="Sem movimentações nos últimos 6 meses."
        />
      </PixelCard>

      {/* Top 10 Estabelecimentos (6 meses) */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PixelIcon name="shop" size={18} color="var(--fin-primary)" />
            <h2 className="font-pixel-heading text-base font-bold truncate">
              Top 10 Estabelecimentos (6 meses)
            </h2>
          </div>
          <PixelBadge variant="muted">
            {sixMonthReport.topMerchants.length} locais
          </PixelBadge>
        </div>

        {sixMonthReport.topMerchants.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--fin-text-muted)" }}>
            Nenhuma despesa registrada nos últimos 6 meses para montar o ranking.
          </p>
        ) : (
          <div className="space-y-2">
            {sixMonthReport.topMerchants.map((merchant, idx) => (
              <div
                key={`${merchant.name}-${idx}`}
                className="p-2.5 flex items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-6 h-6 flex items-center justify-center shrink-0 text-[11px] font-bold tabular-nums"
                    style={{
                      backgroundColor:
                        idx < 3 ? "var(--fin-primary)" : "var(--fin-surface)",
                      color:
                        idx < 3 ? "var(--fin-primary-text)" : "var(--fin-text)",
                      border: "2px solid var(--fin-border)",
                      fontFamily: "var(--fin-font-heading, monospace)",
                    }}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold truncate">{merchant.name}</div>
                    <div className="text-[11px] tabular-nums" style={{ color: "var(--fin-text-muted)" }}>
                      {merchant.count} {merchant.count === 1 ? "compra" : "compras"} • Ticket médio{" "}
                      {formatBRL(merchant.avgCents, { hide })}
                    </div>
                  </div>
                </div>
                <span className="font-bold tabular-nums shrink-0">
                  {formatBRL(merchant.totalCents, { hide })}
                </span>
              </div>
            ))}
          </div>
        )}
      </PixelCard>

      {/* Este Mês vs. Média de 6 Meses */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PixelIcon name="sliders" size={18} color="var(--fin-accent)" />
            <h2 className="font-pixel-heading text-base font-bold truncate">
              Este Mês vs. Média de 6 Meses
            </h2>
          </div>
          <PixelBadge variant="muted">Por categoria</PixelBadge>
        </div>

        {sixMonthReport.categoryComparison.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--fin-text-muted)" }}>
            Categorize seus gastos para comparar este mês com a média dos últimos 6 meses.
          </p>
        ) : (
          <div className="space-y-2">
            {sixMonthReport.categoryComparison.map((item) => {
              const deltaVariant =
                item.deltaPercent > 0
                  ? "expense"
                  : item.deltaPercent < 0
                    ? "income"
                    : "muted";
              const deltaLabel =
                item.deltaPercent > 0
                  ? `+${item.deltaPercent}%`
                  : `${item.deltaPercent}%`;

              return (
                <div
                  key={item.categoryId}
                  className="p-2.5 flex items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: "var(--fin-surface-alt)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-7 h-7 flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: item.color,
                        color: "#FFFFFF",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "4px",
                      }}
                    >
                      <PixelIcon name={item.icon} size={14} />
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold truncate">{item.name}</div>
                      <div className="text-[11px] tabular-nums" style={{ color: "var(--fin-text-muted)" }}>
                        Mês: <strong>{formatBRL(item.currentMonthCents, { hide })}</strong> • Média 6m:{" "}
                        {formatBRL(item.sixMonthAvgCents, { hide })}
                      </div>
                    </div>
                  </div>
                  <PixelBadge variant={deltaVariant} className="shrink-0 tabular-nums">
                    {deltaLabel}
                  </PixelBadge>
                </div>
              );
            })}
          </div>
        )}
      </PixelCard>

      {/* Gastos por Categoria */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PixelIcon name="chart" size={18} />
            <h2 className="font-pixel-heading text-base font-bold">
              Gastos por Categoria
            </h2>
          </div>
          <PixelBadge variant="muted">{categoryBreakdown.length} categorias</PixelBadge>
        </div>

        <PixelBarChart
          data={categoryChartData}
          height={200}
          valueLabel="Gasto"
          formatValue={(val) => formatBRL(Math.round(val * 100), { hide })}
          emptyMessage="Nenhuma despesa registrada neste mês."
        />

        {categoryBreakdown.length > 0 ? (
          <div className="space-y-2.5 pt-1">
            {categoryBreakdown.map((item, idx) => (
              <div key={item.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-6 h-6 flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: item.color,
                        color: "#FFFFFF",
                        border: "2px solid var(--fin-border)",
                        borderRadius: "4px",
                      }}
                    >
                      <PixelIcon name={item.icon} size={13} />
                    </span>
                    <span className="font-bold truncate">
                      {idx + 1}. {item.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="font-bold">{formatBRL(item.amountCents, { hide })}</span>
                    <PixelBadge variant="muted">{item.percent}%</PixelBadge>
                  </div>
                </div>
                <PixelBar value={item.percent} max={100} color={item.color} height={12} segments={10} />
              </div>
            ))}
          </div>
        ) : null}
      </PixelCard>

      {/* Gastos por Cartão */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PixelIcon name="card" size={18} />
            <h2 className="font-pixel-heading text-base font-bold">
              Gastos por Cartão
            </h2>
          </div>
          <span className="text-xs font-bold tabular-nums">
            {formatBRL(cardBreakdown.totalCardsCents, { hide })}
          </span>
        </div>

        {cardBreakdown.perCard.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--fin-text-muted)" }}>
            Nenhum cartão cadastrado. Adicione seus cartões na aba Cartões.
          </p>
        ) : (
          <div className="space-y-2.5">
            {cardBreakdown.perCard.map(({ card, amountCents, installmentsCount, usagePercent }) => (
              <div
                key={card.id}
                className="p-3 space-y-2"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">
                      {card.name} •••• {card.last_four}
                    </div>
                    <div className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                      {installmentsCount}{" "}
                      {installmentsCount === 1 ? "parcela na fatura" : "parcelas na fatura"} • Limite{" "}
                      {formatBRL(card.credit_limit_cents, { hide })}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-sm tabular-nums">
                      {formatBRL(amountCents, { hide })}
                    </div>
                    <div className="text-[10px] font-bold" style={{ color: "var(--fin-text-muted)" }}>
                      {usagePercent}% do limite
                    </div>
                  </div>
                </div>
                <PixelBar
                  value={usagePercent}
                  max={100}
                  color={card.color}
                  height={12}
                  segments={10}
                />
              </div>
            ))}
          </div>
        )}
      </PixelCard>

      {/* Assinaturas & Recorrentes Ativas */}
      <PixelCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <PixelIcon name="scroll" size={18} />
            <h2 className="font-pixel-heading text-base font-bold">
              Assinaturas & Recorrentes Ativas
            </h2>
          </div>
          <PixelBadge variant="warning" size="md">
            {formatBRL(recurringSummary.totalMonthlyCents, { hide })}/mês
          </PixelBadge>
        </div>

        <div className="text-xs flex items-center justify-between" style={{ color: "var(--fin-text-muted)" }}>
          <span>
            Pagas neste mês: {recurringSummary.paidCount}/{recurringSummary.activeBills.length}
          </span>
          <span className="font-bold tabular-nums">
            Quitado: {formatBRL(recurringSummary.paidCents, { hide })}
          </span>
        </div>

        {recurringSummary.activeBills.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--fin-text-muted)" }}>
            Nenhuma conta recorrente cadastrada ainda.
          </p>
        ) : (
          <div className="space-y-2">
            {recurringSummary.activeBills.map((bill) => {
              const isPaid = recurringSummary.paidIds.has(bill.id);
              const cat = bill.category_id ? categoryMap.get(bill.category_id) : null;
              return (
                <div
                  key={bill.id}
                  className="p-2.5 flex items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: "var(--fin-surface-alt)",
                    border: "2px solid var(--fin-border)",
                    borderRadius: "var(--fin-border-radius)",
                  }}
                >
                  <div className="min-w-0">
                    <div className="font-bold truncate">{bill.name}</div>
                    <div className="text-[11px]" style={{ color: "var(--fin-text-muted)" }}>
                      Vence dia {bill.due_day} • {cat?.name ?? "Recorrente"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold tabular-nums">
                      {formatBRL(bill.amount_cents, { hide })}
                    </span>
                    <PixelBadge variant={isPaid ? "income" : "muted"}>
                      {isPaid ? "Pago" : "Pendente"}
                    </PixelBadge>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PixelCard>

      {/* Card Retrospectiva FINANCEE (Wrapped em Pixel Art) */}
      <PixelCard variant="hero" padding="md" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <PixelBadge variant="warning" icon="crown">
              Retrospectiva Pixel
            </PixelBadge>
            <h2 className="font-pixel-heading text-lg sm:text-xl font-bold mt-1.5 leading-tight">
              Wrapped {formatMonthLabel(selectedMonth)}
            </h2>
            <p className="text-xs font-semibold mt-0.5">
              {state.profile.display_name} • Nível {levelInfo.level} ({levelInfo.title})
            </p>
          </div>
          <PixelMascot mascot={tokens.mascot} size={58} />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div
            className="p-2.5"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="text-[10px] font-bold uppercase flex items-center gap-1" style={{ color: "var(--fin-text-muted)" }}>
              <PixelIcon name="flame" size={12} color={flame.color} />
              <span>Foguinho</span>
            </div>
            <div className="font-pixel-heading text-base font-bold mt-0.5">
              {state.streak.current_months} meses
            </div>
            <div className="text-[10px]" style={{ color: "var(--fin-text-muted)" }}>
              {flame.label}
            </div>
          </div>

          <div
            className="p-2.5"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="text-[10px] font-bold uppercase flex items-center gap-1" style={{ color: "var(--fin-text-muted)" }}>
              <PixelIcon name="chest" size={12} />
              <span>Guardado em Metas</span>
            </div>
            <div className="font-pixel-heading text-base font-bold mt-0.5 tabular-nums">
              {formatBRL(totalSavedInGoalsCents, { hide })}
            </div>
            <div className="text-[10px]" style={{ color: "var(--fin-text-muted)" }}>
              {state.goals.length} metas ativas
            </div>
          </div>

          <div
            className="p-2.5"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="text-[10px] font-bold uppercase flex items-center gap-1" style={{ color: "var(--fin-text-muted)" }}>
              <PixelIcon name="tag" size={12} />
              <span>Top Categoria</span>
            </div>
            <div className="font-bold text-sm mt-0.5 truncate">
              {topCategory ? topCategory.name : "Sem gastos"}
            </div>
            <div className="text-[10px]" style={{ color: "var(--fin-text-muted)" }}>
              {topCategory ? `${topCategory.percent}% do mês` : "Mês zerado"}
            </div>
          </div>

          <div
            className="p-2.5"
            style={{
              backgroundColor: "var(--fin-surface)",
              border: "2px solid var(--fin-border)",
              borderRadius: "var(--fin-border-radius)",
            }}
          >
            <div className="text-[10px] font-bold uppercase flex items-center gap-1" style={{ color: "var(--fin-text-muted)" }}>
              <PixelIcon name="trophy" size={12} />
              <span>Experiência</span>
            </div>
            <div className="font-pixel-heading text-base font-bold mt-0.5 tabular-nums">
              {state.profile.xp} XP
            </div>
            <div className="text-[10px]" style={{ color: "var(--fin-text-muted)" }}>
              {state.profile.coins} moedas na mochila
            </div>
          </div>
        </div>

        <PixelButton
          fullWidth
          variant="primary"
          icon={copiedWrapped ? "check" : "share"}
          onClick={() => void handleCopyRetro()}
        >
          {copiedWrapped ? "Resumo copiado!" : "Copiar resumo"}
        </PixelButton>
      </PixelCard>
    </div>
  );
}
