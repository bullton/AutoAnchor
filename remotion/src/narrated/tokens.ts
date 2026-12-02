export const WIDTH = 1080;
export const HEIGHT = 1920;

/** 顶部标题条高度 */
export const TITLE_H = 636;

/** 照片带（标题条下方） */
export const BAND_TOP = TITLE_H;
export const PHOTO_H = 420;
export const BAND_H = BAND_TOP + PHOTO_H;

/** 底部字幕留白 */
export const SAFE_BOTTOM = 380;
export const SIDE = 66;

/** 正文垂直重心（画布中线）对应的顶部锚点 */
export const TEXT_ANCHOR = 714;

export const CONTENT_TOP = BAND_H;

export interface CanvasMetrics {
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  isLandscape: boolean;
  side: number;
  safeBottom: number;
  titleH: number;
  titleBarTop: number;
  bandTop: number;
  photoH: number;
  bandH: number;
  textAnchor: number;
  mastheadTop: number;
  mastheadMaxHeight: number;
  mastheadMaxSize: number;
  mastheadMinSize: number;
  mastheadTagMaxSize: number;
  mastheadTagMinSize: number;
  materialFullTop: number;
  materialTopTop: number;
  materialLeftTop: number;
  materialLeftSplit: number;
  materialTopBoxH: number;
}

/** 根据当前画布宽高返回自适应几何指标；1080×1920 保持与历史像素常量完全一致 */
export const canvasMetrics = (width: number = WIDTH, height: number = HEIGHT): CanvasMetrics => {
  const w = Number.isFinite(width) && width > 0 ? width : WIDTH;
  const h = Number.isFinite(height) && height > 0 ? height : HEIGHT;
  const scaleX = w / WIDTH;
  const scaleY = h / HEIGHT;
  const isDefault = Math.round(w) === WIDTH && Math.round(h) === HEIGHT;
  const side = isDefault ? SIDE : Math.round(SIDE * Math.min(1.35, Math.max(0.85, scaleX)));
  const safeBottom = isDefault ? SAFE_BOTTOM : Math.round(SAFE_BOTTOM * Math.max(0.56, scaleY));
  const titleH = isDefault ? TITLE_H : Math.round(Math.max(360, h * (TITLE_H / HEIGHT)));
  const titleBarTop = isDefault ? 464 : Math.round(Math.max(228, titleH * (464 / TITLE_H)));
  const photoH = isDefault ? PHOTO_H : Math.round(Math.max(240, h * (PHOTO_H / HEIGHT)));
  const bandTop = titleH;
  const bandH = bandTop + photoH;
  const textAnchor = isDefault ? TEXT_ANCHOR : Math.round(titleH + Math.max(36, 78 * scaleY));
  return {
    width: w,
    height: h,
    scaleX,
    scaleY,
    isLandscape: w > h,
    side,
    safeBottom,
    titleH,
    titleBarTop,
    bandTop,
    photoH,
    bandH,
    textAnchor,
    mastheadTop: isDefault ? 148 : Math.round(148 * Math.max(0.55, scaleY)),
    mastheadMaxHeight: isDefault ? 290 : Math.round(290 * Math.max(0.56, scaleY)),
    mastheadMaxSize: isDefault ? 152 : Math.round(152 * Math.max(0.6, scaleY)),
    mastheadMinSize: isDefault ? 60 : Math.round(60 * Math.max(0.7, scaleY)),
    mastheadTagMaxSize: isDefault ? 28 : Math.round(28 * Math.max(0.78, scaleY)),
    mastheadTagMinSize: isDefault ? 19 : Math.round(19 * Math.max(0.85, scaleY)),
    materialFullTop: isDefault ? 646 : Math.round(titleH + 10),
    materialTopTop: isDefault ? 980 : Math.round(h * 0.52),
    materialLeftTop: isDefault ? 700 : Math.round(titleH + 40),
    materialLeftSplit: isDefault ? 620 : Math.round(w * (620 / WIDTH)),
    materialTopBoxH: isDefault ? 560 : Math.round(Math.max(300, h * (560 / HEIGHT))),
  };
};

/** 素材铺满高度：大图（横图）整屏铺底，竖图/小图占上半部 */
export const photoFillHeight = (aspect?: number | null, canvasH: number = HEIGHT): number => {
  if (aspect && aspect >= 1.15) return canvasH;
  if (aspect && aspect >= 0.9) return Math.round(canvasH * 0.7);
  return Math.round(canvasH * 0.62);
};
