import test from "node:test";
import assert from "node:assert/strict";
import { alignEmphasisCues, resolveSeriesTitle } from "../pipeline/props-shared.mjs";

test("alignEmphasisCues preserves explicit plan at and clamps within scene duration", () => {
  const cues = [
    { text: "今天我们来看一组数据。", at: 0, end: 2.0 },
    { text: "有40%的团队卡在这一步。", at: 2.0, end: 4.5 },
  ];
  const aligned = alignEmphasisCues(
    {
      emphasisCues: [
        { text: "40%", at: 2.3 },
        { text: "结尾越界词", at: 99 },
      ],
    },
    cues,
    4.5,
  );
  assert.equal(aligned.length, 2);
  assert.equal(aligned[0].text, "40%");
  assert.equal(aligned[0].at, 2.3);
  assert.equal(aligned[0].source, "plan");
  // Out-of-duration explicit at falls back to spread inside [0, duration - 0.15]
  assert.equal(aligned[1].text, "结尾越界词");
  assert.equal(aligned[1].source, "spread");
  assert.ok(aligned[1].at <= 4.35);
});

test("alignEmphasisCues interpolates exact substring position from cues and spreads missing terms", () => {
  const cues = [
    { text: "办公网络每天处理300次重复请求", at: 0.2, end: 3.2 },
    { text: "软件分发成功率升到99.5%", at: 3.4, end: 6.4 },
  ];
  const aligned = alignEmphasisCues(
    {
      emphasis: ["99.5%", "300次", "核心结论"],
    },
    cues,
    6.4,
  );
  assert.equal(aligned.length, 3);
  // Sorted chronologically
  assert.equal(aligned[0].text, "300次");
  assert.equal(aligned[0].source, "aligned");
  assert.ok(aligned[0].at >= 0.2 && aligned[0].at < 3.2);

  const hit99 = aligned.find((e) => e.text === "99.5%");
  assert.ok(hit99);
  assert.equal(hit99.source, "aligned");
  assert.ok(hit99.at >= 3.4 && hit99.at < 6.4);

  const spread = aligned.find((e) => e.text === "核心结论");
  assert.ok(spread);
  assert.equal(spread.source, "spread");
});

test("alignEmphasisCues deduplicates and caps at 6 entries", () => {
  const aligned = alignEmphasisCues(
    {
      emphasis: ["词1", "词1", "词2", "词3", "词4", "词5", "词6", "词7"],
    },
    [{ text: "普通台词", at: 0, end: 5 }],
    5,
  );
  assert.equal(aligned.length, 6);
  assert.deepEqual(
    aligned.map((e) => e.text),
    ["词1", "词2", "词3", "词4", "词5", "词6"],
  );
});

test("resolveSeriesTitle expands prefix match from first scene title", () => {
  assert.equal(
    resolveSeriesTitle({ seriesTitle: "终端运维" }, [{ title: "终端运维自动化降本" }]),
    "终端运维自动化降本",
  );
  assert.equal(
    resolveSeriesTitle({ seriesTitle: "独立系列名" }, [{ title: "完全不同的标题" }]),
    "独立系列名",
  );
});
