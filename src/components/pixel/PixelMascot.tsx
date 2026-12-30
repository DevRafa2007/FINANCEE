"use client";

import React from "react";
import clsx from "clsx";
import type { ThemeTokens } from "@/lib/domain/theme";
import { useTheme } from "@/components/theme/ThemeProvider";

export interface PixelMascotProps {
  mascot: ThemeTokens["mascot"];
  size?: number;
  speech?: string;
  className?: string;
}

interface ColorRun {
  x: number;
  y: number;
  w: number;
  fill: string;
}

interface MascotSpriteDefinition {
  label: string;
  bg: string;
  palette: Record<string, string>;
  grid: readonly string[];
}

const MASCOT_SPRITES: Record<
  Exclude<ThemeTokens["mascot"], "frog">,
  MascotSpriteDefinition
> = {
  cat: {
    label: "Mascote Gato Financee",
    bg: "#FEF3C7",
    palette: {
      k: "#1E1B2E", // dark outline
      o: "#F59E0B", // ginger fur
      d: "#D97706", // ginger shadow
      c: "#FFFBEB", // cream fur
      p: "#F472B6", // pink nose & inner ear
      e: "#10B981", // bright emerald eyes
      w: "#FFFFFF", // eye highlight
      r: "#EF4444", // collar
      g: "#FACC15", // gold bell
    },
    grid: [
      "................",
      "..kk........kk..",
      ".kook......kook.",
      ".kopk.kkkk.kpok.",
      ".kopkkoodokkpok.",
      ".koooooddoooook.",
      ".kooooooooooook.",
      ".kooekooookeook.",
      ".koowkoooowkook.",
      ".koocccppcccook.",
      "..kocccccccook..",
      "...kkrrrrrrkk...",
      "..koorkggrkook..",
      "..kocckrrkccok..",
      "...kkk....kkk...",
      "................",
    ],
  },
  dragon: {
    label: "Mascote Dragao Financee",
    bg: "#E0F2FE",
    palette: {
      k: "#0F172A", // outline
      g: "#10B981", // emerald scales
      d: "#047857", // deep green shade
      l: "#6EE7B7", // mint highlight
      y: "#FACC15", // gold horns & belly
      a: "#F59E0B", // amber eye
      w: "#FFFFFF", // eye sparkle
      t: "#38BDF8", // wing accent
    },
    grid: [
      "................",
      "...kk......kk...",
      "..kyyk....kyyk..",
      "...kglkkkklgk...",
      "..kggggggggggk..",
      ".ktkgwkggkwgkktk",
      ".ktkgakggkagkktk",
      ".kdkgggggggggkdk",
      "..kggdggggdggk..",
      "...kkggggggkk...",
      "..kggkyyyykgdk..",
      ".ktggkyyyyggdtk.",
      "..kddkyyyyddkk..",
      "...kkkggggkkk...",
      "...kddk..kddk...",
      "................",
    ],
  },
  kangaroo: {
    label: "Mascote Canguru Financee",
    bg: "#FFEDD5",
    palette: {
      k: "#29180D", // outline
      b: "#D97706", // warm ochre fur
      d: "#B45309", // deeper fur shade
      c: "#FEF3C7", // cream snout & pouch
      p: "#FB7185", // inner ear
      w: "#FFFFFF", // eye shine
      g: "#FACC15", // gold coin in pouch
    },
    grid: [
      "................",
      "...kk......kk...",
      "..kbpk....kpbk..",
      "..kbpk....kpbk..",
      "...kbbkkkkbbk...",
      "..kbbbbbbbbbbk..",
      "..kbbwkbbkwbbk..",
      "..kbbkkbbkkbbk..",
      "..kbbccccccbbk..",
      "...kbcckkccbk...",
      "...kbbccccbbk...",
      "..kbbccggccbbk..",
      "..kdbccccccbdk..",
      "..kddkcccckddk..",
      "...kkk....kkk...",
      "................",
    ],
  },
  slime: {
    label: "Mascote Slime Financee",
    bg: "#ECFEFF",
    palette: {
      k: "#0F172A", // outline
      b: "#38BDF8", // bright aqua body
      d: "#0284C7", // deep blue bottom shade
      l: "#BAE6FD", // sky highlight
      w: "#FFFFFF", // glossy shine
      p: "#F472B6", // cute blush
    },
    grid: [
      "................",
      "................",
      "......kkkk......",
      "....kkllllkk....",
      "...kllwwllllk...",
      "..kllwbbbbbbbk..",
      ".kllbbbbbbbbbbk.",
      ".kbbbbbbbbbbbbk.",
      ".kbbbkbbbbkbbbk.",
      ".kbbbkbbbbkbbbk.",
      ".kbbpbbbbbbpbbk.",
      ".kddbbbbbbbbddk.",
      ".kddddbbbbddddk.",
      "..kddddddddddk..",
      "...kkkkkkkkkk...",
      "................",
    ],
  },
};

