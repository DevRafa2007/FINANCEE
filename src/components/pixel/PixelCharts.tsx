"use client";

import React, { useId } from "react";
import clsx from "clsx";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelIcon } from "@/components/pixel/PixelIcon";

export interface PixelChartPoint {
  label: string;
  value: number;
  secondaryValue?: number;
  color?: string;
  meta?: string;
}

export interface PixelStepLineChartProps {
  data: ReadonlyArray<PixelChartPoint>;
  height?: number;
  color?: string;
  secondaryColor?: string;
  valueLabel?: string;
  secondaryLabel?: string;
  formatValue?: (value: number) => string;
  emptyMessage?: string;
  className?: string;
}

export interface PixelBarChartProps {
  data: ReadonlyArray<PixelChartPoint>;
  height?: number;
  color?: string;
  secondaryColor?: string;
  valueLabel?: string;
  secondaryLabel?: string;
  formatValue?: (value: number) => string;
  emptyMessage?: string;
  className?: string;
}

const BRL_FORMATTER = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 2,
});

function defaultFormatBrl(value: number): string {
  return BRL_FORMATTER.format(value);
}

function formatAxisTick(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(value));
}

interface TooltipPayloadEntry {
  name?: string;
  value?: number | string;
  color?: string;
  payload?: PixelChartPoint;
}

interface PixelTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<TooltipPayloadEntry>;
  label?: string;
  formatValue: (value: number) => string;
}

function PixelChartTooltip({
  active,
  payload,
  label,
  formatValue,
}: PixelTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const meta = payload[0]?.payload?.meta;

  return (
    <div
      className="px-3 py-2 text-xs"
      style={{
        backgroundColor: "var(--fin-surface, #FFFFFF)",
        color: "var(--fin-text, #111827)",
        borderWidth: "var(--fin-border-width, 3px)",
        borderStyle: "solid",
        borderColor: "var(--fin-border, #111827)",
        borderRadius: "var(--fin-border-radius, 0px)",
        boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
        fontFamily: "var(--fin-font-body, sans-serif)",
      }}
    >
      <p
        className="font-bold mb-1"
        style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
      >
        {label}
      </p>
      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const numeric =
            typeof entry.value === "number"
              ? entry.value
              : Number(entry.value ?? 0);
          return (
            <div
              key={`${entry.name ?? "val"}-${idx}`}
              className="flex items-center justify-between gap-3 tabular-nums"
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 shrink-0"
                  style={{
                    backgroundColor: entry.color ?? "var(--fin-primary, #EC4899)",
                    border: "1px solid var(--fin-border, #111827)",
                  }}
                />
                <span style={{ color: "var(--fin-text-muted, #4B5563)" }}>
                  {entry.name ?? "Valor"}
                </span>
              </span>
              <span className="font-bold">{formatValue(numeric)}</span>
            </div>
          );
        })}
      </div>
      {meta ? (
        <p
          className="mt-1 pt-1 text-[11px]"
          style={{
            color: "var(--fin-text-muted, #4B5563)",
            borderTop: "1px dashed var(--fin-border, #111827)",
          }}
        >
          {meta}
        </p>
      ) : null}
    </div>
  );
}

function ChartEmptyState({
  message,
  height,
}: {
  message: string;
  height: number;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 text-center px-4"
      style={{
        height,
        color: "var(--fin-text-muted, #4B5563)",
        fontFamily: "var(--fin-font-body, sans-serif)",
      }}
    >
      <PixelIcon name="chart" size={24} />
      <p className="text-xs font-medium m-0">{message}</p>
    </div>
  );
}

