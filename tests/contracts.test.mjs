import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FOCALS, PLAN_VERSION, ROLES, TRANSITIONS, VARIANT_LAYOUT } from "../pipeline/plan.mjs";
import { ASPECT_RATIOS, PHOTO_ORIENTATIONS, avatarRect, normalizeLayout, shapeRatio } from "../pipeline/config.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function extractUnionLiterals(tsSource, typeName) {
  const m = tsSource.match(new RegExp(`export\\s+type\\s+${typeName}\\s*=([\\s\\S]*?);`));
  assert.ok(m, `Missing type ${typeName}`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((hit) => hit[1]);
}

test("StyleId stays synchronized across theme.ts, agent/schema.json, and server/context.mjs", () => {
  const themeSrc = read("remotion/src/theme.ts");
  const themeStyles = extractUnionLiterals(themeSrc, "StyleId");

  const schema = JSON.parse(read("agent/schema.json"));
  const schemaStyles = schema?.properties?.styleId?.enum || [];

  const serverSrc = read("server/context.mjs");
  const serverMatch = serverSrc.match(/const STYLE_IDS = new Set\(\[([^\]]+)\]\)/);
  assert.ok(serverMatch, "Missing STYLE_IDS in server/context.mjs");
  const serverStyles = [...serverMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);

  assert.deepEqual(schemaStyles, themeStyles);
  assert.deepEqual(serverStyles, themeStyles);
  assert.ok(schema.properties.plan);
  assert.ok(schema.properties.planFile);
});

test("SceneRole, SceneTransition, SceneFocal, and 24 variants match across plan.mjs and Remotion", () => {
  const typesSrc = read("remotion/src/types.ts");
  assert.deepEqual(extractUnionLiterals(typesSrc, "SceneRole"), Object.keys(ROLES));
  assert.deepEqual(extractUnionLiterals(typesSrc, "SceneTransition"), TRANSITIONS);
  assert.deepEqual(extractUnionLiterals(typesSrc, "SceneFocal"), FOCALS);

  const variantsSrc = read("remotion/src/narrated/variants.tsx");
  const renderersMatch = variantsSrc.match(/export const VARIANT_RENDERERS[^=]*=\s*\{([\s\S]*?)\};/);
  assert.ok(renderersMatch, "Missing VARIANT_RENDERERS in variants.tsx");
  const block = renderersMatch[1];
  for (const variant of Object.keys(VARIANT_LAYOUT)) {
    const pattern = new RegExp(`(?:^|[,\\s])(?:"${variant}"|${variant})\\s*:`, "m");
    assert.match(block, pattern, `Variant ${variant} missing from VARIANT_RENDERERS`);
  }
});

test("normalizeLayout and avatarRect clamp bounds and handle legacy layout", () => {
  const defaults = normalizeLayout({});
  assert.equal(defaults.mode, "none");
  assert.equal(defaults.avatar.shape, "rounded");
  assert.equal(defaults.subtitle.fontSize, 54);
  assert.deepEqual(defaults.masthead, { scale: 1, offsetX: 0, offsetY: 0 });
  assert.deepEqual(defaults.titleBar, { scale: 1, offsetX: 0, offsetY: 0 });

  const legacy = normalizeLayout({ layout: "avatar-bottom", avatarVideo: "assets/avatar/me.mp4", avatarHeight: 500 });
  assert.equal(legacy.mode, "video");
  assert.equal(legacy.avatar.src, "assets/avatar/me.mp4");
  assert.equal(legacy.avatar.width, 0.62);

  const clamped = normalizeLayout({
    mode: "video",
    avatar: { width: 99, x: -5, y: 5, shape: "circle", borderWidth: 99, borderColor: "invalid" },
    masthead: { scale: 9, offsetX: -999, offsetY: 999 },
    titleBar: { scale: 0.1, offsetX: 999, offsetY: -999 },
    subtitle: { fontSize: 10 },
  });
  assert.equal(clamped.avatar.width, 1);
  assert.equal(clamped.avatar.x, 0);
  assert.equal(clamped.avatar.y, 1);
  assert.equal(clamped.avatar.borderWidth, 32);
  assert.equal(clamped.avatar.borderColor, "#e8a33d");
  assert.deepEqual(clamped.masthead, { scale: 1.8, offsetX: -320, offsetY: 480 });
  assert.deepEqual(clamped.titleBar, { scale: 0.5, offsetX: 320, offsetY: -280 });
  assert.equal(clamped.subtitle.fontSize, 34);
  assert.equal(shapeRatio("circle", 0.5), 1);

  const rect = avatarRect(clamped, 1080, 1920);
  assert.equal(rect.width, 1080);
  assert.equal(rect.height, 1080);
});

