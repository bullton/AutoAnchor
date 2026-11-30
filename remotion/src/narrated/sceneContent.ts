import type { SceneData, SceneLayoutStyle } from "../types";
import type { SafeBox } from "./layoutBox";
import { canvasMetrics, WIDTH } from "./tokens";

export type ScenePreset = "full" | "top" | "left";

export const NO_TITLEBAR_VARIANTS = new Set(["hero-backdrop", "hero-mask", "location-full", "closing-cta"]);

export const SCENE_STYLE_DEFAULTS: Record<
  ScenePreset,
  Required<Pick<SceneLayoutStyle, "photoScale" | "photoX" | "photoY" | "contentX" | "contentY" | "contentAlign">>
> = {
  full: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 75, contentAlign: "left" },
  top: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 0, contentAlign: "left" },
  left: { photoScale: 1, photoX: 50, photoY: 42, contentX: 0, contentY: 0, contentAlign: "left" },
};

const numOr = (value: number | undefined, fallback: number, min: number, max: number) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export const isMaterialScene = (scene: SceneData) =>
  Boolean(scene && scene.photoSource === "material" && scene.layout !== "closing");

export const normalizeSceneStyle = (raw?: SceneLayoutStyle | null, preset: ScenePreset = "full") => {
  const p: ScenePreset = raw?.preset === "top" || raw?.preset === "left" ? raw.preset : preset;
  const base = SCENE_STYLE_DEFAULTS[p];
  const align = raw?.contentAlign;
  return {
    preset: p,
    photoScale: Math.round(numOr(raw?.photoScale, base.photoScale, 1, 1.8) * 100) / 100,
    photoX: Math.round(numOr(raw?.photoX, base.photoX, 0, 100)),
    photoY: Math.round(numOr(raw?.photoY, base.photoY, 0, 100)),
    contentX: Math.round(numOr(raw?.contentX, base.contentX, 0, 100)),
    contentY: Math.round(numOr(raw?.contentY, base.contentY, 0, 100)),
    contentAlign: align === "center" || align === "right" ? align : "left",
  };
};

export interface SceneContentGeometry {
  preset: ScenePreset;
  style: ReturnType<typeof normalizeSceneStyle>;
  contentTop: number;
  contentLeft: number;
  contentWidth: number;
  contentAlign: "left" | "center" | "right";
}

/** 与 app.js 预览 previewSceneHtml 使用同一套正文定位公式 */
export const sceneContentGeometry = (
  scene: SceneData,
  box: SafeBox,
  canvasH: number,
  canvasW?: number,
): SceneContentGeometry => {
  const effectiveW = canvasW || Math.max(WIDTH, Math.round(box.width + box.left + box.right));
  const cm = canvasMetrics(effectiveW, canvasH);
  const material = isMaterialScene(scene);
  const style = normalizeSceneStyle(scene.layoutStyle, "full");
  const preset: ScenePreset = material ? style.preset : "full";
  const contentBottomInset = Math.max(cm.safeBottom, box.bottom);
  const contentMinTop = material
    ? preset === "full"
      ? cm.materialFullTop
      : preset === "top"
        ? cm.materialTopTop
        : cm.materialLeftTop
    : cm.textAnchor;
  const contentMaxTop = Math.max(contentMinTop, canvasH - contentBottomInset - Math.round(200 * Math.max(0.6, cm.scaleY)));
  const contentTop = contentMinTop + (style.contentY / 100) * (contentMaxTop - contentMinTop);
  const baseLeft = preset === "left" ? cm.materialLeftSplit : box.left;
  const baseWidth = preset === "left" ? effectiveW - box.right - cm.materialLeftSplit : effectiveW - box.left - box.right;
  const shift = Math.round((style.contentX / 100) * Math.min(180, baseWidth * 0.22));
  const contentLeft = baseLeft + shift;
  const contentWidth = Math.max(240, baseWidth - shift);
  return {
    preset,
    style,
    contentTop,
    contentLeft,
    contentWidth,
    contentAlign: style.contentAlign as "left" | "center" | "right",
  };
};
