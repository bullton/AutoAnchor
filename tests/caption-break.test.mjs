import test from "node:test";
import assert from "node:assert/strict";
import { captionClauses, splitCaption, wrapCaption } from "../pipeline/caption-break.mjs";

test("splitCaption and wrapCaption never cut inside multi-character financial terms like 投资级债", () => {
  const phrase = "用全球宽基股票和投资级债做核心配置";
  const parts = splitCaption(phrase);
  assert.equal(parts.join(""), phrase);
  assert.ok(parts.length === 2, `Expected 2 balanced cues, got ${JSON.stringify(parts)}`);
  assert.ok(parts.every((p) => p.length <= 16), `Each cue should be <= 16 chars: ${JSON.stringify(parts)}`);
  assert.ok(
    parts.some((p) => p.includes("投资级债")) || parts.some((p) => p.includes("投资")),
    `Should not split inside 投资/投资级债: ${JSON.stringify(parts)}`,
  );
  assert.ok(!parts[0].endsWith("投"), `Must not break 投资级债 into 投 / 资级债: ${JSON.stringify(parts)}`);

  const wrapped = wrapCaption(phrase, 16);
  const lines = wrapped.split("\\N");
  assert.equal(lines.join(""), phrase);
  assert.ok(!lines[0].endsWith("投"), `Wrapped line must not break inside 投资级债: ${wrapped}`);
});

test("splitCaption preserves percentages, quotes, em-dash clauses, and merges short tails cleanly", () => {
  const pct = splitCaption("拿出可投资产的 10% 到 30%，用美元货基或短债保流动性。");
  assert.ok(pct.some((c) => c.includes("10%") && c.includes("30%")), `Percentages should stay intact: ${JSON.stringify(pct)}`);

  const quoted = splitCaption("美元不是“美国的钱”，是全世界共用的记账单位。");
  assert.ok(!quoted.some((c) => /^[”’」』）]/.test(c)), `Closing quote must not start cue: ${JSON.stringify(quoted)}`);
  assert.ok(!quoted.some((c) => /[“‘「『（]$/.test(c)), `Opening quote must not end cue: ${JSON.stringify(quoted)}`);

  const dash = captionClauses("它靠网络效应锁死了全球贸易和储备——想换成本高到没人付得起。");
  assert.ok(dash.some((c) => c.endsWith("——")), `Long em-dash clause should break cleanly at ——: ${JSON.stringify(dash)}`);

  const shortTail = splitCaption("先看它有多大，真的很大吗？是。");
  assert.ok(shortTail.every((c) => c.length >= 2));
});
