import test from "node:test";
import assert from "node:assert/strict";
import {
  FOCALS,
  INPUT_VERSION,
  PLAN_VERSION,
  ROLES,
  TRANSITIONS,
  VARIANT_LAYOUT,
  buildDirectorInput,
  directorPrompt,
  normalizePlan,
  normalizePlanDetailed,
  normalizeScene,
  planToScenes,
} from "../pipeline/plan.mjs";
import { applyPromptRules } from "../pipeline/prompts.mjs";
import { PLAN_SYSTEM } from "../pipeline/ai.mjs";

function sampleRawPlan(count = 5) {
  return {
    version: PLAN_VERSION,
    scenes: [
      { sentences: [1], role: "hook", variant: "hero-backdrop", title: "开场直接抛结论", bullets: ["看点一", "看点二"] },
      { sentences: [2], role: "data", variant: "stat-hero", title: "关键数据占比", number: "40", unit: "%", focal: "number" },
      { sentences: [3], role: "compare", variant: "compare-split", title: "方案前后对比", transition: "push", pace: "fast" },
      { sentences: [4], role: "list", variant: "list-cards", title: "三个核心动作", bullets: ["动作一", "动作二"] },
      { sentences: [5], role: "closing", variant: "closing-cta", title: "评论区留下想法" },
    ].slice(0, count),
  };
}

test("normalizeScene accepts valid role/variant and falls back invalid fields locally", () => {
  const valid = normalizeScene(
    {
      sentences: [1, 2],
      role: "data",
      variant: "bars",
      title: "一组对比数字",
      bullets: ["A", "第一项达标", "第二项提升"],
      number: "85",
      unit: "%",
      focal: "number",
      transition: "push",
      pace: "fast",
      emphasis: [{ text: "85%", at: 1.2 }, "核心指标", { text: "85%" }],
      media: { photoKey: "My-Key-1", photoQuery: "data chart", wikiTitle: "Statistics" },
    },
    5,
  );
  assert.ok(valid);
  assert.equal(valid.role, "data");
  assert.equal(valid.variant, "bars");
  assert.equal(valid.layout, "bars");
  assert.deepEqual(valid.bullets, ["第一项达标", "第二项提升"]);
  assert.equal(valid.emphasis.length, 2);
  assert.equal(valid.photoKey, ""); // uppercase invalid per regex ^[a-z0-9][a-z0-9-]{1,47}$

  // Out-of-role variant falls back to role's default variant without rejecting scene
  const mismatched = normalizeScene(
    {
      sentences: [1],
      role: "quote",
      variant: "bars",
      title: "引用短句",
      focal: "unknown-focal",
      transition: "unknown-tr",
      pace: "unknown-pace",
    },
    5,
  );
  assert.ok(mismatched);
  assert.equal(mismatched.role, "quote");
  assert.equal(mismatched.variant, ROLES.quote.variants[0]);
  assert.equal(mismatched.layout, VARIANT_LAYOUT[ROLES.quote.variants[0]]);
  assert.equal(mismatched.focal, "title");
  assert.equal(mismatched.transition, "fade");
  assert.equal(mismatched.pace, "steady");
});

test("normalizeScene rejects empty/missing title or out-of-range sentence index", () => {
  assert.equal(normalizeScene(null, 5), null);
  assert.equal(normalizeScene({ sentences: [], title: "x" }, 5), null);
  assert.equal(normalizeScene({ sentences: [6], title: "x" }, 5), null);
  assert.equal(normalizeScene({ sentences: [1], title: "   " }, 5), null);
});

test("normalizePlan enforces hook/closing ends and rotates adjacent duplicate variants", () => {
  const raw = {
    scenes: [
      { sentences: [1], role: "claim", variant: "statement", title: "开场本来写成主张" },
      { sentences: [2], role: "list", variant: "list-stack", title: "列表一" },
      { sentences: [3], role: "list", variant: "list-stack", title: "列表二与上一幕撞变体" },
      { sentences: [4], role: "claim", variant: "statement", title: "结尾本来写成主张" },
    ],
  };
  const plan = normalizePlan(raw, 4);
  assert.ok(plan);
  assert.equal(plan[0].role, "hook");
  assert.equal(plan[0].variant, ROLES.hook.variants[0]);
  assert.equal(plan[3].role, "closing");
  assert.equal(plan[3].variant, ROLES.closing.variants[0]);
  assert.notEqual(plan[1].variant, plan[2].variant);
  assert.equal(plan[2].role, "list");
});

test("normalizePlan rejects sentence gaps, duplicates, and out-of-bounds scene counts", () => {
  // Gap in sentences
  const gapPlan = sampleRawPlan(5);
  gapPlan.scenes[1].sentences = [3];
  gapPlan.scenes[2].sentences = [3];
  assert.equal(normalizePlan(gapPlan, 5), null);

  // Missing tail sentence
  assert.equal(normalizePlan(sampleRawPlan(5), 6), null);

  // Too few scenes (< 4 default)
  assert.equal(normalizePlan(sampleRawPlan(3), 3), null);
});

