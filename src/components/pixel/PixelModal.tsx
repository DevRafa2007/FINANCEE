"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { useTheme } from "@/components/theme/ThemeProvider";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelIcon, type PixelIconName } from "@/components/pixel/PixelIcon";

export interface PixelModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: PixelIconName;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  className?: string;
}

export function PixelModal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  children,
  footer,
  maxWidthClass = "sm:max-w-lg",
  className,
}: PixelModalProps) {
  const { tokens } = useTheme();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    dialogRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || !mounted) return null;

  const radiusClass =
    tokens.borderStyle === "rounded"
      ? "rounded-t-2xl sm:rounded-2xl"
      : tokens.borderStyle === "brutal"
        ? "rounded-t-lg sm:rounded-lg"
        : "rounded-none";

  const allowMotion = tokens.motionMode !== "off";

  const modalContent = (
    <div
      className={clsx(
        "fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4",
        "bg-black/55 backdrop-blur-[2px]"
      )}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={clsx(
          "relative flex w-full flex-col max-h-[92dvh] sm:max-h-[86dvh] overflow-hidden outline-none",
          radiusClass,
          allowMotion && "motion-safe:transition-transform motion-safe:duration-150",
          maxWidthClass,
          className
        )}
        style={{
          backgroundColor: "var(--fin-surface, #FFFFFF)",
          color: "var(--fin-text, #111827)",
          borderWidth: "var(--fin-border-width, 3px)",
          borderStyle: "solid",
          borderColor: "var(--fin-border, #111827)",
          boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
          fontFamily: "var(--fin-font-body, sans-serif)",
        }}
      >
        {/* Mobile bottom-sheet pixel grab bar */}
        <div
          aria-hidden="true"
          className="flex sm:hidden justify-center pt-2.5 pb-1"
        >
          <span
            className="block h-1.5 w-12"
            style={{
              backgroundColor: "var(--fin-border, #111827)",
              opacity: 0.35,
            }}
          />
        </div>

        {/* Header */}
        <header
          className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5 sm:py-4"
          style={{
            backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
            borderBottomWidth: "var(--fin-border-width, 3px)",
            borderBottomStyle: "solid",
            borderBottomColor: "var(--fin-border, #111827)",
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {icon ? (
              <span
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center"
                style={{
                  backgroundColor: "var(--fin-primary, #EC4899)",
                  color: "var(--fin-primary-text, #111827)",
                  borderWidth: "2px",
                  borderStyle: "solid",
                  borderColor: "var(--fin-border, #111827)",
                  borderRadius: tokens.borderStyle === "rounded" ? "8px" : "0px",
                }}
              >
                <PixelIcon name={icon} size={18} />
              </span>
            ) : null}
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-base sm:text-lg font-bold leading-tight truncate"
                style={{ fontFamily: "var(--fin-font-heading, monospace)" }}
              >
                {title}
              </h2>
              {subtitle ? (
                <p
                  className="mt-0.5 text-xs truncate"
                  style={{ color: "var(--fin-text-muted, #4B5563)" }}
                >
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>

          <PixelButton
            variant="ghost"
            size="sm"
            icon="x"
            onClick={onClose}
            aria-label="Fechar janela"
            className="shrink-0 -mr-1 -mt-1"
          />
        </header>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
          {children}
        </div>

        {/* Optional footer */}
        {footer ? (
          <footer
            className="px-4 py-3 sm:px-5 sm:py-4"
            style={{
              backgroundColor: "var(--fin-surface-alt, #FEF3C7)",
              borderTopWidth: "var(--fin-border-width, 3px)",
              borderTopStyle: "solid",
              borderTopColor: "var(--fin-border, #111827)",
            }}
          >
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
