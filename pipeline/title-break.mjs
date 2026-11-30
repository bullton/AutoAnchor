const PUNCT = new Set(Array.from("，。、；：！？,.;:!?—…"));
const OPEN = new Set(Array.from("《「『“‘（(【["));
const CLOSE = new Set(Array.from("》」』”’）)】]"));
const BREAK_BEFORE_WORDS = [
  "为什么", "那么多", "这也是", "这是", "其实", "不过", "但是", "然而", "因为", "所以",
  "如果", "同时", "以及", "还有", "而是", "不是", "就是", "终于", "已经", "正在",
  "可以", "能够", "需要", "没有", "我们", "你们", "他们", "最后", "其中", "对于",
  "关于", "通过", "随着", "为了", "除了", "包括", "比如", "例如", "自己", "背后",
  "之后", "之前", "以后", "以前", "现在", "目前", "如今", "去年", "今年", "明年",
];
const BREAK_BEFORE_CHARS = new Set(
  Array.from("而但却也还就又才都更最将把被让使给向从对为在与或及能会要可已正刚曾常总仍尚竟倒均皆等不没别先再只仅很太挺"),
);
const AFTER_CHARS = new Set(Array.from("了着过地得吗呢吧啊呀啦嘛"));
const NO_START = new Set(Array.from("的了着过地得吗呢吧啊呀啦嘛么而且及与和或等以于之"));
const NO_END = new Set(Array.from("在把被将向给用让使对为从与和及或之第"));
const BLOCK_WORDS = [
  "正在", "已经", "终于", "还是", "就是", "也是", "不是", "但是", "因为", "所以",
  "如果", "可以", "能够", "需要", "没有", "我们", "你们", "他们", "自己", "一个",
  "这个", "那个", "这些", "那些", "什么", "怎么", "为什么", "如何", "以及", "还有",
  "同时", "通过", "对于", "关于", "随着", "为了", "除了", "包括", "比如", "例如",
  "曾经", "目前", "现在", "如今", "之后", "之前", "以后", "以前", "背后", "周末",
  "高净值", "人工智能", "大模型", "短视频", "数字人", "说明书", "生产力", "竞争力",
  "性价比", "爆发力", "里程碑", "含金量", "时间轴", "分水岭", "天花板", "护城河",
  "基本盘", "硬实力", "历史性", "世界杯", "淘汰赛", "小组赛", "亚洲杯", "世青赛",
  "国少队", "中国队", "男足", "女足", "国足", "时隔", "逆袭", "出线", "横扫",
  "逼平", "绝杀", "真相", "关键", "核心", "原因", "方法", "策略", "攻略", "指南",
  "走向", "飞向", "迈向", "通往", "指向", "面向", "导向", "驶向", "奔向",
  "即将", "开放共享", "独立自主", "圆满成功", "顺利升空", "航天", "空间", "载人", "飞船", "火箭", "升空",
];
const ASCII = /[A-Za-z0-9０-９.%+＋#_\-:]/;
const DIGIT = /[0-9０-９]/;
const CN_NUM = new Set(Array.from("零〇一二三四五六七八九十百千万两廿"));
const UNIT = new Set(
  Array.from("年月日个台次倍万亿%元块岁点分秒时天周号位名届期项条家所种类级米里层艘架颗座套张份批轮场强球胜平负冠亚季步招折成"),
);
const SUFFIX = new Set(
  Array.from("员站者性化度率力感业界区场馆院校厂局部科室队团会路街桥楼层岛河湖海赛杯战局"),
);
const CJK = /[\u2e80-\u9fff]/;

export function textUnits(text) {
  let units = 0;
  for (const ch of Array.from(String(text || ""))) {
    const code = ch.codePointAt(0) || 0;
    if (code >= 0x2e80) units += 1;
    else if (/[A-Za-z0-9]/.test(ch)) units += 0.56;
    else if (ch === " ") units += 0.32;
    else units += 0.5;
  }
  return units || 1;
}

function isAscii(ch) {
  return ASCII.test(ch);
}

function segmentStarts(chars) {
  const starts = new Set();
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return starts;
  try {
    const seg = new Intl.Segmenter("zh-CN", { granularity: "word" });
    let index = 0;
    let first = true;
    for (const part of seg.segment(chars.join(""))) {
      if (!first) starts.add(index);
      first = false;
      index += Array.from(part.segment).length;
    }
  } catch {
    return starts;
  }
  return starts;
}

function analyzeBoundaries(chars) {
  const n = chars.length;
  const blocked = new Set();
  const stack = [];
  for (let i = 0; i < n; i += 1) {
    const ch = chars[i];
    if (OPEN.has(ch)) {
      stack.push(i);
      continue;
    }
    if (CLOSE.has(ch)) {
      const open = stack.pop();
      if (open !== undefined && i - open <= 10) {
        for (let k = open + 1; k <= i; k += 1) blocked.add(k);
      } else if (open !== undefined) {
        blocked.add(open + 1);
        blocked.add(i);
      }
      continue;
    }
    if (isAscii(ch)) {
      let j = i;
      while (j < n && isAscii(chars[j])) j += 1;
      for (let m = i + 1; m < j; m += 1) blocked.add(m);
      i = j - 1;
    }
  }

  for (let b = 1; b < n; b += 1) {
    if (DIGIT.test(chars[b - 1]) && UNIT.has(chars[b])) blocked.add(b);
    if (CN_NUM.has(chars[b - 1]) && (CN_NUM.has(chars[b]) || UNIT.has(chars[b]))) blocked.add(b);
    if (SUFFIX.has(chars[b]) && CJK.test(chars[b - 1])) blocked.add(b);
    if (chars[b - 1] === "第" && DIGIT.test(chars[b])) blocked.add(b);
  }

  const joined = chars.join("");
  for (const word of BLOCK_WORDS) {
    let from = 0;
    while (true) {
      const at = joined.indexOf(word, from);
      if (at < 0) break;
      const start = Array.from(joined.slice(0, at)).length;
      const len = Array.from(word).length;
      for (let p = start + 1; p < start + len; p += 1) blocked.add(p);
      from = at + word.length;
    }
  }

  const starts = segmentStarts(chars);
  const wordInterior = new Set();
  if (starts.size > 0) {
    for (let i = 1; i < n; i += 1) {
      if (!starts.has(i)) wordInterior.add(i);
    }
  }

  const unitsBefore = [0];
  for (let u = 0; u < n; u += 1) unitsBefore.push(unitsBefore[u] + textUnits(chars[u]));

  return {
    blocked,
    starts,
    wordInterior,
    unitsBefore,
    total: unitsBefore[n],
  };
}

function boundaryBonus(chars, index, starts) {
  const n = chars.length;
  let delta = 0;
  if (NO_START.has(chars[index])) delta += 22;
  if (NO_END.has(chars[index - 1])) delta += 18;
  if (PUNCT.has(chars[index])) delta += 40;
  if (OPEN.has(chars[index - 1])) delta += 40;

  const after = chars.slice(index, Math.min(n, index + 4)).join("");
  const wordBreak = BREAK_BEFORE_WORDS.some((word) => after.startsWith(word));

  if (PUNCT.has(chars[index - 1])) delta -= 10;
  else if (chars[index - 1] === " " || chars[index - 1] === "·" || chars[index - 1] === "—") delta -= 8;
  else if (wordBreak) delta -= 5;
  else if (BREAK_BEFORE_CHARS.has(chars[index])) delta -= 3;
  else if (starts.has(index) && AFTER_CHARS.has(chars[index - 1])) delta -= 3;
  else if (/[0-9A-Za-z０-９]/.test(chars[index - 1]) !== /[0-9A-Za-z０-９]/.test(chars[index])) delta -= 2;
  else if (starts.size > 0 && !starts.has(index)) delta += 60;

  return delta;
}

export function splitTitleIndex(text) {
  const chars = Array.from(String(text || "").trim());
  const n = chars.length;
  if (n <= 4) return -1;

  const { blocked, starts, wordInterior, unitsBefore, total } = analyzeBoundaries(chars);

  const search = (strictWord) => {
    let best = -1;
    let bestScore = Infinity;
    let bestDist = Infinity;

    for (let index = 1; index < n; index += 1) {
      if (blocked.has(index)) continue;
      if (strictWord && wordInterior.has(index)) continue;
      const leftUnits = unitsBefore[index];
      const rightUnits = total - leftUnits;
      let score = Math.abs(leftUnits - rightUnits);
      if (index < 3) score += 24;
      if (n - index < 3) score += 24;
      score += boundaryBonus(chars, index, starts);

      const dist = Math.abs(index - n / 2);
      if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) < 1e-9 && dist < bestDist)) {
        bestScore = score;
        best = index;
        bestDist = dist;
      }
    }
    return best;
  };

  let best = search(true);
  if (best < 0) best = search(false);
  if (best < 0) best = Math.ceil(n / 2);
  return best;
}

