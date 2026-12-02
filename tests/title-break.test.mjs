import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { normalizeMultilineTitle, resolveSeriesTitle } from "../pipeline/props-shared.mjs";
import {
  fitTitleBlock as fitTitleBlockEsm,
  formatMultilineTitle,
  splitTitleIndex as splitTitleIndexEsm,
  splitTitleLines as splitTitleLinesEsm,
  truncateAtWordBoundary,
} from "../pipeline/title-break.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadOdTitleBreak() {
  const code = fs.readFileSync(path.join(ROOT, "title-break.js"), "utf8");
  const context = { window: {}, globalThis: {} };
  context.window = context;
  context.globalThis = context;
  vm.runInNewContext(code, context);
  const api = context.OdTitleBreak;
  return {
    ...api,
    splitTitleLines: (text, opts) => Array.from(api.splitTitleLines(text, opts)),
    fitTitleBlock: (text, opts) => {
      const res = api.fitTitleBlock(text, opts);
      return { ...res, lines: Array.from(res.lines || []) };
    },
  };
}

test("splitTitleLines preserves manual newlines up to 3 lines for masthead and subtitles", () => {
  const { splitTitleLines } = loadOdTitleBreak();
  assert.deepEqual(splitTitleLines("第一行标题\n第二行副标"), ["第一行标题", "第二行副标"]);
  assert.deepEqual(
    splitTitleLines("第一行很清晰\n第二行继续说明\n第三行总结收尾"),
    ["第一行很清晰", "第二行继续说明", "第三行总结收尾"],
  );
  assert.deepEqual(splitTitleLines("  第一行  \r\n\r\n  第二行  "), ["第一行", "第二行"]);
});

test("splitTitleLines keeps short titles on one line and breaks before conjunctions correctly", () => {
  const { splitTitleLines } = loadOdTitleBreak();
  assert.deepEqual(splitTitleLines("深圳美食攻略"), ["深圳美食攻略"]);

  const lines = splitTitleLines("为什么这么多年轻人都在买老破小");
  assert.equal(lines.length, 2);
  assert.notEqual(lines[0], "为什么", "Must not orphan BREAK_BEFORE_WORDS at end of first line");

  const conjoined = splitTitleLines("算力价格暴跌但是应用还没跟上");
  assert.equal(conjoined.length, 2);
  assert.equal(conjoined[1].startsWith("但是"), true, `Expected second line to start with 但是, got ${JSON.stringify(conjoined)}`);
});

test("fitTitleBlock prevents horizontal and vertical overflow for long and mixed titles", () => {
  const { fitTitleBlock, textUnits } = loadOdTitleBreak();
  const longTitle = "为什么AI工具越做越多但是团队真正节省工时的案例依然非常少";
  const fit = fitTitleBlock(longTitle, {
    width: 948,
    maxHeight: 168,
    maxSize: 70,
    minSize: 32,
    hardMinSize: 22,
    lineHeight: 1.2,
    letterSpacing: 0,
    maxLines: 3,
  });
  assert.ok(fit.lines.length >= 2 && fit.lines.length <= 3);
  for (const line of fit.lines) {
    assert.ok(textUnits(line) * fit.size <= 948, `Line "${line}" (${textUnits(line)}u * ${fit.size}px) overflows 948px`);
  }
  assert.ok(
    fit.lines.length * fit.size * 1.2 <= 168,
    `Height ${fit.lines.length * fit.size * 1.2}px exceeds maxHeight 168px`,
  );

  const mixed = fitTitleBlock("DeepSeek-R1 + CUDA 12.6 部署实测 60% 提速方案", {
    width: 912,
    maxHeight: 260,
    maxSize: 136,
    minSize: 52,
    hardMinSize: 24,
    lineHeight: 1.06,
    maxLines: 3,
  });
  assert.ok(mixed.lines.length >= 2);
  for (const line of mixed.lines) {
    assert.ok(textUnits(line) * mixed.size <= 912, `Mixed line "${line}" overflows 912px`);
  }
});