function compileMascotRuns(def: MascotSpriteDefinition): readonly ColorRun[] {
  const runs: ColorRun[] = [];
  for (let y = 0; y < def.grid.length; y += 1) {
    const row = def.grid[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      const fill = def.palette[ch];
      if (!fill) {
        x += 1;
        continue;
      }
      let w = 1;
      while (x + w < row.length && row[x + w] === ch) {
        w += 1;
      }
      runs.push({ x, y, w, fill });
      x += w;
    }
  }
  return runs;
}

const COMPILED_MASCOTS: Record<
  Exclude<ThemeTokens["mascot"], "frog">,
  readonly ColorRun[]
> = {
  cat: compileMascotRuns(MASCOT_SPRITES.cat),
  dragon: compileMascotRuns(MASCOT_SPRITES.dragon),
  kangaroo: compileMascotRuns(MASCOT_SPRITES.kangaroo),
  slime: compileMascotRuns(MASCOT_SPRITES.slime),
};

export function PixelMascot({
  mascot,
  size = 64,
  speech,
  className,
}: PixelMascotProps) {
  const { tokens } = useTheme();
  const radius =
    tokens.borderStyle === "rounded"
      ? "12px"
      : tokens.borderStyle === "brutal"
        ? "6px"
        : "0px";

  const frameStyle: React.CSSProperties = {
    width: size,
    height: size,
    borderWidth: "var(--fin-border-width, 3px)",
    borderStyle: "solid",
    borderColor: "var(--fin-border, #111827)",
    borderRadius: radius,
    boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
    backgroundColor:
      mascot === "frog" ? "var(--fin-surface-alt, #FEF3C7)" : MASCOT_SPRITES[mascot].bg,
  };

  const renderSprite = () => {
    if (mascot === "frog") {
      return (
        <img
          src="/sprites/mascot-frog.jpg"
          alt="Mascote Sapo Financee"
          width={size}
          height={size}
          className="h-full w-full block select-none"
          style={{
            imageRendering: "pixelated",
            objectFit: "cover",
          }}
        />
      );
    }

    const def = MASCOT_SPRITES[mascot];
    const runs = COMPILED_MASCOTS[mascot];

    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        shapeRendering="crispEdges"
        role="img"
        aria-label={def.label}
        className="h-full w-full block select-none"
      >
        {runs.map((run, idx) => (
          <rect
            key={`${mascot}-${idx}`}
            x={run.x}
            y={run.y}
            width={run.w}
            height={1}
            fill={run.fill}
          />
        ))}
      </svg>
    );
  };

  return (
    <div
      className={clsx(
        "inline-flex items-center gap-3 max-w-full",
        className
      )}
    >
      <div
        className={clsx(
          "relative shrink-0 overflow-hidden",
          tokens.motionMode === "normal" &&
            "transition-transform duration-150 motion-safe:hover:-translate-y-0.5"
        )}
        style={frameStyle}
      >
        {renderSprite()}
      </div>

      {speech ? (
        <div
          role="status"
          className="relative px-3.5 py-2.5 text-sm leading-snug"
          style={{
            backgroundColor: "var(--fin-surface, #FFFFFF)",
            color: "var(--fin-text, #111827)",
            borderWidth: "var(--fin-border-width, 3px)",
            borderStyle: "solid",
            borderColor: "var(--fin-border, #111827)",
            borderRadius: radius,
            boxShadow: "var(--fin-shadow, 4px 4px 0px #111827)",
            fontFamily: "var(--fin-font-body, sans-serif)",
          }}
        >
          {/* Pixel dialog pointer */}
          <span
            aria-hidden="true"
            className="absolute -left-2 top-1/2 -translate-y-1/2 block h-3 w-3 rotate-45"
            style={{
              backgroundColor: "var(--fin-surface, #FFFFFF)",
              borderLeftWidth: "var(--fin-border-width, 3px)",
              borderBottomWidth: "var(--fin-border-width, 3px)",
              borderLeftStyle: "solid",
              borderBottomStyle: "solid",
              borderColor: "var(--fin-border, #111827)",
            }}
          />
          <p className="relative z-10 m-0 font-medium">{speech}</p>
        </div>
      ) : null}
    </div>
  );
}