function splitTwo(line) {
  const chars = Array.from(String(line || "").trim());
  if (!chars.length) return [];
  const index = splitTitleIndex(chars.join(""));
  if (index < 0) return [chars.join("")];
  return [chars.slice(0, index).join("").trim(), chars.slice(index).join("").trim()].filter(Boolean);
}

function splitThree(line) {
  const chars = Array.from(String(line || "").trim());
  const n = chars.length;
  if (n <= 9) return splitTwo(chars.join(""));

  const { blocked, starts, wordInterior, unitsBefore, total } = analyzeBoundaries(chars);
  const target = total / 3;

  const search = (strictWord) => {
    let bestPair = null;
    let bestScore = Infinity;
    for (let i = 2; i <= n - 4; i += 1) {
      if (blocked.has(i)) continue;
      if (strictWord && wordInterior.has(i)) continue;
      for (let j = i + 2; j <= n - 2; j += 1) {
        if (blocked.has(j)) continue;
        if (strictWord && wordInterior.has(j)) continue;
        const u1 = unitsBefore[i];
        const u2 = unitsBefore[j] - unitsBefore[i];
        const u3 = total - unitsBefore[j];
        let score =
          Math.abs(u1 - target) +
          Math.abs(u2 - target) +
          Math.abs(u3 - target) +
          (Math.max(u1, u2, u3) - Math.min(u1, u2, u3)) * 0.6;
        if (u1 < 2.5) score += 18;
        if (u2 < 2.5) score += 18;
        if (u3 < 2.5) score += 18;
        score += boundaryBonus(chars, i, starts);
        score += boundaryBonus(chars, j, starts);
        if (score < bestScore) {
          bestScore = score;
          bestPair = [i, j];
        }
      }
    }
    return bestPair;
  };

  const pair = search(true) || search(false);
  if (!pair) return splitTwo(chars.join(""));
  const [i, j] = pair;
  return [
    chars.slice(0, i).join("").trim(),
    chars.slice(i, j).join("").trim(),
    chars.slice(j).join("").trim(),
  ].filter(Boolean);
}

