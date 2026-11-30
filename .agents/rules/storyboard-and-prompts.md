---
trigger: glob
globs: "**/pipeline/plan.mjs, **/pipeline/01_storyboard.mjs, **/pipeline/ai.mjs, **/pipeline/prompts.mjs, **/pipeline/prompts/**, **/pipeline/motion.mjs"
description: Rules for content-driven storyboard planning (plan.mjs), prompt templates (prompts/), AI planning, and motion orchestration.
---

# Storyboard Plan & Prompts Rules

## 1. `pipeline/plan.mjs` 是分镜协议唯一事实源
- 协议版本常量为 `INPUT_VERSION = "director.input.v1"` 与 `PLAN_VERSION = "storyboard.plan.v1"`。
- **10 种幕角色（`ROLES`）与 24 种变体（`VARIANT_LAYOUT`）** 必须保持严格隶属关系：先定 `role`，再从该 `role.variants` 内选 `variant`，不得跨角色混用。
- **兼容层原则**：`role` / `variant` 表达创作意图，`layout`（`hero | band | number | bars | compare | list | abstract | closing`）仍是渲染器与历史数据的兼容字段，必须经 `variantLayout(variant)` 自动派生。

## 2. 方案归一化与降级契约
- `normalizePlan(raw, sentenceCount, options)` 必须强制满足：
  1. 幕数在 `[min, max]`（默认 4–9）内；
  2. `sentences` 从 `1` 开始严格递增、连续覆盖全部 `1..sentenceCount`，不重不漏；
  3. 第一幕强制为 `role = "hook"`，最后一幕强制为 `role = "closing"`；
  4. 相邻两幕 `variant` 自动错开（在同一 `role` 的变体列表中轮换）；
  5. 单幕中非法 `variant` / `focal` / `transition` / `pace` 仅回退该字段默认值，不丢弃整份有效方案。
- 规划优先级在 `pipeline/01_storyboard.mjs` 中为：**外部导入的 `output/plan.json`（且 `scriptHash` 匹配） → 内置 AI 分镜（`ai.mjs`） → 本地启发式 DP 分组**。任何外部 API 失败或返回畸形 JSON 都必须平滑降级，不得阻塞出片。

## 3. `pipeline/prompts/` 与代码内 Prompt 同步
- `pipeline/prompts/director.v1.md` 与 `pipeline/plan.mjs` 中的 `directorPrompt()`、`schemaSample()` 必须字段完全对齐；`style-extract.v1.md` 与 `styleExtractPrompt()` 及 `remotion/src/theme.ts` 的 `palette`/`look` 字段对齐。
- 所有发往内置 LLM 的系统提示词（`ai.mjs` 的 `PLAN_SYSTEM`、`motion.mjs` 的 `MOTION_SYSTEM` / `AUTO_SYSTEM` / `SCENE_SYSTEM`）都必须经过 `applyPromptRules(base, section)` 叠加 `pipeline/prompts.json` 规则。
- 修改 `pipeline/prompts/` 协议或新增枚举值时，同步检查 `server.mjs` 的 `/api/plan/export`、`/api/plan/import` 和 `/api/prompts/templates`。

## 4. 避免领域硬编码膨胀
- 不在通用分镜/动效逻辑中新增特定行业或单篇文案专属的正则词典；如需行业适配，应通过 `pipeline/prompts.json`、外部导演方案或可配置规则扩展。