test("planToScenes, buildDirectorInput, and directorPrompt preserve structure and transitions", () => {
  const sentences = ["第一句。", "第二句。", "第三句。", "第四句。", "第五句。"];
  const normalized = normalizePlan(sampleRawPlan(5), sentences.length);
  const scenes = planToScenes(normalized, sentences);
  assert.equal(scenes.length, 5);
  assert.equal(scenes[0].id, "sc01");
  assert.equal(scenes[0].kicker, "01 / 05");
  assert.equal(scenes[2].transition, "push");
  assert.ok(TRANSITIONS.includes(scenes[2].transition));
  assert.ok(FOCALS.includes(scenes[1].focal));

  const input = buildDirectorInput(sentences, { brief: "测试主题", stylePack: { id: "tech", motion: "fast" } });
  assert.equal(input.version, INPUT_VERSION);
  assert.equal(input.script.sentences.length, 5);
  assert.equal(input.stylePack.id, "tech");

  const prompt = directorPrompt(input);
  assert.match(prompt, new RegExp(PLAN_VERSION));
  assert.match(prompt, new RegExp(INPUT_VERSION));
});

test("normalizePlanDetailed reports precise errors and warnings", () => {
  const gapPlan = sampleRawPlan(5);
  gapPlan.scenes[1].sentences = [3];
  const errRes = normalizePlanDetailed(gapPlan, 5);
  assert.equal(errRes.ok, false);
  assert.equal(errRes.scenes, null);
  assert.match(errRes.errors[0], /第 2 幕.*第 2 句/);

  const warnPlan = {
    scenes: [
      { sentences: [1], role: "claim", variant: "statement", title: "首幕非hook" },
      { sentences: [2], role: "hook", variant: "bars", title: "变体跨角色" },
      { sentences: [3], role: "hook", variant: "hero-backdrop", title: "与上一幕重复" },
      { sentences: [4], role: "claim", variant: "statement", title: "末幕非closing" },
    ],
  };
  const warnRes = normalizePlanDetailed(warnPlan, 4);
  assert.equal(warnRes.ok, true);
  assert.ok(warnRes.warnings.some((w) => w.includes("hook")));
  assert.ok(warnRes.warnings.some((w) => w.includes("closing")));
  assert.ok(warnRes.warnings.some((w) => w.includes("不属于")));
  assert.ok(warnRes.warnings.some((w) => w.includes("重复")));
  assert.ok(warnRes.warnings.some((w) => w.includes("至少 3 种")));
});

test("directorPrompt injects custom global and storyboard rules and keeps clean baseline", () => {
  const input = buildDirectorInput(["第一句。", "第二句。", "第三句。", "第四句。"]);
  const basePrompt = directorPrompt(input);
  assert.doesNotMatch(basePrompt, /用户自定义规则/);
  assert.match(basePrompt, /竖屏 9:16/);

  const customPrompt = directorPrompt(input, {
    rules: {
      global: "竖屏禁止三列横排",
      storyboard: "标题不超过14字",
      motion: "不该出现在分镜prompt里的动效规则",
    },
  });
  assert.match(customPrompt, new RegExp(PLAN_VERSION));
  assert.match(customPrompt, new RegExp(INPUT_VERSION));
  assert.match(customPrompt, /用户自定义规则/);
  assert.match(customPrompt, /【公共规则】\n竖屏禁止横排|【公共规则】\n竖屏禁止三列横排/);
  assert.match(customPrompt, /【分镜规则】\n标题不超过14字/);
  assert.doesNotMatch(customPrompt, /不该出现在分镜prompt里的动效规则/);

  const mergedMotion = applyPromptRules("基础系统规则", "motion", {
    global: "全局防跑偏",
    storyboard: "仅分镜",
    motion: "动效放慢",
  });
  assert.match(mergedMotion, /【公共规则】\n全局防跑偏/);
  assert.match(mergedMotion, /【动效规则(?:规则)?】\n动效放慢/);
  assert.doesNotMatch(mergedMotion, /仅分镜/);
});

test("normalizePlanDetailed preserves multiline scene titles and parses top-level seriesTitle/seriesTagline", () => {
  const raw = {
    version: PLAN_VERSION,
    seriesTitle: "时隔21年\n中国U17男足重返世界赛场",
    seriesTagline: "从绝境翻盘到八球横扫，\n这批少年靠什么突围",
    scenes: [
      { sentences: [1], role: "hook", variant: "hero-backdrop", title: "21年等待\n今晚重返世界杯", bullets: ["看点一", "看点二"] },
      { sentences: [2], role: "data", variant: "stat-hero", title: "末轮八球横扫\n小组第二出线", number: "8", unit: "球", focal: "number" },
      { sentences: [3], role: "compare", variant: "compare-stack", title: "三年低谷到强势突围", bullets: ["曾经止步预选赛", "如今直通世少赛"] },
      { sentences: [4], role: "closing", variant: "closing-cta", title: "这批少年值得期待" },
    ],
  };
  const detailed = normalizePlanDetailed(raw, 4);
  assert.equal(detailed.ok, true);
  assert.equal(detailed.seriesTitle, "时隔21年\n中国U17男足重返世界赛场");
  assert.equal(detailed.seriesTagline, "从绝境翻盘到八球横扫\n这批少年靠什么突围");
  assert.equal(detailed.scenes[0].title, "21年等待\n今晚重返世界杯");
  assert.equal(detailed.scenes[1].title, "末轮八球横扫\n小组第二出线");

  const prompt = directorPrompt(buildDirectorInput(["第一句。", "第二句。", "第三句。", "第四句。"]));
  assert.match(prompt, /seriesTitle/);
  assert.match(prompt, /seriesTagline/);
  assert.match(prompt, /严禁截断词语/);
  assert.match(PLAN_SYSTEM, /seriesTitle/);
  assert.match(PLAN_SYSTEM, /seriesTagline/);
  assert.match(PLAN_SYSTEM, /严禁截断词语/);
});