export function splitTitleLines(text, options = {}) {
  const maxLines = Math.max(1, Math.min(4, Number(options.maxLines) || 3));
  const preferSingleMaxUnits = Number.isFinite(Number(options.preferSingleMaxUnits))
    ? Number(options.preferSingleMaxUnits)
    : 8;
  const maxUnitsPerLine = Number.isFinite(Number(options.maxUnitsPerLine))
    ? Number(options.maxUnitsPerLine)
    : 14;
  const rawLines = String(text || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!rawLines.length) return [];
  if (rawLines.length > 1) {
    const expanded = [];
    for (let r = 0; r < rawLines.length; r += 1) {
      const row = rawLines[r];
      if (textUnits(row) > maxUnitsPerLine && expanded.length + (rawLines.length - r) < maxLines) {
        expanded.push(...splitTwo(row));
      } else {
        expanded.push(row);
      }
    }
    return expanded.slice(0, maxLines);
  }
  const single = rawLines[0];
  const units = textUnits(single);
  if (maxLines === 1 || units <= preferSingleMaxUnits) return [single];
  if (maxLines >= 3 && units > maxUnitsPerLine * 1.85) {
    return splitThree(single).slice(0, maxLines);
  }
  return splitTwo(single).slice(0, maxLines);
}

export function formatMultilineTitle(text, options = {}) {
  const lines = splitTitleLines(text, {
    maxLines: Number(options.maxLines) || 2,
    preferSingleMaxUnits: Number.isFinite(Number(options.preferSingleMaxUnits))
      ? Number(options.preferSingleMaxUnits)
      : 10,
    maxUnitsPerLine: Number.isFinite(Number(options.maxUnitsPerLine))
      ? Number(options.maxUnitsPerLine)
      : 12,
  });
  return lines.join("\n");
}