export function PixelStepLineChart({
  data,
  height = 220,
  color = "var(--fin-income-color, #15803D)",
  secondaryColor = "var(--fin-mp-color, #2563EB)",
  valueLabel = "Saldo",
  secondaryLabel = "Meta",
  formatValue = defaultFormatBrl,
  emptyMessage = "Sem dados para exibir no grafico ainda.",
  className,
}: PixelStepLineChartProps) {
  const { tokens } = useTheme();
  const gradientId = useId().replace(/:/g, "");

  if (data.length === 0) {
    return <ChartEmptyState message={emptyMessage} height={height} />;
  }

  const mutableData = data.map((point) => ({ ...point }));
  const hasSecondary = data.some(
    (point) => typeof point.secondaryValue === "number"
  );
  const animate = tokens.motionMode === "normal";

  return (
    <div className={clsx("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={mutableData}
          margin={{ top: 10, right: 10, left: -12, bottom: 2 }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.38} />
              <stop offset="95%" stopColor={color} stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="4 4"
            vertical={false}
            stroke="var(--fin-border, #111827)"
            strokeOpacity={0.2}
          />
          <XAxis
            dataKey="label"
            tick={{
              fill: "var(--fin-text-muted, #4B5563)",
              fontSize: 11,
              fontFamily: "var(--fin-font-body, sans-serif)",
            }}
            tickLine={false}
            axisLine={{ stroke: "var(--fin-border, #111827)", strokeWidth: 2 }}
          />
          <YAxis
            tickFormatter={formatAxisTick}
            tick={{
              fill: "var(--fin-text-muted, #4B5563)",
              fontSize: 11,
              fontFamily: "var(--fin-font-body, sans-serif)",
            }}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            content={<PixelChartTooltip formatValue={formatValue} />}
            cursor={{
              stroke: "var(--fin-border, #111827)",
              strokeWidth: 2,
              strokeDasharray: "3 3",
            }}
          />
          <Area
            type="stepAfter"
            dataKey="value"
            name={valueLabel}
            stroke={color}
            strokeWidth={3}
            fill={`url(#${gradientId})`}
            isAnimationActive={animate}
            activeDot={{
              r: 5,
              fill: color,
              stroke: "var(--fin-border, #111827)",
              strokeWidth: 2,
            }}
          />
          {hasSecondary ? (
            <Area
              type="stepAfter"
              dataKey="secondaryValue"
              name={secondaryLabel}
              stroke={secondaryColor}
              strokeWidth={2}
              strokeDasharray="4 4"
              fill="none"
              isAnimationActive={animate}
              activeDot={{
                r: 4,
                fill: secondaryColor,
                stroke: "var(--fin-border, #111827)",
                strokeWidth: 2,
              }}
            />
          ) : null}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PixelBarChart({
  data,
  height = 220,
  color = "var(--fin-primary, #EC4899)",
  secondaryColor = "var(--fin-mp-color, #2563EB)",
  valueLabel = "Total",
  secondaryLabel = "Previsto",
  formatValue = defaultFormatBrl,
  emptyMessage = "Sem dados para exibir no grafico ainda.",
  className,
}: PixelBarChartProps) {
  const { tokens } = useTheme();

  if (data.length === 0) {
    return <ChartEmptyState message={emptyMessage} height={height} />;
  }

  const mutableData = data.map((point) => ({ ...point }));
  const hasSecondary = data.some(
    (point) => typeof point.secondaryValue === "number"
  );
  const animate = tokens.motionMode === "normal";

  return (
    <div className={clsx("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={mutableData}
          margin={{ top: 10, right: 10, left: -12, bottom: 2 }}
          barCategoryGap="20%"
        >
          <CartesianGrid
            strokeDasharray="4 4"
            vertical={false}
            stroke="var(--fin-border, #111827)"
            strokeOpacity={0.2}
          />
          <XAxis
            dataKey="label"
            tick={{
              fill: "var(--fin-text-muted, #4B5563)",
              fontSize: 11,
              fontFamily: "var(--fin-font-body, sans-serif)",
            }}
            tickLine={false}
            axisLine={{ stroke: "var(--fin-border, #111827)", strokeWidth: 2 }}
          />
          <YAxis
            tickFormatter={formatAxisTick}
            tick={{
              fill: "var(--fin-text-muted, #4B5563)",
              fontSize: 11,
              fontFamily: "var(--fin-font-body, sans-serif)",
            }}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            content={<PixelChartTooltip formatValue={formatValue} />}
            cursor={{ fill: "var(--fin-surface-alt, #FEF3C7)", fillOpacity: 0.45 }}
          />
          <Bar
            dataKey="value"
            name={valueLabel}
            fill={color}
            stroke="var(--fin-border, #111827)"
            strokeWidth={2}
            radius={[0, 0, 0, 0]}
            isAnimationActive={animate}
          >
            {mutableData.map((entry, idx) => (
              <Cell
                key={`cell-${entry.label}-${idx}`}
                fill={entry.color ?? color}
              />
            ))}
          </Bar>
          {hasSecondary ? (
            <Bar
              dataKey="secondaryValue"
              name={secondaryLabel}
              fill={secondaryColor}
              stroke="var(--fin-border, #111827)"
              strokeWidth={2}
              radius={[0, 0, 0, 0]}
              isAnimationActive={animate}
            />
          ) : null}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