function collectServerMjsFiles(dir = path.join(ROOT, "server"), out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectServerMjsFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith(".mjs")) out.push(path.relative(ROOT, full).replaceAll("\\", "/"));
  }
  return out;
}

test("pipeline scripts and server modules do not hardcode bare ffprobe or ffmpeg binary in execFileSync", () => {
  const serverFiles = ["server.mjs", ...collectServerMjsFiles()];
  for (const rel of ["pipeline/01b_preview_props.mjs", "pipeline/03_timeline.mjs", ...serverFiles]) {
    const src = read(rel);
    assert.equal(
      /execFileSync\(\s*["']ffprobe["']/.test(src),
      false,
      `${rel} still hardcodes "ffprobe" in execFileSync`,
    );
  }
  for (const rel of serverFiles) {
    const src = read(rel);
    assert.equal(
      /execFileSync\(\s*["']ffmpeg["']/.test(src),
      false,
      `${rel} still hardcodes "ffmpeg" in execFileSync`,
    );
  }
});

test(".agents/rules glob frontmatter uses a single comma-separated string without braces", () => {
  const rulesDir = path.join(ROOT, ".agents", "rules");
  const files = fs.readdirSync(rulesDir).filter((name) => name.endsWith(".md"));
  assert.ok(files.length > 0);
  for (const name of files) {
    const content = fs.readFileSync(path.join(rulesDir, name), "utf8");
    const fm = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(fm, `${name} missing YAML frontmatter`);
    const frontmatter = fm[1];
    if (/^trigger:\s*glob\b/m.test(frontmatter)) {
      const globsLine = frontmatter.match(/^globs:\s*(.*)$/m);
      assert.ok(globsLine && globsLine[1].trim().length > 0, `${name} globs must be a single-line string`);
      assert.equal(/\n\s*-\s+/.test(frontmatter), false, `${name} globs must not be a YAML list`);
      assert.equal(/[{}]/.test(globsLine[1]), false, `${name} globs must not contain brace patterns`);
    }
  }
});

test("pipeline/prompts/director.v1.md stays synchronized with plan.mjs roles, variants, transitions, and focals", () => {
  const doc = read("pipeline/prompts/director.v1.md");
  assert.match(doc, new RegExp(PLAN_VERSION));
  for (const role of Object.keys(ROLES)) {
    assert.match(doc, new RegExp(`\\b${role}\\b`), `director.v1.md missing role ${role}`);
  }
  for (const variant of Object.keys(VARIANT_LAYOUT)) {
    assert.match(doc, new RegExp(`\\b${variant}\\b`), `director.v1.md missing variant ${variant}`);
  }
  for (const transition of TRANSITIONS) {
    assert.match(doc, new RegExp(`\\b${transition}\\b`), `director.v1.md missing transition ${transition}`);
  }
  for (const focal of FOCALS) {
    assert.match(doc, new RegExp(`\\b${focal}\\b`), `director.v1.md missing focal ${focal}`);
  }
});

test("ASPECT_RATIOS and PHOTO_ORIENTATIONS stay synchronized across config.mjs, agent/schema.json, server/context.mjs, and app.js", () => {
  const schema = JSON.parse(read("agent/schema.json"));
  assert.deepEqual(schema?.properties?.aspectRatio?.enum, ASPECT_RATIOS);
  assert.deepEqual(schema?.properties?.photoOrientation?.enum, PHOTO_ORIENTATIONS);
  assert.equal(schema?.properties?.avoidTextPhotos?.type, "boolean");

  const serverSrc = read("server/context.mjs");
  assert.match(serverSrc, /ASPECT_RATIOS/);
  assert.match(serverSrc, /PHOTO_ORIENTATIONS/);

  const appSrc = read("app.js");
  for (const ratio of ASPECT_RATIOS) {
    assert.match(appSrc, new RegExp(`"${ratio}":\\s*\\{`), `app.js ASPECT_PRESETS missing ${ratio}`);
  }
});

test("pipeline/03_timeline.mjs and pipeline/05_compose.mjs keep video config bindings safe and run.py retries downloads", () => {
  const timelineSrc = read("pipeline/03_timeline.mjs");
  assert.equal(/\bvideo\./.test(timelineSrc), false, "03_timeline.mjs should use spec.* instead of unbound video.*");
  assert.match(timelineSrc, /readVideoSpec\(\)/);

  const composeSrc = read("pipeline/05_compose.mjs");
  assert.match(composeSrc, /import\s*\{[^}]*\bvideo\b[^}]*\}\s*from\s*["']\.\/config\.mjs["']/);

  const runPy = read("pipeline/digital_human/run.py");
  assert.match(runPy, /max_dl\s*=\s*4/);
  assert.match(runPy, /dl_wait\s*=/);
});
