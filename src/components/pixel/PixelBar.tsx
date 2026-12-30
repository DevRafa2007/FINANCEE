"use client";

import React from "react";
import clsx from "clsx";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";

export interface PixelBarProps {
  value: number;
  max?: number;
  color?: string;
  label?: string;
  rightLabel?: string;
  segments?: number;
  height?: number;
  pulse?: boolean;
  icon?: PixelIconName;
  className?: string;
}

export function PixelBar({
  value,
  max = 100,
  color = "var(--fin-hp-color, #DC2626)",
  label,
  rightLabel,
  segments = 10,
  height = 18,
  pulse = false,
  icon,
  className,
}: PixelBarProps) {
  const { tokens } = useTheme();
  const safeMax = max > 0 ? max : 100;
  const clampedValue = Math.max(0, Math.min(value, safeMax));
  const ratio = clampedValue / safeMax;
  const percent = Math.round(ratio * 100);
  const safeSegments = Math.max(1, Math.min(30, Math.round(segments)));

  const radius =
    tokens.borderStyle === "rounded"
      ? "8px"
      : tokens.borderStyle === "brutal"
        ? "4px"
        : "0px";

  const shouldPulse = pulse && tokens.motionMode === "normal";

  return (
    <div className={clsx("w-full space-y-1.5", className)}>
      {label || rightLabel || icon ? (
        <div
          className="flex items-center justify-between gap-2 text-xs font-bold"
          style={{
            color: "var(--fin-text, #111827)",
            fontFamily: "var(--fin-font-body, sans-serif)",
          }}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            {icon ? (
              <PixelIcon
                name={icon}
                size={15}
                color={color}
                className="shrink-0"
              />
            ) : null}
            {label ? <span className="truncate">{label}</span> : null}
          </span>
          {rightLabel ? (
            <span
              className="shrink-0 tabular-nums"
              style={{ color: "var(--fin-text-muted, #4B5563)" }}
            >
              {rightLabel}
            </span>
          ) : null}
        </div>
      ) : null}

      <div
        role="progressbar"
        aria-label={label ?? "Barra de progresso"}
        aria-valuenow={Math.round(clampedValue)}
        aria-valuemin={0}
        aria-valuemax={Math.round(safeMax)}
        aria-valuetext={rightLabel ?? `${percent}%`}
        className={clsx(
          "relative flex w-full overflow-hidden p-[2px] gap-[2px]",
          shouldPulse && "motion-safe:animate-pulse"
        )}
        style={{
          height,
          backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
          borderWidth: "var(--fin-border-width, 3px)",
          borderStyle: "solid",
          borderColor: pulse
            ? color
            : "var(--fin-border, #111827)",
          borderRadius: radius,
        }}
      >
        {Array.from({ length: safeSegments }, (_, index) => {
          const segStart = index / safeSegments;
          const segSpan = 1 / safeSegments;
          const fillFraction = Math.max(
            0,
            Math.min(1, (ratio - segStart) / segSpan)
          );

          return (
            <div
              key={index}
              className="relative flex-1 h-full overflow-hidden"
              style={{
                backgroundColor: "rgba(0, 0, 0, 0.08)",
              }}
            >
              {fillFraction > 0 ? (
                <div
                  className={clsx(
                    "relative h-full",
                    tokens.motionMode === "normal" &&
                      "motion-safe:transition-[width] motion-safe:duration-200"
                  )}
                  style={{
                    width: `${Math.round(fillFraction * 100)}%`,
                    backgroundColor: color,
                  }}
                >
                  {/* 16-bit top pixel shine */}
                  <span
                    aria-hidden="true"
                    className="block w-full h-[3px]"
                    style={{ backgroundColor: "rgba(255, 255, 255, 0.32)" }}
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
