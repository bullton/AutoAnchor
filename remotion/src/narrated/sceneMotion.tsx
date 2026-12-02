import React, { createContext, useContext } from "react";
import type { SceneFocal } from "../types";

export interface SceneMotion {
  id?: string;
  name?: string;
  enter?: string;
  exit?: string;
  photo?: string;
  title?: string;
  body?: string;
  accent?: string;
  intensity?: number;
  pace?: string;
  source?: string;
  prompt?: string;
}

interface DirectorMotionContextValue {
  motion: SceneMotion | null;
  pace?: string;
  focal?: SceneFocal;
  isFirst?: boolean;
  mastheadTitle?: string;
  pinMasthead?: boolean;
}

const MotionContext = createContext<DirectorMotionContextValue>({
  motion: null,
  pace: undefined,
  focal: undefined,
  isFirst: false,
  mastheadTitle: "",
  pinMasthead: false,
});

export const MotionProvider: React.FC<{
  motion?: SceneMotion | null;
  pace?: string;
  focal?: SceneFocal;
  isFirst?: boolean;
  mastheadTitle?: string;
  pinMasthead?: boolean;
  children: React.ReactNode;
}> = ({ motion, pace, focal, isFirst = false, mastheadTitle = "", pinMasthead = false, children }) => (
  <MotionContext.Provider value={{ motion: motion || null, pace, focal, isFirst, mastheadTitle, pinMasthead }}>
    {children}
  </MotionContext.Provider>
);

export const useSceneMotion = () => useContext(MotionContext).motion;
export const useScenePace = () => useContext(MotionContext).pace;
export const useSceneFocal = () => useContext(MotionContext).focal;
export const useIsFirstScene = () => Boolean(useContext(MotionContext).isFirst);
export const useMastheadInfo = () => {
  const ctx = useContext(MotionContext);
  return {
    mastheadTitle: String(ctx.mastheadTitle || ""),
    pinMasthead: Boolean(ctx.pinMasthead),
  };
};

const normTitleText = (text: string) =>
  String(text || "")
    .replace(/[\s，,。！？!?；;：:、“”"'‘’（）()《》<>·—\-]/g, "")
    .toLowerCase();

export function titlesOverlap(a: string, b: string): boolean {
  const na = normTitleText(a);
  const nb = normTitleText(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  if (na.length < 4 || nb.length < 4) return false;
  const setA = new Set(Array.from(na));
  const charsB = Array.from(nb);
  let hits = 0;
  for (const ch of charsB) {
    if (setA.has(ch)) hits += 1;
  }
  const ratio = hits / Math.min(setA.size, new Set(charsB).size);
  return ratio >= 0.45;
}
export const useEffectivePace = () => {
  const ctx = useContext(MotionContext);
  return ctx.motion?.pace || ctx.pace || "steady";
};

export const motionIntensity = (motion?: SceneMotion | null): number => {
  const n = Number(motion?.intensity);
  return Number.isFinite(n) ? Math.min(1.5, Math.max(0.5, n)) : 1;
};

/** 节奏系数：fast 更短，calm 更长（若未设独立动效 pace，则继承导演 pace） */
export const motionSpeed = (motion?: SceneMotion | null, scenePace?: string): number => {
  const effective = motion?.pace || scenePace || "steady";
  if (effective === "fast") return 0.72;
  if (effective === "calm") return 1.28;
  return 1;
};

export interface FocalProfile {
  focal: SceneFocal;
  photoDimScale: number;
  photoZoomBoost: number;
  titleDelay: number;
  titleOpacity: number;
  bodyDelay: number;
  numberDelay: number;
  numberBounce: number;
  keywordLeadFrames: number;
}

export const focalProfile = (focal?: SceneFocal): FocalProfile => {
  switch (focal) {
    case "photo":
      return {
        focal: "photo",
        photoDimScale: 0.65,
        photoZoomBoost: 1.35,
        titleDelay: 10,
        titleOpacity: 1,
        bodyDelay: 10,
        numberDelay: 0,
        numberBounce: 1,
        keywordLeadFrames: 0,
      };
    case "number":
      return {
        focal: "number",
        photoDimScale: 1,
        photoZoomBoost: 1,
        titleDelay: 2,
        titleOpacity: 1,
        bodyDelay: -4,
        numberDelay: -6,
        numberBounce: 1.07,
        keywordLeadFrames: 0,
      };
    case "quote":
      return {
        focal: "quote",
        photoDimScale: 1,
        photoZoomBoost: 1,
        titleDelay: 2,
        titleOpacity: 0.72,
        bodyDelay: 0,
        numberDelay: 0,
        numberBounce: 1,
        keywordLeadFrames: 0,
      };
    case "keyword":
      return {
        focal: "keyword",
        photoDimScale: 1,
        photoZoomBoost: 1,
        titleDelay: 2,
        titleOpacity: 1,
        bodyDelay: -2,
        numberDelay: 0,
        numberBounce: 1,
        keywordLeadFrames: 6,
      };
    case "title":
    default:
      return {
        focal: "title",
        photoDimScale: 1,
        photoZoomBoost: 1,
        titleDelay: 0,
        titleOpacity: 1,
        bodyDelay: 6,
        numberDelay: 0,
        numberBounce: 1,
        keywordLeadFrames: 0,
      };
  }
};
