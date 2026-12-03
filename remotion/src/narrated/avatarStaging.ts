import { shapeAspect, type AvatarFit, type AvatarMotion, type AvatarShape, type LayoutConfig } from "../components/LayoutContext";
import type { AvatarPreset, AvatarZLayer, SceneAvatarCue, SceneData } from "../types";

export const AVATAR_PRESETS: AvatarPreset[] = ["hero-full", "half-split", "corner-pip", "bottom-center", "hidden"];
export const AVATAR_ZLAYERS: AvatarZLayer[] = ["front", "behind-text"];
export const AVATAR_TRANSITION_FRAMES = 12;

export interface AvatarStageState {
  preset: AvatarPreset | "default";
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadiusPx: number;
  borderWidth: number;
  borderColor: string;
  opacity: number;
  zLayer: AvatarZLayer;
  avoid: boolean;
  shape: AvatarShape;
  fit: AvatarFit;
  frame: boolean;
  motion: AvatarMotion;
  xNorm: number;
  yNorm: number;
  widthNorm: number;
  aspect: number;
}

const AVATAR_PRESET_SET = new Set<string>(AVATAR_PRESETS);
const AVATAR_ZLAYER_SET = new Set<string>(AVATAR_ZLAYERS);

const clamp = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

const cubicEaseInOut = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function resolvePresetTarget(
  layout: LayoutConfig,
  sceneAvatar: SceneAvatarCue | null | undefined,
  canvasW: number,
  canvasH: number,
): AvatarStageState {
  const baseAv = layout.avatar;
  const hasAvatar = layout.mode !== "none" && Boolean(baseAv?.src);
  const w = Math.max(240, Number(canvasW) || 1080);
  const h = Math.max(240, Number(canvasH) || 1920);
  const isLandscape = w > h;
  const isThreeFour = !isLandscape && Math.abs(w / h - 0.75) < 0.04;

  const baseBoxWidth = Math.min(w, Math.max(120, (Number(baseAv?.width) || 0.34) * w));
  const baseBoxHeight = baseBoxWidth / shapeAspect(baseAv?.shape || "rounded", Number(baseAv?.aspect) || 0.75);
  const baseLeft = clamp(baseAv?.x, 0, 1, 0.5) * w - baseBoxWidth / 2;
  const baseTop = clamp(baseAv?.y, 0, 1, 0.76) * h - baseBoxHeight / 2;
  const baseRadiusPx =
    baseAv?.shape === "circle" || baseAv?.shape === "ellipse"
      ? Math.round(Math.max(baseBoxWidth, baseBoxHeight) / 2)
      : baseAv?.shape === "rounded"
        ? Math.round(baseBoxWidth * 0.07)
        : 0;

  const baseStage: AvatarStageState = {
    preset: "default",
    left: Math.round(baseLeft),
    top: Math.round(baseTop),
    width: Math.round(baseBoxWidth),
    height: Math.round(baseBoxHeight),
    borderRadiusPx: baseRadiusPx,
    borderWidth: Number(baseAv?.borderWidth) || 0,
    borderColor: baseAv?.borderColor || "#e8a33d",
    opacity: hasAvatar ? 1 : 0,
    zLayer: "front",
    avoid: layout.avoid !== false,
    shape: (baseAv?.shape || "rounded") as AvatarShape,
    fit: (baseAv?.fit || "contain") as AvatarFit,
    frame: baseAv?.frame !== false,
    motion: (baseAv?.motion || "float") as AvatarMotion,
    xNorm: Number(baseAv?.x) || 0.5,
    yNorm: Number(baseAv?.y) || 0.76,
    widthNorm: Number(baseAv?.width) || 0.34,
    aspect: Number(baseAv?.aspect) || 0.75,
  };

  if (!hasAvatar || !sceneAvatar || typeof sceneAvatar !== "object") {
    return baseStage;
  }

  const rawPreset = String(sceneAvatar.preset || "").trim();
  const preset: AvatarPreset | "default" = AVATAR_PRESET_SET.has(rawPreset) ? (rawPreset as AvatarPreset) : "default";
  const zLayer: AvatarZLayer = AVATAR_ZLAYER_SET.has(String(sceneAvatar.zLayer || "").trim())
    ? (String(sceneAvatar.zLayer).trim() as AvatarZLayer)
    : "front";

  if (preset === "hidden") {
    return {
      ...baseStage,
      preset: "hidden",
      opacity: 0,
      avoid: false,
      zLayer,
    };
  }

  let xNorm = baseStage.xNorm;
  let yNorm = baseStage.yNorm;
  let widthNorm = baseStage.widthNorm;
  let shape: AvatarShape = (sceneAvatar.shape || baseStage.shape) as AvatarShape;
  let fit: AvatarFit = baseStage.fit;
  let borderWidth = baseStage.borderWidth;
  let borderRadiusPx = baseRadiusPx;
  let explicitHeight = 0;
  let avoid = layout.avoid !== false;

  if (preset === "hero-full") {
    xNorm = 0.5;
    yNorm = 0.5;
    widthNorm = 1;
    explicitHeight = h;
    shape = "square";
    fit = "cover";
    borderWidth = 0;
    borderRadiusPx = 0;
    avoid = false;
  } else if (preset === "half-split") {
    if (isLandscape) {
      xNorm = 0.76;
      yNorm = 0.52;
      widthNorm = 0.42;
      explicitHeight = Math.round(h * 0.84);
    } else {
      xNorm = 0.5;
      yNorm = isThreeFour ? 0.78 : 0.77;
      widthNorm = isThreeFour ? 0.88 : 0.92;
      explicitHeight = Math.round(h * (isThreeFour ? 0.4 : 0.42));
    }
    shape = (sceneAvatar.shape || "rounded") as AvatarShape;
    fit = "cover";
    borderRadiusPx = 24;
  } else if (preset === "corner-pip") {
    xNorm = isLandscape ? 0.86 : isThreeFour ? 0.8 : 0.79;
    yNorm = isLandscape ? 0.72 : 0.76;
    widthNorm = isLandscape ? 0.2 : isThreeFour ? 0.28 : 0.3;
    shape = (sceneAvatar.shape || "circle") as AvatarShape;
    fit = "cover";
  } else if (preset === "bottom-center") {
    xNorm = 0.5;
    yNorm = isLandscape ? 0.76 : isThreeFour ? 0.79 : 0.78;
    widthNorm = isLandscape ? 0.26 : isThreeFour ? 0.4 : 0.44;
    shape = (sceneAvatar.shape || "rounded") as AvatarShape;
    fit = "contain";
  }

  if (Number.isFinite(Number(sceneAvatar.x))) xNorm = clamp(sceneAvatar.x, 0, 1, xNorm);
  if (Number.isFinite(Number(sceneAvatar.y))) yNorm = clamp(sceneAvatar.y, 0, 1, yNorm);
  if (Number.isFinite(Number(sceneAvatar.width))) widthNorm = clamp(sceneAvatar.width, 0.1, 1, widthNorm);

  const boxWidth = Math.min(w, Math.max(120, widthNorm * w));
  const boxHeight = explicitHeight > 0 ? explicitHeight : boxWidth / shapeAspect(shape, Number(baseAv?.aspect) || 0.75);
  const cx = clamp(xNorm, 0, 1, 0.5) * w;
  const cy = clamp(yNorm, 0, 1, 0.76) * h;

  if (preset !== "hero-full") {
    borderRadiusPx =
      shape === "circle" || shape === "ellipse"
        ? Math.round(Math.max(boxWidth, boxHeight) / 2)
        : shape === "rounded"
          ? preset === "half-split"
            ? 24
            : Math.round(boxWidth * 0.07)
          : 0;
  }

  const effectiveAspect = boxHeight > 0 ? Math.round((boxWidth / boxHeight) * 1000) / 1000 : baseStage.aspect;

  return {
    ...baseStage,
    preset,
    left: Math.round(cx - boxWidth / 2),
    top: Math.round(cy - boxHeight / 2),
    width: Math.round(boxWidth),
    height: Math.round(boxHeight),
    borderRadiusPx,
    borderWidth,
    opacity: 1,
    zLayer,
    avoid,
    shape,
    fit,
    xNorm,
    yNorm,
    widthNorm,
    aspect: effectiveAspect,
  };
}

