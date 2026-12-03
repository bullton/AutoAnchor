import { normalizeLayout, shapeRatio } from "./config.mjs";

export const AVATAR_PRESETS = ["hero-full", "half-split", "corner-pip", "bottom-center", "hidden"];
export const AVATAR_ZLAYERS = ["front", "behind-text"];
export const AVATAR_TRANSITION_FRAMES = 12;

const AVATAR_PRESET_SET = new Set(AVATAR_PRESETS);
const AVATAR_ZLAYER_SET = new Set(AVATAR_ZLAYERS);

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

const cubicEaseInOut = (t) => {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

const lerp = (a, b, t) => a + (b - a) * t;

export function resolvePresetTarget(baseLayout, sceneAvatar = null, canvasW = 1080, canvasH = 1920) {
  const layout = normalizeLayout(baseLayout || {});
  const baseAv = layout.avatar;
  const hasAvatar = layout.mode !== "none" && Boolean(baseAv?.src);
  const w = Math.max(240, Number(canvasW) || 1080);
  const h = Math.max(240, Number(canvasH) || 1920);
  const isLandscape = w > h;
  const isThreeFour = !isLandscape && Math.abs(w / h - 0.75) < 0.04;

  const baseBoxWidth = Math.min(w, Math.max(120, baseAv.width * w));
  const baseBoxHeight = baseBoxWidth / shapeRatio(baseAv.shape, baseAv.aspect);
  const baseLeft = clamp(baseAv.x, 0, 1, 0.5) * w - baseBoxWidth / 2;
  const baseTop = clamp(baseAv.y, 0, 1, 0.76) * h - baseBoxHeight / 2;
  const baseRadiusPx =
    baseAv.shape === "circle" || baseAv.shape === "ellipse"
      ? Math.round(Math.max(baseBoxWidth, baseBoxHeight) / 2)
      : baseAv.shape === "rounded"
        ? Math.round(baseBoxWidth * 0.07)
        : 0;

  const baseStage = {
    preset: "default",
    left: Math.round(baseLeft),
    top: Math.round(baseTop),
    width: Math.round(baseBoxWidth),
    height: Math.round(baseBoxHeight),
    borderRadiusPx: baseRadiusPx,
    borderWidth: Number(baseAv.borderWidth) || 0,
    borderColor: baseAv.borderColor || "#e8a33d",
    opacity: hasAvatar ? 1 : 0,
    zLayer: "front",
    avoid: layout.avoid !== false,
    shape: baseAv.shape || "rounded",
    fit: baseAv.fit || "contain",
    frame: baseAv.frame !== false,
    motion: baseAv.motion || "float",
    xNorm: baseAv.x,
    yNorm: baseAv.y,
    widthNorm: baseAv.width,
    aspect: baseAv.aspect,
  };

  if (!hasAvatar || !sceneAvatar || typeof sceneAvatar !== "object") {
    return baseStage;
  }

  const rawPreset = String(sceneAvatar.preset || "").trim();
  const preset = AVATAR_PRESET_SET.has(rawPreset) ? rawPreset : "default";
  const zLayer = AVATAR_ZLAYER_SET.has(String(sceneAvatar.zLayer || "").trim())
    ? String(sceneAvatar.zLayer).trim()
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

  let xNorm = baseAv.x;
  let yNorm = baseAv.y;
  let widthNorm = baseAv.width;
  let shape = sceneAvatar.shape || baseAv.shape || "rounded";
  let fit = baseAv.fit || "contain";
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
    shape = sceneAvatar.shape || "rounded";
    fit = "cover";
    borderRadiusPx = 24;
  } else if (preset === "corner-pip") {
    xNorm = isLandscape ? 0.86 : isThreeFour ? 0.8 : 0.79;
    yNorm = isLandscape ? 0.72 : 0.76;
    widthNorm = isLandscape ? 0.2 : isThreeFour ? 0.28 : 0.3;
    shape = sceneAvatar.shape || "circle";
    fit = "cover";
  } else if (preset === "bottom-center") {
    xNorm = 0.5;
    yNorm = isLandscape ? 0.76 : isThreeFour ? 0.79 : 0.78;
    widthNorm = isLandscape ? 0.26 : isThreeFour ? 0.4 : 0.44;
    shape = sceneAvatar.shape || "rounded";
    fit = "contain";
  }

  if (Number.isFinite(Number(sceneAvatar.x))) xNorm = clamp(sceneAvatar.x, 0, 1, xNorm);
  if (Number.isFinite(Number(sceneAvatar.y))) yNorm = clamp(sceneAvatar.y, 0, 1, yNorm);
  if (Number.isFinite(Number(sceneAvatar.width))) widthNorm = clamp(sceneAvatar.width, 0.1, 1, widthNorm);

  const boxWidth = Math.min(w, Math.max(120, widthNorm * w));
  const boxHeight = explicitHeight > 0 ? explicitHeight : boxWidth / shapeRatio(shape, baseAv.aspect);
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

  const effectiveAspect = boxHeight > 0 ? Math.round((boxWidth / boxHeight) * 1000) / 1000 : baseAv.aspect;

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

export function resolveSceneAvatarLayout(baseLayout, sceneAvatar = null, canvasW = 1080, canvasH = 1920) {
  const layout = normalizeLayout(baseLayout || {});
  const stage = resolvePresetTarget(layout, sceneAvatar, canvasW, canvasH);
  if (layout.mode === "none" || !layout.avatar?.src) {
    return { layout, stage };
  }
  const nextLayout = {
    ...layout,
    avoid: stage.opacity <= 0.01 ? false : stage.avoid,
    avatar: {
      ...layout.avatar,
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

export function interpolateAvatarStage(fromStage, toStage, rawT) {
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
  scenes = [],
  baseLayout = {},
  frame = 0,
  canvasW = 1080,
  canvasH = 1920,
  transitionFrames = AVATAR_TRANSITION_FRAMES,
) {
  const list = Array.isArray(scenes) ? scenes : [];
  if (!list.length) {
    return resolvePresetTarget(baseLayout, null, canvasW, canvasH);
  }
  let cursor = 0;
  let activeIndex = list.length - 1;
  let localFrame = 0;
  for (let i = 0; i < list.length; i += 1) {
    const dur = Math.max(1, Number(list[i]?.durationInFrames) || 90);
    if (frame < cursor + dur || i === list.length - 1) {
      activeIndex = i;
      localFrame = Math.max(0, frame - cursor);
      break;
    }
    cursor += dur;
  }

  const currentStage = resolvePresetTarget(baseLayout, list[activeIndex]?.avatar || null, canvasW, canvasH);
  if (activeIndex === 0 || transitionFrames <= 0 || localFrame >= transitionFrames) {
    return currentStage;
  }
  const prevStage = resolvePresetTarget(baseLayout, list[activeIndex - 1]?.avatar || null, canvasW, canvasH);
  return interpolateAvatarStage(prevStage, currentStage, localFrame / transitionFrames);
}