test("normalizeMultilineTitle and resolveSeriesTitle keep explicit multiline strings intact", () => {
  const title = normalizeMultilineTitle("  终端运维自动化  \r\n  一年省下多少人力成本  ", 40, 3);
  assert.equal(title, "终端运维自动化\n一年省下多少人力成本");
  assert.equal(normalizeMultilineTitle("神舟二十三号\\n平安回家", 40, 3), "神舟二十三号\n平安回家");
  assert.equal(
    resolveSeriesTitle({ seriesTitle: title }, [{ title: "终端运维自动化全解析" }]),
    "终端运维自动化\n一年省下多少人力成本",
  );
  assert.equal(
    resolveSeriesTitle({ seriesTitle: "终端运维" }, [{ title: "终端运维自动化成本账怎么算" }]),
    "终端运维自动化成本账怎么算",
  );
});

test("word-safe 2-line and 3-line splits never cut inside words, numbers+units, or ASCII tokens", () => {
  const { splitTitleLines, fitTitleBlock, formatMultilineTitle: formatBrowser } = loadOdTitleBreak();
  const cases = [
    "时隔21年中国U17男足重返世界赛场",
    "从绝境翻盘到八球横扫这批少年靠什么突围",
    "为什么AI工具越做越多但是团队真正节省工时的案例依然非常少",
    "32强淘汰赛关键战国少队能否逆袭出线",
  ];
  const forbiddenFragments = ["U17", "21年", "32强", "时隔", "中国", "男足", "重返", "世界", "赛场", "绝境", "翻盘", "横扫", "少年", "突围", "为什么", "但是", "团队", "节省", "工时", "案例", "依然", "淘汰赛", "关键", "国少队", "能否", "逆袭", "出线"];

  for (const text of cases) {
    const browserTwo = splitTitleLines(text, { maxLines: 2, preferSingleMaxUnits: 10, maxUnitsPerLine: 11 });
    const esmTwo = splitTitleLinesEsm(text, { maxLines: 2, preferSingleMaxUnits: 10, maxUnitsPerLine: 11 });
    assert.deepEqual(browserTwo, esmTwo);

    const browserThree = fitTitleBlock(text, {
      width: 480,
      maxHeight: 280,
      maxSize: 64,
      minSize: 50,
      hardMinSize: 22,
      lineHeight: 1.15,
      maxLines: 3,
    });
    const esmThree = fitTitleBlockEsm(text, {
      width: 480,
      maxHeight: 280,
      maxSize: 64,
      minSize: 50,
      hardMinSize: 22,
      lineHeight: 1.15,
      maxLines: 3,
    });
    assert.deepEqual(browserThree.lines, esmThree.lines);

    for (const lines of [browserTwo, browserThree.lines]) {
      assert.equal(lines.join(""), text.replace(/\s+/g, ""), `Lost characters in ${JSON.stringify(lines)}`);
      for (const word of forbiddenFragments) {
        if (!text.includes(word)) continue;
        assert.ok(
          lines.some((line) => line.includes(word)),
          `Word "${word}" was split across lines: ${JSON.stringify(lines)}`,
        );
      }
    }
  }

  assert.equal(
    formatMultilineTitle("时隔21年中国U17男足重返世界赛场", { maxLines: 2, preferSingleMaxUnits: 10, maxUnitsPerLine: 11 }),
    formatBrowser("时隔21年中国U17男足重返世界赛场", { maxLines: 2, preferSingleMaxUnits: 10, maxUnitsPerLine: 11 }),
  );
  const truncated = truncateAtWordBoundary("从绝境翻盘到八球横扫这批少年靠什么突围", 12);
  assert.ok(Array.from(truncated).length <= 12);
  assert.ok(!truncated.endsWith("横") && !truncated.endsWith("少") && !truncated.endsWith("翻"), `Truncated mid-word: ${truncated}`);
  const aiSplitIdx = splitTitleIndexEsm("人工智能大模型提效实测");
  assert.ok([4, 7].includes(aiSplitIdx), `Expected split at word boundary (4 or 7), got ${aiSplitIdx}`);
});
