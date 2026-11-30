import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PLAN_SYSTEM, buildPlanUserPrompt, extractJsonObject, loadAiConfig } from "../pipeline/ai.mjs";

test("extractJsonObject handles clean JSON, markdown fences, think tags, and trailing prose", () => {
  const obj = { seriesTitle: "测试标题", scenes: [{ sentences: [1] }] };
  assert.deepEqual(extractJsonObject(JSON.stringify(obj)), obj);
  assert.deepEqual(extractJsonObject(`<think>分析过程 {ignore me}</think>\n\`\`\`json\n${JSON.stringify(obj)}\n\`\`\``), obj);
  assert.deepEqual(extractJsonObject(`下面是方案：\n${JSON.stringify(obj)}\n以上。`), obj);
  assert.equal(extractJsonObject(`{"seriesTitle":"截断`), null);
});

test("loadAiConfig automatically bumps legacy 2400 maxTokens default to >= 6144 for reasoning models", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-ai-cfg-"));
  const prevEnv = process.env.OD_AI_CONFIG;
  try {
    const cfgPath = path.join(dir, "ai.json");
    fs.writeFileSync(cfgPath, JSON.stringify({ enabled: true, maxTokens: 2400 }), "utf8");
    process.env.OD_AI_CONFIG = cfgPath;
    const bumped = loadAiConfig();
    assert.ok(bumped.maxTokens >= 6144, `Expected >= 6144, got ${bumped.maxTokens}`);

    fs.writeFileSync(cfgPath, JSON.stringify({ enabled: true, maxTokens: 8192 }), "utf8");
    const explicit = loadAiConfig();
    assert.equal(explicit.maxTokens, 8192);
  } finally {
    if (prevEnv === undefined) delete process.env.OD_AI_CONFIG;
    else process.env.OD_AI_CONFIG = prevEnv;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("buildPlanUserPrompt injects director.input.v1 and storyboard.plan.v1 schema without duplicating ROLE_TABLE", () => {
  const prompt = buildPlanUserPrompt(["第一句测试。", "第二句测试。"], "注意节奏", {
    script: "第一句测试。\n第二句测试。",
    aspectRatio: "16:9",
  });
  assert.match(prompt, /"version": "director\.input\.v1"/);
  assert.match(prompt, /"aspect": "16:9"/);
  assert.match(prompt, /"version": "storyboard\.plan\.v1"/);
  assert.match(prompt, /注意节奏/);
  assert.equal(prompt.includes("hero-backdrop / hero-split / hero-mask"), false);
  assert.match(PLAN_SYSTEM, /hero-backdrop \/ hero-split \/ hero-mask/);
});
