import { createContext, useContext } from "react";
import { getLook, getPalette, looks, palettes, type Look, type Palette, type StyleId } from "../theme";
import type { StylePackData } from "../types";

export type MotionId = "light" | "standard" | "strong";

export interface MotionConfig {
  distance: number;
  wipe: number;
  rise: { stiffness: number; damping: number; mass: number };
  pop: { stiffness: number; damping: number; mass: number };
}

export const motions: Record<MotionId, MotionConfig> = {
  light: {
    distance: 0.72,
    wipe: 1.25,
    rise: { stiffness: 105, damping: 220, mass: 0.9 },
    pop: { stiffness: 90, damping: 20, mass: 0.8 },
  },
  standard: {
    distance: 1,
    wipe: 1,
    rise: { stiffness: 130, damping: 200, mass: 0.9 },
    pop: { stiffness: 110, damping: 14, mass: 0.7 },
  },
  strong: {
    distance: 1.28,
    wipe: 0.72,
    rise: { stiffness: 170, damping: 18, mass: 0.9 },
    pop: { stiffness: 150, damping: 9, mass: 0.65 },
  },
};

export const getMotion = (id?: string): MotionConfig =>
  motions[(id as MotionId) in motions ? (id as MotionId) : "standard"];

const FONT_KEYWORDS: Record<string, string> = {
  sans: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Source Han Sans SC", sans-serif',
  serif: '"Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif',
  mono: '"Cascadia Mono", Consolas, "Courier New", "Microsoft YaHei", monospace',
  grotesk: '"Helvetica Neue", Arial, "Microsoft YaHei", "PingFang SC", sans-serif',
  heavy: '"Arial Black", Impact, "Microsoft YaHei", "Noto Sans SC", sans-serif',
  rounded: '"Segoe UI Variable", "Microsoft YaHei UI", "PingFang SC", sans-serif',
};

const resolvePackFont = (value: unknown, fallback: string): string => {
  const raw = String(value || "").trim();
  if (!raw) return fallback;
  return FONT_KEYWORDS[raw.toLowerCase()] || raw;
};

export interface StyleConfig {
  id: StyleId | string;
  palette: Palette;
  look: Look;
  motion: MotionConfig;
}

export const StyleContext = createContext<StyleConfig>({
  id: "amber",
  palette: palettes.amber,
  look: looks.amber,
  motion: motions.standard,
});

export const useStyle = () => useContext(StyleContext);

export const resolveStyle = (style?: { id?: string; motion?: string; pack?: StylePackData | null }): StyleConfig => {
  const pack = style?.pack;
  if (pack && typeof pack === "object") {
    const basePalette = palettes.amber;
    const baseLook = looks.amber;
    const rawLook = pack.look || {};
    const rawPalette = pack.palette || {};
    const displayFont = resolvePackFont(rawLook.displayFont, baseLook.displayFont);
    return {
      id: String(pack.id || style?.id || "custom"),
      palette: {
        ...basePalette,
        ...rawPalette,
        font: resolvePackFont(rawPalette.font, displayFont),
      },
      look: {
        ...baseLook,
        ...rawLook,
        displayFont,
      },
      motion: getMotion(style?.motion),
    };
  }
  return {
    id: (style?.id as StyleId) in palettes ? (style?.id as StyleId) : "amber",
    palette: getPalette(style?.id),
    look: getLook(style?.id),
    motion: getMotion(style?.motion),
  };
};
