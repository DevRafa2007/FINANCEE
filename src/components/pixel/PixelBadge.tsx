"use client";

import React from "react";
import clsx from "clsx";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";

export type PixelBadgeVariant =
  | "default"
  | "income"
  | "expense"
  | "accent"
  | "warning"
  | "muted";

export interface PixelBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  children: React.ReactNode;
  variant?: PixelBadgeVariant;
  icon?: PixelIconName;
  size?: "sm" | "md";
  className?: string;
}

function getBadgeVariantStyles(
  variant: PixelBadgeVariant
): React.CSSProperties {
  switch (variant) {
    case "income":
      return {
        backgroundColor:
          "color-mix(in srgb, var(--fin-income-color, #15803D) 16%, var(--fin-surface, #FFFFFF))",
        color: "var(--fin-income-color, #15803D)",
        borderColor: "var(--fin-income-color, #15803D)",
      };
    case "expense":
      return {
        backgroundColor:
          "color-mix(in srgb, var(--fin-expense-color, #B91C1C) 16%, var(--fin-surface, #FFFFFF))",
        color: "var(--fin-expense-color, #B91C1C)",
        borderColor: "var(--fin-expense-color, #B91C1C)",
      };
    case "accent":
      return {
        backgroundColor:
          "color-mix(in srgb, var(--fin-accent, #7C3AED) 18%, var(--fin-surface, #FFFFFF))",
        color: "var(--fin-text, #111827)",
        borderColor: "var(--fin-accent, #7C3AED)",
      };
    case "warning":
      return {
        backgroundColor: "var(--fin-secondary, #FDE68A)",
        color: "var(--fin-secondary-text, #111827)",
        borderColor: "var(--fin-border, #111827)",
      };
    case "muted":
      return {
        backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
        color: "var(--fin-text-muted, #4B5563)",
        borderColor: "var(--fin-border, #111827)",
      };
    case "default":
    default:
      return {
        backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
        color: "var(--fin-text, #111827)",
        borderColor: "var(--fin-border, #111827)",
      };
  }
}

export function PixelBadge({
  children,
  variant = "default",
  icon,
  size = "sm",
  className,
  style,
  ...rest
}: PixelBadgeProps) {
  const { tokens } = useTheme();

  const radius =
    tokens.borderStyle === "rounded"
      ? "9999px"
      : tokens.borderStyle === "brutal"
        ? "4px"
        : "0px";

  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 font-bold leading-none whitespace-nowrap",
        size === "md" ? "px-2.5 py-1.5 text-xs" : "px-2 py-1 text-[11px]",
        className
      )}
      style={{
        ...getBadgeVariantStyles(variant),
        borderWidth: "2px",
        borderStyle: "solid",
        borderRadius: radius,
        fontFamily: "var(--fin-font-body, sans-serif)",
        ...style,
      }}
      {...rest}
    >
      {icon ? (
        <PixelIcon
          name={icon}
          size={size === "md" ? 14 : 12}
          className="shrink-0"
        />
      ) : null}
      <span>{children}</span>
    </span>
  );
}
