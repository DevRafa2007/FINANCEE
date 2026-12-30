"use client";

import React, { useId } from "react";
import clsx from "clsx";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";

interface BaseFieldProps {
  label?: string;
  helperText?: string;
  error?: string;
  containerClassName?: string;
}

export interface PixelInputProps
  extends React.InputHTMLAttributes<HTMLInputElement>,
    BaseFieldProps {
  icon?: PixelIconName;
}

export interface PixelSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface PixelSelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement>,
    BaseFieldProps {
  options?: ReadonlyArray<PixelSelectOption>;
}

export interface PixelTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    BaseFieldProps {}

function useFieldRadius(): string {
  const { tokens } = useTheme();
  if (tokens.borderStyle === "rounded") return "12px";
  if (tokens.borderStyle === "brutal") return "var(--fin-border-radius, 6px)";
  return "0px";
}

function FieldLabel({
  htmlFor,
  label,
  required,
}: {
  htmlFor: string;
  label?: string;
  required?: boolean;
}) {
  if (!label) return null;
  return (
    <label
      htmlFor={htmlFor}
      className="block text-xs font-bold tracking-wide uppercase mb-1.5"
      style={{
        color: "var(--fin-text, #111827)",
        fontFamily: "var(--fin-font-body, sans-serif)",
      }}
    >
      {label}
      {required ? (
        <span
          className="ml-1"
          style={{ color: "var(--fin-expense-color, #B91C1C)" }}
          aria-hidden="true"
        >
          *
        </span>
      ) : null}
    </label>
  );
}

function FieldFeedback({
  helperId,
  errorId,
  helperText,
  error,
}: {
  helperId: string;
  errorId: string;
  helperText?: string;
  error?: string;
}) {
  if (error) {
    return (
      <p
        id={errorId}
        role="alert"
        className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold"
        style={{ color: "var(--fin-expense-color, #B91C1C)" }}
      >
        <PixelIcon name="alert" size={14} className="shrink-0" />
        <span>{error}</span>
      </p>
    );
  }
  if (helperText) {
    return (
      <p
        id={helperId}
        className="mt-1.5 text-xs"
        style={{ color: "var(--fin-text-muted, #4B5563)" }}
      >
        {helperText}
      </p>
    );
  }
  return null;
}

export function PixelInput({
  label,
  helperText,
  error,
  icon,
  containerClassName,
  className,
  style,
  id,
  required,
  ...rest
}: PixelInputProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const helperId = `${fieldId}-helper`;
  const errorId = `${fieldId}-error`;
  const radius = useFieldRadius();

  const describedBy = error
    ? errorId
    : helperText
      ? helperId
      : undefined;

  return (
    <div className={clsx("w-full", containerClassName)}>
      <FieldLabel htmlFor={fieldId} label={label} required={required} />
      <div className="relative flex items-center">
        {icon ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 flex items-center"
            style={{ color: "var(--fin-text-muted, #4B5563)" }}
          >
            <PixelIcon name={icon} size={16} />
          </span>
        ) : null}
        <input
          id={fieldId}
          required={required}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy}
          className={clsx(
            "w-full min-h-[44px] px-3.5 py-2.5 text-sm font-medium",
            "placeholder:opacity-60 disabled:cursor-not-allowed disabled:opacity-55",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fin-accent,#7C3AED)]",
            icon && "pl-10",
            className
          )}
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            color: "var(--fin-text, #111827)",
            borderWidth: "var(--fin-border-width, 3px)",
            borderStyle: "solid",
            borderColor: error
              ? "var(--fin-expense-color, #B91C1C)"
              : "var(--fin-border, #111827)",
            borderRadius: radius,
            fontFamily: "var(--fin-font-body, sans-serif)",
            ...style,
          }}
          {...rest}
        />
      </div>
      <FieldFeedback
        helperId={helperId}
        errorId={errorId}
        helperText={helperText}
        error={error}
      />
    </div>
  );
}

export function PixelSelect({
  label,
  helperText,
  error,
  options,
  children,
  containerClassName,
  className,
  style,
  id,
  required,
  ...rest
}: PixelSelectProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const helperId = `${fieldId}-helper`;
  const errorId = `${fieldId}-error`;
  const radius = useFieldRadius();

  const describedBy = error
    ? errorId
    : helperText
      ? helperId
      : undefined;

  return (
    <div className={clsx("w-full", containerClassName)}>
      <FieldLabel htmlFor={fieldId} label={label} required={required} />
      <div className="relative flex items-center">
        <select
          id={fieldId}
          required={required}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy}
          className={clsx(
            "w-full min-h-[44px] appearance-none cursor-pointer pl-3.5 pr-10 py-2.5 text-sm font-medium",
            "disabled:cursor-not-allowed disabled:opacity-55",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fin-accent,#7C3AED)]",
            className
          )}
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            color: "var(--fin-text, #111827)",
            borderWidth: "var(--fin-border-width, 3px)",
            borderStyle: "solid",
            borderColor: error
              ? "var(--fin-expense-color, #B91C1C)"
              : "var(--fin-border, #111827)",
            borderRadius: radius,
            fontFamily: "var(--fin-font-body, sans-serif)",
            ...style,
          }}
          {...rest}
        >
          {options
            ? options.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  disabled={opt.disabled}
                >
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 flex items-center rotate-90"
          style={{ color: "var(--fin-text, #111827)" }}
        >
          <PixelIcon name="chevron-right" size={16} />
        </span>
      </div>
      <FieldFeedback
        helperId={helperId}
        errorId={errorId}
        helperText={helperText}
        error={error}
      />
    </div>
  );
}

export function PixelTextarea({
  label,
  helperText,
  error,
  containerClassName,
  className,
  style,
  id,
  required,
  rows = 3,
  ...rest
}: PixelTextareaProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const helperId = `${fieldId}-helper`;
  const errorId = `${fieldId}-error`;
  const radius = useFieldRadius();

  const describedBy = error
    ? errorId
    : helperText
      ? helperId
      : undefined;

  return (
    <div className={clsx("w-full", containerClassName)}>
      <FieldLabel htmlFor={fieldId} label={label} required={required} />
      <textarea
        id={fieldId}
        rows={rows}
        required={required}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy}
        className={clsx(
          "w-full min-h-[96px] px-3.5 py-2.5 text-sm font-medium resize-y",
          "placeholder:opacity-60 disabled:cursor-not-allowed disabled:opacity-55",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fin-accent,#7C3AED)]",
          className
        )}
        style={{
          backgroundColor: "var(--fin-surface, #FFFFFF)",
          color: "var(--fin-text, #111827)",
          borderWidth: "var(--fin-border-width, 3px)",
          borderStyle: "solid",
          borderColor: error
            ? "var(--fin-expense-color, #B91C1C)"
            : "var(--fin-border, #111827)",
          borderRadius: radius,
          fontFamily: "var(--fin-font-body, sans-serif)",
          ...style,
        }}
        {...rest}
      />
      <FieldFeedback
        helperId={helperId}
        errorId={errorId}
        helperText={helperText}
        error={error}
      />
    </div>
  );
}
