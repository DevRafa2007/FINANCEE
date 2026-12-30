"use client";

import React from "react";
import clsx from "clsx";
import { useTheme } from "@/components/theme/ThemeProvider";

export interface PixelCardProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onClick"> {
  children: React.ReactNode;
  className?: string;
  variant?: "surface" | "alt" | "hero" | "dark";
  interactive?: boolean;
  onClick?: () => void;
  padding?: "none" | "sm" | "md" | "lg";
}

function getPaddingClass(
  padding: NonNullable<PixelCardProps["padding"]>,
  compact: boolean
): string {
  switch (padding) {
    case "none":
      return "p-0";
    case "sm":
      return compact ? "p-2.5" : "p-3";
    case "lg":
      return compact ? "p-4 sm:p-5" : "p-5 sm:p-6";
    case "md":
    default:
      return compact ? "p-3 sm:p-3.5" : "p-4 sm:p-5";
  }
}

export function PixelCard({
  children,
  className,
  variant = "surface",
  interactive = false,
  onClick,
  padding = "md",
  style,
  onKeyDown,
  ...rest
}: PixelCardProps) {
  const { tokens } = useTheme();
  const isClickable = Boolean(interactive || onClick);
  const isCompact = tokens.density === "compact";
  const allowMotion = tokens.motionMode !== "off";

  const radius =
    tokens.borderStyle === "rounded"
      ? "12px"
      : tokens.borderStyle === "brutal"
        ? "var(--fin-border-radius, 6px)"
        : "0px";

  const backgroundStyle: React.CSSProperties =
    variant === "hero"
      ? {
          background: tokens.bgGradient
            ? "linear-gradient(135deg, var(--fin-hero-start, #F4B8D4) 0%, var(--fin-hero-end, #FDE68A) 100%)"
            : "var(--fin-hero-start, #F4B8D4)",
          color: "var(--fin-text, #111827)",
        }
      : variant === "alt"
        ? {
            backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
            color: "var(--fin-text, #111827)",
          }
        : variant === "dark"
          ? {
              backgroundColor: "#111827",
              color: "#F8FAFC",
            }
          : {
              backgroundColor: "var(--fin-surface, #FFFFFF)",
              color: "var(--fin-text, #111827)",
            };

  const pixelStepShadow =
    tokens.borderStyle === "pixel"
      ? tokens.shadowOffset > 0
        ? `inset 2px 2px 0px rgba(255,255,255,0.22), inset -2px -2px 0px rgba(0,0,0,0.14), var(--fin-shadow, 4px 4px 0px var(--fin-border, #111827))`
        : "inset 2px 2px 0px rgba(255,255,255,0.22), inset -2px -2px 0px rgba(0,0,0,0.14)"
      : "var(--fin-shadow, 4px 4px 0px var(--fin-border, #111827))";

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (!onClick || event.defaultPrevented) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick();
    }
  };

  return (
    <div
      role={onClick ? "button" : rest.role}
      tabIndex={onClick ? (rest.tabIndex ?? 0) : rest.tabIndex}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      className={clsx(
        "relative",
        getPaddingClass(padding, isCompact),
        isClickable && [
          "cursor-pointer select-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fin-accent,#7C3AED)]",
          allowMotion &&
            "motion-safe:transition-[transform,box-shadow] motion-safe:duration-100 motion-safe:hover:-translate-x-0.5 motion-safe:hover:-translate-y-0.5 motion-safe:active:[transform:translate(var(--fin-shadow-offset,4px),var(--fin-shadow-offset,4px))] motion-safe:active:[box-shadow:none]",
        ],
        className
      )}
      style={{
        ...backgroundStyle,
        borderWidth: "var(--fin-border-width, 3px)",
        borderStyle: "solid",
        borderColor: "var(--fin-border, #111827)",
        borderRadius: radius,
        boxShadow: pixelStepShadow,
        fontFamily: "var(--fin-font-body, sans-serif)",
        ...style,
      }}
      {...rest}
    >
      {/* Crisp 4-corner pixel step studs when borderStyle === "pixel" */}
      {tokens.borderStyle === "pixel" ? (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 h-1 w-1"
            style={{ backgroundColor: "var(--fin-border, #111827)" }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-0 h-1 w-1"
            style={{ backgroundColor: "var(--fin-border, #111827)" }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-1 w-1"
            style={{ backgroundColor: "var(--fin-border, #111827)" }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-1 w-1"
            style={{ backgroundColor: "var(--fin-border, #111827)" }}
          />
        </>
      ) : null}
      {children}
    </div>
  );
}
