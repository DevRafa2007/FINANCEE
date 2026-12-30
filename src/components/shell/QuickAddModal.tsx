"use client";

import React, { useMemo, useState } from "react";
import { PixelModal } from "@/components/pixel/PixelModal";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelInput, PixelSelect } from "@/components/pixel/PixelInput";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { useFinance } from "@/lib/store/FinanceContext";
import { formatBRL, formatMonthLabel, getCurrentDateISO, parseBRLToCents } from "@/lib/domain/money";
import { generateInstallmentPlan } from "@/lib/domain/installments";

type QuickKind = "expense" | "income" | "installment" | "transfer" | "goal";

interface QuickAddModalProps {
  open: boolean;
  onClose: () => void;
  defaultKind?: QuickKind;
}

const KIND_TABS: Array<{ id: QuickKind; label: string; icon: PixelIconName }> = [
  { id: "expense", label: "Gasto", icon: "potion" },
  { id: "income", label: "Receita", icon: "coin" },
  { id: "installment", label: "Parcela", icon: "card" },
  { id: "goal", label: "Meta", icon: "target" },
  { id: "transfer", label: "Transf.", icon: "transfer" },
];

export function QuickAddModal({ open, onClose, defaultKind = "expense" }: QuickAddModalProps) {
  const { state, addTransaction, addCardPurchase, contributeToGoal } = useFinance();
  const [kind, setKind] = useState<QuickKind>(defaultKind);
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(getCurrentDateISO());
  const [accountId, setAccountId] = useState(state.accounts[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState(state.categories[0]?.id ?? "");
  const [cardId, setCardId] = useState(state.cards[0]?.id ?? "");
  const [installmentCount, setInstallmentCount] = useState("3");
  const [valueMode, setValueMode] = useState<"installment" | "total">("installment");
  const [goalId, setGoalId] = useState(state.goals[0]?.id ?? "");
  const [saving, setSaving] = useState(false);

  const selectedCard = useMemo(
    () => state.cards.find((c) => c.id === cardId) ?? state.cards[0],
    [cardId, state.cards]
  );

  const installmentPreview = useMemo(() => {
    if (kind !== "installment" || !selectedCard) return null;
    const cents = parseBRLToCents(amount);
    const count = Math.max(1, Math.min(72, parseInt(installmentCount || "1", 10) || 1));
    if (cents <= 0) return null;
    return generateInstallmentPlan({
      installmentCents: valueMode === "installment" ? cents : undefined,
      totalCents: valueMode === "total" ? cents : undefined,
      installmentCount: count,
      purchaseDateISO: date,
      closingDay: selectedCard.closing_day,
      userLabel: label || "Compra",
    });
  }, [amount, date, installmentCount, kind, label, selectedCard, valueMode]);

  function resetAndClose() {
    setLabel("");
    setAmount("");
    onClose();
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const cents = parseBRLToCents(amount);
    if (cents <= 0) return;

    setSaving(true);
    try {
      if (kind === "installment" && selectedCard) {
        const count = Math.max(1, Math.min(72, parseInt(installmentCount || "1", 10) || 1));
        await addCardPurchase({
          card_id: selectedCard.id,
          category_id: categoryId || null,
          user_label: label.trim() || "Compra parcelada",
          installment_cents: valueMode === "installment" ? cents : undefined,
          total_cents: valueMode === "total" ? cents : undefined,
          installment_count: count,
          purchased_on: date,
        });
      } else if (kind === "goal") {
        const targetGoalId = goalId || state.goals[0]?.id;
        if (targetGoalId) {
          await contributeToGoal(targetGoalId, cents, label.trim() || undefined);
        }
      } else {
        await addTransaction({
          account_id: accountId || state.accounts[0]?.id || null,
          category_id: categoryId || null,
          bank_description: label.trim() || "Lançamento manual",
          user_label: label.trim() || "Lançamento manual",
          amount_cents: cents,
          type: kind === "income" ? "income" : kind === "transfer" ? "transfer" : "expense",
          occurred_on: date,
        });
      }
      resetAndClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <PixelModal
      open={open}
      onClose={resetAndClose}
      title="Lançamento Rápido"
      subtitle="Registre em 3 toques e ganhe XP"
      icon="plus"
    >
      {/* Kind Selector */}
      <div className="grid grid-cols-5 gap-1.5 mb-4">
        {KIND_TABS.map((t) => {
          const active = kind === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setKind(t.id)}
              className="flex flex-col items-center justify-center gap-1 min-h-[52px] px-1 text-[10px] font-bold uppercase cursor-pointer pixel-press"
              style={{
                backgroundColor: active ? "var(--fin-primary)" : "var(--fin-surface-alt)",
                color: active ? "var(--fin-primary-text)" : "var(--fin-text)",
                border: "2px solid var(--fin-border)",
                borderRadius: "var(--fin-border-radius)",
              }}
            >
              <PixelIcon name={t.icon} size={16} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <form onSubmit={handleSave} className="space-y-3">
        {kind === "goal" ? (
          <PixelSelect
            label="Qual meta ou chefão?"
            value={goalId || state.goals[0]?.id || ""}
            onChange={(e) => setGoalId(e.target.value)}
            options={
              state.goals.length > 0
                ? state.goals.map((g) => ({
                    value: g.id,
                    label: `${g.kind === "debt_boss" ? "[Chefão] " : ""}${g.name}`,
                  }))
                : [{ value: "", label: "Crie uma meta primeiro na aba Metas" }]
            }
          />
        ) : (
          <PixelInput
            label="Legenda (o que você está pagando/recebendo?)"
            placeholder={
              kind === "installment"
                ? "Ex.: Fone Bluetooth novo"
                : kind === "income"
                  ? "Ex.: Freela design"
                  : "Ex.: Almoço com colegas"
            }
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            required
          />
        )}

        <div className="grid grid-cols-2 gap-3">
          <PixelInput
            label={
              kind === "installment"
                ? valueMode === "installment"
                  ? "Valor da parcela (R$)"
                  : "Valor total (R$)"
                : "Valor (R$)"
            }
            inputMode="decimal"
            placeholder="150,00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          <PixelInput
            label="Data"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>

        {kind === "installment" && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <PixelSelect
                label="Cartão"
                value={cardId || state.cards[0]?.id || ""}
                onChange={(e) => setCardId(e.target.value)}
                options={
                  state.cards.length > 0
                    ? state.cards.map((c) => ({
                        value: c.id,
                        label: `${c.name} (fecha dia ${c.closing_day})`,
                      }))
                    : [{ value: "", label: "Crie um cartão na aba Cartões" }]
                }
              />
              <PixelInput
                label="Nº de parcelas"
                type="number"
                min={1}
                max={72}
                value={installmentCount}
                onChange={(e) => setInstallmentCount(e.target.value)}
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setValueMode("installment")}
                className="flex-1 min-h-[38px] text-xs font-bold cursor-pointer"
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
              <button
                type="button"
                onClick={() => setValueMode("total")}
                className="flex-1 min-h-[38px] text-xs font-bold cursor-pointer"
                style={{
                  backgroundColor:
                    valueMode === "total" ? "var(--fin-secondary)" : "var(--fin-surface)",
                  color: "var(--fin-text)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                Valor total dividido
              </button>
            </div>

            {installmentPreview && (
              <div
                className="p-3 space-y-2"
                style={{
                  backgroundColor: "var(--fin-surface-alt)",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Prévia nas faturas futuras</span>
                  <span>Total: {formatBRL(installmentPreview.totalCents)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {installmentPreview.installments.slice(0, 6).map((inst) => (
                    <PixelBadge key={inst.number} variant="default">
                      {formatMonthLabel(inst.billingMonth, true)} {formatBRL(inst.amountCents)}
                    </PixelBadge>
                  ))}
                  {installmentPreview.installments.length > 6 && (
                    <PixelBadge variant="muted">
                      +{installmentPreview.installments.length - 6} meses
                    </PixelBadge>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {(kind === "expense" || kind === "income" || kind === "transfer") && (
          <div className="grid grid-cols-2 gap-3">
            <PixelSelect
              label="Conta"
              value={accountId || state.accounts[0]?.id || ""}
              onChange={(e) => setAccountId(e.target.value)}
              options={
                state.accounts.length > 0
                  ? state.accounts
                      .filter((a) => !a.is_archived)
                      .map((a) => ({
                        value: a.id,
                        label: `${a.name} (${a.institution_name})`,
                      }))
                  : [{ value: "", label: "Sem conta" }]
              }
            />
            <PixelSelect
              label="Categoria"
              value={categoryId || state.categories[0]?.id || ""}
              onChange={(e) => setCategoryId(e.target.value)}
              options={state.categories.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
        )}

        {kind === "goal" && (
          <PixelInput
            label="Observação (opcional)"
            placeholder="Ex.: Sobrou do mês"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        )}

        <div className="pt-2">
          <PixelButton
            type="submit"
            variant="primary"
            fullWidth
            loading={saving}
            icon="theme"
          >
            Salvar Lançamento
          </PixelButton>
        </div>
      </form>
    </PixelModal>
  );
}
