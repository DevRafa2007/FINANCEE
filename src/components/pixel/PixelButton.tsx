"use client";

import React from "react";
import clsx from "clsx";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";
import { getContrastRatio } from "@/lib/domain/theme";

export type PixelButtonVariant =
  | "primary"
  | "secondary"
  | "accent"
  | "danger"
  | "ghost";

export type PixelButtonSize = "sm" | "md" | "lg";

export interface PixelButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PixelButtonVariant;
  size?: PixelButtonSize;
  icon?: PixelIconName | "theme";
  fullWidth?: boolean;
  loading?: boolean;
}

function pickAccessibleText(bgHex: string): string {
  try {
    const whiteRatio = getContrastRatio("#FFFFFF", bgHex);
    const darkRatio = getContrastRatio("#111827", bgHex);
    return whiteRatio >= darkRatio ? "#FFFFFF" : "#111827";
  } catch {
    return "#FFFFFF";
  }
}

function getVariantStyle(
  variant: PixelButtonVariant,
  accentHex: string,
  expenseHex: string
): React.CSSProperties {
  switch (variant) {
    case "primary":
      return {
        backgroundColor: "var(--fin-primary, #EC4899)",
        color: "var(--fin-primary-text, #111827)",
        borderColor: "var(--fin-border, #111827)",
      };
    case "secondary":
      return {
        backgroundColor: "var(--fin-secondary, #FDE68A)",
        color: "var(--fin-secondary-text, #111827)",
        borderColor: "var(--fin-border, #111827)",
      };
    case "accent":
      return {
        backgroundColor: "var(--fin-accent, #7C3AED)",
        color: pickAccessibleText(accentHex),
        borderColor: "var(--fin-border, #111827)",
      };
    case "danger":
      return {
        backgroundColor: "var(--fin-expense-color, #B91C1C)",
        color: pickAccessibleText(expenseHex),
        borderColor: "var(--fin-border, #111827)",
      };
    case "ghost":
    default:
      return {
        backgroundColor: "transparent",
        color: "var(--fin-text, #111827)",
        borderColor: "transparent",
      };
  }
}

export function PixelButton({
  variant = "primary",
  size = "md",
  icon,
  fullWidth = false,
  loading = false,
  disabled,
  children,
  className,
  style,
  onClick,
  type = "button",
  "aria-label": ariaLabel,
  title,
  ...rest
}: PixelButtonProps) {
  const { tokens, playSfx } = useTheme();

  const resolvedIcon: PixelIconName | undefined =
    icon === "theme" ? tokens.buttonIcon : icon;

  const isDisabled = Boolean(disabled || loading);
  const allowMotion = tokens.motionMode !== "off";

  // Respect user's buttonStyle ("icon-only") for compact non-fullWidth buttons that have an icon,
  // while keeping text-only and fullWidth primary CTA buttons always readable.
  const hasChildren = React.Children.count(children) > 0;
  const textLabel = typeof children === "string" ? children : undefined;
  const shouldCompactToIconOnly =
    tokens.buttonStyle === "icon-only" &&
    Boolean(resolvedIcon) &&
    !fullWidth &&
    variant !== "primary" &&
    Boolean(textLabel || ariaLabel);

  const isPureIconButton = Boolean(resolvedIcon) && (!hasChildren || shouldCompactToIconOnly);

  const radius =
    tokens.buttonStyle === "pill"
      ? "9999px"
      : tokens.borderStyle === "rounded"
        ? "12px"
        : tokens.borderStyle === "brutal"
          ? "var(--fin-border-radius, 6px)"
          : "0px";

  const iconSize = size === "sm" ? 16 : size === "lg" ? 20 : 18;

  const sizeClass = isPureIconButton
    ? size === "sm"
      ? "min-h-[44px] min-w-[44px] p-2"
      : size === "lg"
        ? "min-h-[52px] min-w-[52px] p-3"
        : "min-h-[44px] min-w-[44px] p-2.5"
    : size === "sm"
      ? "min-h-[44px] min-w-[44px] px-3 py-2 text-xs gap-1.5"
      : size === "lg"
        ? "min-h-[52px] min-w-[44px] px-5 py-3 text-base gap-2.5"
        : "min-h-[44px] min-w-[44px] px-4 py-2.5 text-sm gap-2";

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (isDisabled) return;
    playSfx("click");
    onClick?.(event);
  };

  const isGhost = variant === "ghost";
  const boxShadow = isGhost
    ? "none"
    : "var(--fin-shadow, 4px 4px 0px var(--fin-border, #111827))";

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      aria-label={ariaLabel ?? (shouldCompactToIconOnly ? textLabel : undefined)}
      title={title ?? (shouldCompactToIconOnly ? textLabel : undefined)}
      onClick={handleClick}
      className={clsx(
        "inline-flex items-center justify-center font-bold tracking-tight select-none",
        "cursor-pointer disabled:cursor-not-allowed disabled:opacity-55",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fin-accent,#7C3AED)]",
        allowMotion &&
          !isGhost &&
          "motion-safe:transition-[transform,box-shadow,filter] motion-safe:duration-75 motion-safe:hover:brightness-95 motion-safe:active:[transform:translate(var(--fin-shadow-offset,4px),var(--fin-shadow-offset,4px))] motion-safe:active:[box-shadow:none]",
        allowMotion &&
          isGhost &&
          "motion-safe:transition-colors motion-safe:duration-100 hover:bg-black/5 dark:hover:bg-white/10",
        sizeClass,
        fullWidth && "w-full",
        className
      )}
      style={{
        ...getVariantStyle(variant, tokens.accent, tokens.expenseColor),
        borderWidth: isGhost ? "2px" : "var(--fin-border-width, 3px)",
        borderStyle: "solid",
        borderRadius: radius,
        boxShadow,
        fontFamily: "var(--fin-font-body, sans-serif)",
        ...style,
      }}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className={clsx(
            "inline-flex items-center justify-center",
            tokens.motionMode === "normal" && "motion-safe:animate-spin"
          )}
        >
          <PixelIcon name="refresh" size={iconSize} />
        </span>
      ) : resolvedIcon ? (
        <PixelIcon name={resolvedIcon} size={iconSize} className="shrink-0" />
      ) : null}

      {hasChildren ? (
        <span className={clsx(shouldCompactToIconOnly && "sr-only")}>
          {children}
        </span>
      ) : null}
    </button>
  );
}
