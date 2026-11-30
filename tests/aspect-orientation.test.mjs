import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ASPECT_PRESETS, resolvePhotoOrientation, resolveVideoSpec } from "../pipeline/config.mjs";
import { classifyOrientation, orientationScore } from "../pipeline/photos.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("resolveVideoSpec returns exact dimensions for common aspect ratios and falls back to 9:16", () => {
  assert.deepEqual(resolveVideoSpec("9:16"), {
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    fps: 30,
    orientation: "portrait",
  });
  assert.deepEqual(resolveVideoSpec("3:4"), {
    aspectRatio: "3:4",
    width: 1080,
    height: 1440,
    fps: 30,
    orientation: "portrait",
  });
  assert.deepEqual(resolveVideoSpec("16:9"), {
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    fps: 30,
    orientation: "landscape",
  });
  assert.deepEqual(resolveVideoSpec("4:3"), {
    aspectRatio: "4:3",
    width: 1440,
    height: 1080,
    fps: 30,
    orientation: "landscape",
  });
  assert.deepEqual(resolveVideoSpec("1:1"), {
    aspectRatio: "1:1",
    width: 1080,
    height: 1080,
    fps: 30,
    orientation: "square",
  });
  assert.equal(resolveVideoSpec("invalid").aspectRatio, "9:16");
  assert.equal(Object.keys(ASPECT_PRESETS).length, 5);
});

test("resolvePhotoOrientation matches aspect ratio when set to match and honors overrides", () => {
  assert.equal(resolvePhotoOrientation("match", "9:16"), "portrait");
  assert.equal(resolvePhotoOrientation("match", "3:4"), "portrait");
  assert.equal(resolvePhotoOrientation("match", "16:9"), "landscape");
  assert.equal(resolvePhotoOrientation("match", "4:3"), "landscape");
  assert.equal(resolvePhotoOrientation("match", "1:1"), "any");

  assert.equal(resolvePhotoOrientation("landscape", "9:16"), "landscape");
  assert.equal(resolvePhotoOrientation("portrait", "16:9"), "portrait");
  assert.equal(resolvePhotoOrientation("any", "9:16"), "any");
});

test("classifyOrientation and orientationScore prioritize matching photo aspect ratios", () => {
  assert.equal(classifyOrientation(1080, 1920), "portrait");
  assert.equal(classifyOrientation(1920, 1080), "landscape");
  assert.equal(classifyOrientation(1080, 1080), "square");
  assert.equal(classifyOrientation(0, 0), "");

  assert.ok(orientationScore(1080, 1920, "portrait") > 0);
  assert.ok(orientationScore(1920, 1080, "portrait") < 0);
  assert.ok(orientationScore(1920, 1080, "landscape") > 0);
  assert.ok(orientationScore(1080, 1920, "landscape") < 0);
  assert.equal(orientationScore(1920, 1080, "any"), 0);
  assert.equal(orientationScore(1080, 1920, "any"), 0);
});

test("Remotion Root.tsx calculateMetadata uses dynamic width/height and tokens.ts exports canvasMetrics", () => {
  const rootSrc = read("remotion/src/Root.tsx");
  assert.match(rootSrc, /calculateMetadata=\{\(\{\s*props\s*\}\)/);
  assert.match(rootSrc, /video\.meta\?\.width/);
  assert.match(rootSrc, /video\.meta\?\.height/);
  assert.match(rootSrc, /return\s*\{\s*durationInFrames:[^}]+,\s*width,\s*height,?\s*\}/);

  const tokensSrc = read("remotion/src/narrated/tokens.ts");
  assert.match(tokensSrc, /export const canvasMetrics\s*=/);
});
