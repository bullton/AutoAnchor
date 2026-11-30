---
trigger: glob
globs: "**/remotion/**, **/pipeline/01b_preview_props.mjs, **/pipeline/03_timeline.mjs, **/pipeline/04_render.mjs, **/pipeline/05_compose.mjs"
description: Rules for Remotion 4 rendering, 24 scene variants, transitions, layout geometry, and FFmpeg composition.
---

# Remotion Rendering & Composition Rules

## 1. 渲染器分发优先级（`NarratedVideo.tsx`）
`resolveRenderer(scene, isMaterial)` 遵循固定优先级，修改时不得破坏兼容回退：
1. 用户上传的章节素材图（`isMaterial && scene.photo && scene.layout !== "closing"`）→ `MaterialLayout`；
2. 变体精确匹配（`VARIANT_RENDERERS[scene.variant]`，覆盖 `plan.mjs` 全部 24 种变体）；
3. 变体回退映射（`VARIANT_FALLBACK_LAYOUT[scene.variant]`）→ `SCENE_RENDERERS[...]`；
4. 旧版 `SCENE_RENDERERS[scene.layout]` → 最终兜底 `SCENE_RENDERERS.band`。

## 2. 枚举与类型全链路同步
- `remotion/src/types.ts` 中的 `SceneRole`、`SceneTransition`、`SceneFocal`、`SceneLayout` 必须与 `pipeline/plan.mjs` 保持逐字一致。
- `remotion/src/theme.ts` 中的 8 套 `StyleId`（`amber | tech | paper | mono | swiss | poster | terminal | glass`）与 `looks` / `palettes` 新增或改动时，需同步更新前端风格选择器与 `agent/schema.json`。
- `SceneShell.tsx` 同时承载动效配方（`motion.enter`/`exit`/`accent`）与导演转场（`transition`: `cut | fade | push | blur | wipe | scale | flash`），修改动画曲线时需注意两者叠加不产生闪烁或越界裁切。

## 3. 画面几何、避让与预览一致性
- 视频画布固定为 `1080×1920 @ 30fps`（`pipeline/config.mjs` 与 `remotion/src/narrated/tokens.ts`）。
- 标题断行算法在前端（`title-break.js`）与 Remotion（`remotion/src/narrated/titleBreak.ts`）中保持一致；数字人避让几何需保持 `layoutBox.ts`、`LayoutContext.tsx`、`pipeline/03_timeline.mjs`（字幕避让）三处语义一致。
- `01b_preview_props.mjs`（预览估算时间轴）与 `03_timeline.mjs`（真实语音时间轴）产出同构的 `output/props.json`，新增 `SceneData` 字段时需同时检查两处透传。

## 4. 工具二进制与验证要求
- 调用 FFmpeg / FFprobe 时优先使用 `paths.ffmpeg` / `paths.ffprobe`（`pipeline/config.mjs`），不要假设系统 `PATH` 默认版本带有 `libass`（`subtitles` 滤镜必需）。
- 修改任何 `remotion/src/**/*.ts(x)` 后，必须运行类型检查并确保零错误：
  ```powershell
  .\remotion\node_modules\.bin\tsc.cmd -p remotion\tsconfig.json --noEmit
  ```