export function resolveSceneAvatarLayout(
  baseLayout: LayoutConfig,
  sceneAvatar: SceneAvatarCue | null | undefined,
  canvasW: number,
  canvasH: number,
): { layout: LayoutConfig; stage: AvatarStageState } {
  const stage = resolvePresetTarget(baseLayout, sceneAvatar, canvasW, canvasH);
  if (baseLayout.mode === "none" || !baseLayout.avatar?.src) {
    return { layout: baseLayout, stage };
  }
  const nextLayout: LayoutConfig = {
    ...baseLayout,
    avoid: stage.opacity <= 0.01 ? false : stage.avoid,
    avatar: {
      ...baseLayout.avatar,
      x: stage.xNorm,
      y: stage.yNorm,
      width: stage.widthNorm,
      aspect: stage.aspect,
      shape: stage.shape,
      fit: stage.fit,
      borderWidth: stage.borderWidth,
    },
  };
  return { layout: nextLayout, stage };
}

export function interpolateAvatarStage(
  fromStage: AvatarStageState,
  toStage: AvatarStageState,
  rawT: number,
): AvatarStageState {
  const t = cubicEaseInOut(rawT);
  if (t <= 0) return fromStage;
  if (t >= 1) return toStage;
  const activeTarget = t >= 0.5 ? toStage : fromStage;
  return {
    ...activeTarget,
    left: Math.round(lerp(fromStage.left, toStage.left, t)),
    top: Math.round(lerp(fromStage.top, toStage.top, t)),
    width: Math.round(lerp(fromStage.width, toStage.width, t)),
    height: Math.round(lerp(fromStage.height, toStage.height, t)),
    borderRadiusPx: Math.round(lerp(fromStage.borderRadiusPx, toStage.borderRadiusPx, t)),
    borderWidth: Math.round(lerp(fromStage.borderWidth, toStage.borderWidth, t) * 10) / 10,
    opacity: Math.round(lerp(fromStage.opacity, toStage.opacity, t) * 1000) / 1000,
  };
}

