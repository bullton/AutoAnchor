import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FOCALS, PLAN_VERSION, ROLES, TRANSITIONS, VARIANT_LAYOUT } from "../pipeline/plan.mjs";
import { ASPECT_RATIOS, PHOTO_ORIENTATIONS, avatarRect, normalizeLayout, shapeRatio } from "../pipeline/config.mjs";
import {
  CONTRACT_SPECS,
  motionContractToConfig,
  readAllEpisodeContracts,
  validateContract,
  writeEpisodeContract,
} from "../pipeline/contracts.mjs";
import { autoMotion, readMotion, resolveMotionForScene } from "../pipeline/motion.mjs";
import { planScenes } from "../pipeline/ai.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
function readFrontendSources() {
  const parts = [read("app.js")];
  const uiDir = path.join(ROOT, "ui");
  if (fs.existsSync(uiDir)) {
    for (const name of fs.readdirSync(uiDir).filter((n) => n.endsWith(".js")).sort()) {
      parts.push(fs.readFileSync(path.join(uiDir, name), "utf8"));
    }
  }
  return parts.join("\n");
}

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

  const appSrc = readFrontendSources();
  for (const ratio of ASPECT_RATIOS) {
    assert.match(appSrc, new RegExp(`"${ratio}":\\s*\\{`), `frontend ASPECT_PRESETS missing ${ratio}`);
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

test("pipeline/contracts.mjs validates and persists all 6 cognitive contracts with scriptHash checks", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-contracts-"));
  const hash = "1122334455667788";
  try {
    // CP1: script.review.v1
    const cp1 = writeEpisodeContract(
      tmp,
      "scriptReview",
      {
        hookScore: 8.5,
        risks: [{ lineIndex: 1, type: "polyphone", word: "重复", suggestion: "注意读音" }],
        polyphones: [{ word: "银行", reading: "yin2 hang2" }],
        cleanedLines: ["第一句", "第二句", "第三句", "第四句"],
      },
      { scriptHash: hash, sentenceCount: 4 },
    );
    assert.equal(cp1.data.version, CONTRACT_SPECS.scriptReview.version);
    assert.equal(cp1.data.hookScore, 8.5);

    // Rejects mismatched scriptHash
    const badHash = validateContract("scriptReview", { scriptHash: "deadbeef00000000" }, { scriptHash: hash });
    assert.equal(badHash.ok, false);

    // CP2: storyboard.plan.v1 with forward-compat bgmMood & scene avatar
    const cp2 = writeEpisodeContract(
      tmp,
      "plan",
      {
        seriesTitle: "测试标题",
        seriesTagline: "测试副标题",
        bgmMood: "upbeat-tech",
        scenes: [
          { sentences: [1], role: "hook", variant: "hero-backdrop", title: "开场钩子", avatar: { preset: "hero-full", zLayer: "front" } },
          { sentences: [2], role: "data", variant: "stat-hero", title: "核心数据", number: "99", unit: "%" },
          { sentences: [3], role: "claim", variant: "statement", title: "关键结论" },
          { sentences: [4], role: "closing", variant: "closing-cta", title: "结尾行动" },
        ],
      },
      { scriptHash: hash, sentenceCount: 4 },
    );
    assert.equal(cp2.data.version, PLAN_VERSION);
    assert.equal(cp2.data.bgmMood, "upbeat-tech");
    assert.equal(cp2.data.scenes[0].avatar.preset, "hero-full");

    // CP3: motion.plan.v1
    const cp3 = writeEpisodeContract(
      tmp,
      "motion",
      {
        theme: "科技节奏",
        summary: "开场快推，数据稳停",
        recipes: {
          r1: { name: "开场冲击", enter: "wipe", exit: "fade", photo: "pan", title: "mask", body: "stagger", accent: "sweep", intensity: 1.2, pace: "fast" },
          r2: { name: "稳重解读", enter: "rise", exit: "fade", photo: "kenburns", title: "rise", body: "cascade", accent: "bar", intensity: 0.9, pace: "calm" },
        },
        assignments: { sc01: "r1", sc02: "r2", sc03: "r2", sc04: "r2" },
      },
      { scriptHash: hash, sceneIds: ["sc01", "sc02", "sc03", "sc04"] },
    );
    assert.equal(cp3.data.version, CONTRACT_SPECS.motion.version);
    const motionCfg = motionContractToConfig(cp3.data, ["sc01", "sc02", "sc03", "sc04"]);
    assert.equal(motionCfg.assignments.sc01, "r1");

    // CP4: media.review.v1 (rejects path traversal in localPath)
    const cp4 = writeEpisodeContract(
      tmp,
      "mediaReview",
      {
        overrides: [
          { sceneId: "sc01", action: "replace", newQuery: "航展 歼35", reason: "更贴题" },
          { sceneId: "sc02", action: "replace", localPath: "../secret.jpg" },
        ],
      },
      { scriptHash: hash },
    );
    assert.equal(cp4.data.overrides[0].newQuery, "航展 歼35");
    assert.equal(cp4.data.overrides[1].localPath, undefined);

    // CP5: publish.pack.v1
    const cp5 = writeEpisodeContract(
      tmp,
      "publish",
      {
        platforms: {
          xiaohongshu: { title: "小红书标题", body: "正文内容", tags: ["AI", "效率"] },
          wechat_channels: { title: "视频号标题", shortDesc: "简述", tags: ["科技"] },
          douyin: { title: "抖音标题", hashtags: ["干货"], pinnedComment: "置顶评论" },
        },
      },
      { scriptHash: hash },
    );
    assert.equal(cp5.data.platforms.douyin.pinnedComment, "置顶评论");

    // CP6: qa.action.v1
    const cp6 = writeEpisodeContract(
      tmp,
      "qaAction",
      {
        runId: "run-123",
        diagnosis: "第2幕缺图",
        actions: [{ sceneId: "sc02", stage: "media", patch: { newQuery: "数据中心" } }],
      },
      { runId: "run-123" },
    );
    assert.equal(cp6.data.actions[0].stage, "media");

    const all = readAllEpisodeContracts(tmp);
    assert.equal(Object.keys(all).length, 6);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("external motion.plan.v1 injection and OD_RUNTIME_MODE=agent skip built-in LLM fetch", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-motion-inj-"));
  const hash = "aabbccdd11223344";
  const prevMode = process.env.OD_RUNTIME_MODE;
  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("fetch must not be called in external contract or agent mode");
  };
  try {
    writeEpisodeContract(
      tmp,
      "motion",
      {
        theme: "外部动效",
        summary: "直接注入跳过内置LLM",
        recipes: {
          ext1: { name: "外部冲击", enter: "zoom", exit: "wipe", photo: "parallax", title: "pop", body: "stagger", accent: "pulse", intensity: 1.3, pace: "fast" },
        },
        assignments: { sc01: "ext1", sc02: "ext1" },
      },
      { scriptHash: hash, sceneIds: ["sc01", "sc02"] },
    );

    const cfg = readMotion({ episodeDir: tmp, scriptHash: hash });
    assert.equal(resolveMotionForScene(cfg, 0, "sc01")?.enter, "zoom");

    const autoRes = await autoMotion({
      scenes: [{ id: "sc01", title: "第一幕" }, { id: "sc02", title: "第二幕" }],
      episodeDir: tmp,
      scriptHash: hash,
    });
    assert.equal(autoRes.ok, true);
    assert.equal(autoRes.external, true);
    assert.equal(autoRes.model, "external-contract");
    assert.equal(fetchCalled, false);

    // Agent mode skips built-in AI even without external contract
    process.env.OD_RUNTIME_MODE = "agent";
    const localAuto = await autoMotion({
      scenes: [{ id: "sc01", title: "第一幕" }, { id: "sc02", title: "第二幕" }],
    });
    assert.equal(localAuto.ok, true);
    assert.equal(localAuto.reason, "agent-mode-local");
    assert.equal(fetchCalled, false);

    const planRes = await planScenes(["第一句。", "第二句。", "第三句。", "第四句。"]);
    assert.equal(planRes.ok, false);
    assert.equal(planRes.agentMode, true);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = origFetch;
    if (prevMode === undefined) delete process.env.OD_RUNTIME_MODE;
    else process.env.OD_RUNTIME_MODE = prevMode;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("frame-0 cover rendering invariants and Masthead corner bracket alignment stay intact", () => {
  const sceneMotion = read("remotion/src/narrated/sceneMotion.tsx");
  const sceneShell = read("remotion/src/narrated/SceneShell.tsx");
  const parts = read("remotion/src/narrated/parts.tsx");
  const variants = read("remotion/src/narrated/variants.tsx");
  const masthead = read("remotion/src/narrated/Masthead.tsx");
  const tokens = read("remotion/src/narrated/tokens.ts");
  const appJs = readFrontendSources();

  assert.match(sceneMotion, /useIsFirstScene/);
  assert.match(sceneMotion, /useMastheadInfo/);
  assert.match(sceneMotion, /titlesOverlap/);
  assert.match(sceneShell, /const inO = isFirst/);
  assert.match(parts, /useIsFirstScene\(\)/);
  assert.match(variants, /useIsFirstScene\(\)/);
  assert.equal(/&#93;/.test(masthead), false, "Masthead.tsx must render CSS border bracket instead of raw &#93;");

  // Top safe margin & Masthead vs TitleBar visual hierarchy
  const mTopMatch = tokens.match(/mastheadTop:\s*isDefault\s*\?\s*(\d+)/);
  const tbTopMatch = tokens.match(/const titleBarTop\s*=\s*isDefault\s*\?\s*(\d+)/);
  const mMaxMatch = tokens.match(/mastheadMaxSize:\s*isDefault\s*\?\s*(\d+)/);
  const tbMaxMatch = parts.match(/fitTitleBlock\(title \|\| ""[\s\S]*?maxSize:\s*Math\.round\((\d+)/);
  assert.ok(mTopMatch && Number(mTopMatch[1]) >= 140, `Expected mastheadTop >= 140 for safe top space, got ${mTopMatch?.[1]}`);
  assert.ok(tbTopMatch && Number(tbTopMatch[1]) >= 450, `Expected titleBarTop >= 450 to clear Masthead, got ${tbTopMatch?.[1]}`);
  assert.ok(mMaxMatch && Number(mMaxMatch[1]) >= 148, `Expected mastheadMaxSize >= 148, got ${mMaxMatch?.[1]}`);
  assert.ok(tbMaxMatch && Number(tbMaxMatch[1]) <= 54, `Expected TitleBar maxSize <= 54 for clear hierarchy vs Masthead, got ${tbMaxMatch?.[1]}`);
  assert.match(appJs, /mastheadTop:\s*isDefault\s*\?\s*148/);
  assert.match(appJs, /mastheadMaxSize:\s*isDefault\s*\?\s*152/);
});
