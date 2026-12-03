import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AVATAR_PRESETS,
  AVATAR_TRANSITION_FRAMES,
  AVATAR_ZLAYERS,
  resolveAvatarTimelineState,
  resolvePresetTarget,
  resolveSceneAvatarLayout,
} from "../pipeline/avatar-staging.mjs";
import { normalizePlanDetailed } from "../pipeline/plan.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("AVATAR_PRESETS and AVATAR_ZLAYERS stay synchronized across plan.mjs, director.v1.md, types.ts, and Remotion", () => {
  const typesSrc = read("remotion/src/types.ts");
  const stagingTs = read("remotion/src/narrated/avatarStaging.ts");
  const directorMd = read("pipeline/prompts/director.v1.md");

  for (const preset of AVATAR_PRESETS) {
    assert.match(typesSrc, new RegExp(`"${preset}"`), `types.ts missing AvatarPreset ${preset}`);
    assert.match(stagingTs, new RegExp(`"${preset}"`), `avatarStaging.ts missing preset ${preset}`);
    assert.match(directorMd, new RegExp(`\\b${preset}\\b`), `director.v1.md missing preset ${preset}`);
  }
  for (const zLayer of AVATAR_ZLAYERS) {
    assert.match(typesSrc, new RegExp(`"${zLayer}"`), `types.ts missing AvatarZLayer ${zLayer}`);
    assert.match(stagingTs, new RegExp(`"${zLayer}"`), `avatarStaging.ts missing zLayer ${zLayer}`);
    assert.match(directorMd, new RegExp(`\\b${zLayer}\\b`), `director.v1.md missing zLayer ${zLayer}`);
  }

  const planRes = normalizePlanDetailed(
    {
      scenes: [
        { sentences: [1], role: "hook", variant: "hero-backdrop", title: "开场", avatar: { preset: "hero-full", zLayer: "front" } },
        { sentences: [2], role: "data", variant: "stat-hero", title: "数据", number: "99", unit: "%", avatar: { preset: "corner-pip" } },
        { sentences: [3], role: "claim", variant: "statement", title: "结论", avatar: { preset: "hidden" } },
        { sentences: [4], role: "closing", variant: "closing-cta", title: "结尾", avatar: { preset: "bottom-center", zLayer: "behind-text" } },
      ],
    },
    4,
  );
  assert.equal(planRes.ok, true);
  assert.equal(planRes.scenes[0].avatar.preset, "hero-full");
  assert.equal(planRes.scenes[2].avatar.preset, "hidden");
  assert.equal(planRes.scenes[3].avatar.zLayer, "behind-text");
});

test("resolveSceneAvatarLayout and resolveAvatarTimelineState handle 9:16, 3:4, hidden avoidance, and 12-frame tweening", () => {
  const baseLayout = {
    mode: "video",
    avoid: true,
    avatar: { src: "avatar/ref.mp4", width: 0.4, x: 0.5, y: 0.78, shape: "rounded", fit: "contain" },
  };

  // 9:16 hero-full vs corner-pip vs hidden
  const full916 = resolvePresetTarget(baseLayout, { preset: "hero-full" }, 1080, 1920);
  assert.equal(full916.width, 1080);
  assert.equal(full916.height, 1920);
  assert.equal(full916.opacity, 1);

  const pip34 = resolveSceneAvatarLayout(baseLayout, { preset: "corner-pip" }, 1080, 1440);
  assert.equal(pip34.layout.avoid, true);
  assert.ok(pip34.stage.left > 540, `Expected corner-pip on right half, got left=${pip34.stage.left}`);
  assert.equal(pip34.stage.shape, "circle");

  const hiddenScene = resolveSceneAvatarLayout(baseLayout, { preset: "hidden" }, 1080, 1440);
  assert.equal(hiddenScene.layout.avoid, false);
  assert.equal(hiddenScene.stage.opacity, 0);

  // 12-frame tween midpoint between hero-full (scene 0) and corner-pip (scene 1)
  const scenes = [
    { id: "sc01", durationInFrames: 90, avatar: { preset: "hero-full" } },
    { id: "sc02", durationInFrames: 90, avatar: { preset: "corner-pip" } },
    { id: "sc03", durationInFrames: 90, avatar: { preset: "hidden" } },
  ];
  const atStart = resolveAvatarTimelineState(scenes, baseLayout, 0, 1080, 1920, AVATAR_TRANSITION_FRAMES);
  const atMid = resolveAvatarTimelineState(scenes, baseLayout, 90 + 6, 1080, 1920, AVATAR_TRANSITION_FRAMES);
  const atSettled = resolveAvatarTimelineState(scenes, baseLayout, 90 + 12, 1080, 1920, AVATAR_TRANSITION_FRAMES);
  const atHiddenSettled = resolveAvatarTimelineState(scenes, baseLayout, 180 + 12, 1080, 1920, AVATAR_TRANSITION_FRAMES);

  assert.equal(atStart.width, 1080);
  assert.ok(atMid.width < 1080 && atMid.width > atSettled.width, `Expected midpoint width between 1080 and ${atSettled.width}, got ${atMid.width}`);
  assert.equal(atSettled.preset, "corner-pip");
  assert.equal(atHiddenSettled.opacity, 0);
});

test("NarratedVideo.tsx mounts one continuous top-level AvatarLayer and per-scene LayoutContext.Provider", () => {
  const narratedSrc = read("remotion/src/narrated/NarratedVideo.tsx");
  const avatarSrc = read("remotion/src/narrated/AvatarLayer.tsx");
  assert.match(narratedSrc, /<LayoutContext\.Provider\s+value=\{sceneLayout\}>/);
  assert.match(narratedSrc, /<AvatarLayer\s+scenes=\{scenes\}\s*\/>/);
  assert.match(avatarSrc, /resolveAvatarTimelineState/);
  assert.match(avatarSrc, /opacity:\s*stage\.opacity/);
});