export function resolveAvatarTimelineState(
  scenes: SceneData[] = [],
  baseLayout: LayoutConfig,
  frame: number,
  canvasW: number,
  canvasH: number,
  transitionFrames: number = AVATAR_TRANSITION_FRAMES,
): AvatarStageState {
  if (!scenes.length) {
    return resolvePresetTarget(baseLayout, null, canvasW, canvasH);
  }
  let cursor = 0;
  let activeIndex = scenes.length - 1;
  let localFrame = 0;
  for (let i = 0; i < scenes.length; i += 1) {
    const dur = Math.max(1, Number(scenes[i]?.durationInFrames) || 90);
    if (frame < cursor + dur || i === scenes.length - 1) {
      activeIndex = i;
      localFrame = Math.max(0, frame - cursor);
      break;
    }
    cursor += dur;
  }

  const currentStage = resolvePresetTarget(baseLayout, scenes[activeIndex]?.avatar, canvasW, canvasH);
  if (activeIndex === 0 || transitionFrames <= 0 || localFrame >= transitionFrames) {
    return currentStage;
  }
  const prevStage = resolvePresetTarget(baseLayout, scenes[activeIndex - 1]?.avatar, canvasW, canvasH);
  return interpolateAvatarStage(prevStage, currentStage, localFrame / transitionFrames);
}