export function truncateAtWordBoundary(text, maxChars = 18) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  const chars = Array.from(clean);
  if (!chars.length) return "";
  const trimTail = (value) => value.replace(/[的了吗呢吧啊和与及或在把被让给为是，,、；;：:。！？!?\s]+$/u, "").trim();
  if (chars.length <= maxChars) return trimTail(clean) || clean;

  const { blocked, wordInterior } = analyzeBoundaries(chars);
  const pickCut = (strictWord) => {
    for (let idx = Math.min(maxChars, chars.length - 1); idx >= Math.max(3, Math.floor(maxChars * 0.45)); idx -= 1) {
      if (blocked.has(idx)) continue;
      if (strictWord && wordInterior.has(idx)) continue;
      const candidate = trimTail(chars.slice(0, idx).join(""));
      if (Array.from(candidate).length >= 3) return candidate;
    }
    return "";
  };

  return pickCut(true) || pickCut(false) || trimTail(chars.slice(0, maxChars).join("")) || chars.slice(0, maxChars).join("");
}

export function fitTitleBlock(text, options = {}) {
  const width = Math.max(120, Number(options.width) || 900);
  const maxHeight = Math.max(0, Number(options.maxHeight) || 0);
  const maxSize = Math.max(12, Number(options.maxSize) || 72);
  const minSize = Math.max(12, Number(options.minSize) || 32);
  const hardMinSize = Math.max(12, Math.min(minSize, Number(options.hardMinSize) || 22));
  const lineHeight = Number(options.lineHeight) || 1.2;
  const letterSpacing = Number(options.letterSpacing) || 0;
  const maxLines = Math.max(1, Math.min(4, Number(options.maxLines) || 3));
  const preferSingleMaxUnits = Number.isFinite(Number(options.preferSingleMaxUnits))
    ? Number(options.preferSingleMaxUnits)
    : 10;
  const maxUnitsPerLine = Number.isFinite(Number(options.maxUnitsPerLine))
    ? Number(options.maxUnitsPerLine)
    : 14;

  const rawText = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!rawText) return { lines: [], size: maxSize };

  const measureLines = (lines) => {
    let sizeByWidth = maxSize;
    for (const line of lines) {
      const units = Math.max(1, textUnits(line));
      const chars = Array.from(line).length;
      const trackExtra = Math.max(0, chars - 1) * Math.max(0, letterSpacing);
      const avail = Math.max(80, width - trackExtra);
      const fitW = Math.floor(avail / (units * 1.08));
      if (fitW < sizeByWidth) sizeByWidth = fitW;
    }
    const sizeByHeight =
      maxHeight > 0 ? Math.floor(maxHeight / (Math.max(1, lines.length) * lineHeight)) : maxSize;
    const bounded = Math.min(maxSize, sizeByWidth, sizeByHeight);
    return { lines, size: Math.max(hardMinSize, bounded) };
  };

  if (rawText.includes("\n")) {
    const manualLines = splitTitleLines(rawText, {
      maxLines,
      preferSingleMaxUnits,
      maxUnitsPerLine,
    });
    return measureLines(manualLines);
  }

  const primaryLines = splitTitleLines(rawText, {
    maxLines: Math.min(2, maxLines),
    preferSingleMaxUnits,
    maxUnitsPerLine,
  });
  const primary = measureLines(primaryLines);
  if (primary.size < minSize && maxLines >= 3 && textUnits(rawText) > 12) {
    const triLines = splitThree(rawText).slice(0, maxLines);
    if (triLines.length > primaryLines.length) {
      const tri = measureLines(triLines);
      if (tri.size > primary.size) return tri;
    }
  }
  return primary;
}
