"use client";

import { useMemo } from "react";
import { useFinance } from "@/lib/store/FinanceContext";
import { ALL_BANKS, getBankNames } from "@/lib/domain/bank-filter";

/**
 * Shared bank filter shown at the top of data screens.
 * Lets the user switch between the unified view ("Todos") and each bank.
 */
export function BankFilterBar({ className = "" }: { className?: string }) {
  const { state, bankFilter, setBankFilter } = useFinance();
  const banks = useMemo(() => getBankNames(state), [state]);

  if (banks.length === 0) return null;

  const activeKey = bankFilter === ALL_BANKS ? ALL_BANKS : bankFilter.trim().toLowerCase();
  const hasActive = banks.some((b) => b.trim().toLowerCase() === activeKey);
  const effective = hasActive ? activeKey : ALL_BANKS;

  const chipStyle = (selected: boolean) => ({
    backgroundColor: selected ? "var(--fin-primary)" : "var(--fin-surface)",
    color: selected ? "var(--fin-primary-text)" : "var(--fin-text)",
    border: "2px solid var(--fin-border)",
    borderRadius: "var(--fin-border-radius)",
  });

  const options: Array<{ value: string; label: string }> = [
    { value: ALL_BANKS, label: "Todos os bancos" },
    ...banks.map((bank) => ({ value: bank, label: bank })),
  ];

  return (
    <div className={`flex items-center gap-1.5 overflow-x-auto pb-0.5 ${className}`}>
      <span
        className="text-[10px] font-bold uppercase shrink-0 pr-1"
        style={{ color: "var(--fin-text-muted)" }}
      >
        Banco
      </span>
      {options.map((option) => {
        const selected =
          option.value === ALL_BANKS
            ? effective === ALL_BANKS
            : option.value.trim().toLowerCase() === effective;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => setBankFilter(option.value)}
            className="px-2.5 py-1 text-[11px] font-bold whitespace-nowrap cursor-pointer pixel-press shrink-0"
            style={chipStyle(selected)}
            aria-pressed={selected}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
