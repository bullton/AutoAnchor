(function (global) {
  "use strict";

  var PUNCT = new Set(Array.from("，。、；：！？,.;:!?—…"));
  var OPEN = new Set(Array.from("《「『“‘（(【["));
  var CLOSE = new Set(Array.from("》」』”’）)】]"));
  var BREAK_BEFORE_WORDS = [
    "为什么", "那么多", "这也是", "这是", "其实", "不过", "但是", "然而", "因为", "所以",
    "如果", "同时", "以及", "还有", "而是", "不是", "就是", "终于", "已经", "正在",
    "可以", "能够", "需要", "没有", "我们", "你们", "他们", "最后", "其中", "对于",
    "关于", "通过", "随着", "为了", "除了", "包括", "比如", "例如", "自己", "背后",
    "之后", "之前", "以后", "以前", "现在", "目前", "如今", "去年", "今年", "明年"
  ];
  var BREAK_BEFORE_CHARS = new Set(Array.from("而但却也还就又才都更最将把被让使给向从对为在与或及能会要可已正刚曾常总仍尚竟倒均皆等不没别先再只仅很太挺"));
  var AFTER_CHARS = new Set(Array.from("了着过地得吗呢吧啊呀啦嘛"));
  var NO_START = new Set(Array.from("的了着过地得吗呢吧啊呀啦嘛么而且及与和或等以于之"));
  var NO_END = new Set(Array.from("在把被将向给用让使对为从与和及或之第"));
  var BLOCK_WORDS = [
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
    "即将", "开放共享", "独立自主", "圆满成功", "顺利升空", "航天", "空间", "载人", "飞船", "火箭", "升空"
  ];
  var ASCII = /[A-Za-z0-9０-９.%+＋#_\-:]/;
  var DIGIT = /[0-9０-９]/;
  var CN_NUM = new Set(Array.from("零〇一二三四五六七八九十百千万两廿"));
  var UNIT = new Set(Array.from("年月日个台次倍万亿%元块岁点分秒时天周号位名届期项条家所种类级米里层艘架颗座套张份批轮场强球胜平负冠亚季步招折成"));
  var SUFFIX = new Set(Array.from("员站者性化度率力感业界区场馆院校厂局部科室队团会路街桥楼层岛河湖海赛杯战局"));
  var CJK = /[\u2e80-\u9fff]/;

  function textUnits(text) {
    var units = 0;
    Array.from(String(text || "")).forEach(function (ch) {
      var code = ch.codePointAt(0) || 0;
      if (code >= 0x2e80) units += 1;
      else if (/[A-Za-z0-9]/.test(ch)) units += 0.56;
      else if (ch === " ") units += 0.32;
      else units += 0.5;
    });
    return units || 1;
  }

  function isAscii(ch) {
    return ASCII.test(ch);
  }

  function segmentStarts(chars) {
    var starts = new Set();
    if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return starts;
    try {
      var seg = new Intl.Segmenter("zh-CN", { granularity: "word" });
      var index = 0;
      var first = true;
      for (var part of seg.segment(chars.join(""))) {
        if (!first) starts.add(index);
        first = false;
        index += Array.from(part.segment).length;
      }
    } catch (err) {
      return starts;
    }
    return starts;
  }

  function analyzeBoundaries(chars) {
    var n = chars.length;
    var blocked = new Set();
    var stack = [];
    for (var i = 0; i < n; i += 1) {
      var ch = chars[i];
      if (OPEN.has(ch)) {
        stack.push(i);
        continue;
      }
      if (CLOSE.has(ch)) {
        var open = stack.pop();
        if (open !== undefined && i - open <= 10) {
          for (var k = open + 1; k <= i; k += 1) blocked.add(k);
        } else if (open !== undefined) {
          blocked.add(open + 1);
          blocked.add(i);
        }
        continue;
      }
      if (isAscii(ch)) {
        var j = i;
        while (j < n && isAscii(chars[j])) j += 1;
        for (var m = i + 1; m < j; m += 1) blocked.add(m);
        i = j - 1;
      }
    }

    for (var b = 1; b < n; b += 1) {
      if (DIGIT.test(chars[b - 1]) && UNIT.has(chars[b])) blocked.add(b);
      if (CN_NUM.has(chars[b - 1]) && (CN_NUM.has(chars[b]) || UNIT.has(chars[b]))) blocked.add(b);
      if (SUFFIX.has(chars[b]) && CJK.test(chars[b - 1])) blocked.add(b);
      if (chars[b - 1] === "第" && DIGIT.test(chars[b])) blocked.add(b);
    }

    var joined = chars.join("");
    BLOCK_WORDS.forEach(function (word) {
      var from = 0;
      while (true) {
        var at = joined.indexOf(word, from);
        if (at < 0) return;
        var start = Array.from(joined.slice(0, at)).length;
        var len = Array.from(word).length;
        for (var p = start + 1; p < start + len; p += 1) blocked.add(p);
        from = at + word.length;
      }
    });

    var starts = segmentStarts(chars);
    var wordInterior = new Set();
    if (starts.size > 0) {
      for (var w = 1; w < n; w += 1) {
        if (!starts.has(w)) wordInterior.add(w);
      }
    }

    var unitsBefore = [0];
    for (var u = 0; u < n; u += 1) unitsBefore.push(unitsBefore[u] + textUnits(chars[u]));

    return {
      blocked: blocked,
      starts: starts,
      wordInterior: wordInterior,
      unitsBefore: unitsBefore,
      total: unitsBefore[n]
    };
  }

  function boundaryBonus(chars, index, starts) {
    var n = chars.length;
    var delta = 0;
    if (NO_START.has(chars[index])) delta += 22;
    if (NO_END.has(chars[index - 1])) delta += 18;
    if (PUNCT.has(chars[index])) delta += 40;
    if (OPEN.has(chars[index - 1])) delta += 40;

    var after = chars.slice(index, Math.min(n, index + 4)).join("");
    var wordBreak = BREAK_BEFORE_WORDS.some(function (word) {
      return after.startsWith(word);
    });

    if (PUNCT.has(chars[index - 1])) delta -= 10;
    else if (chars[index - 1] === " " || chars[index - 1] === "·" || chars[index - 1] === "—") delta -= 8;
    else if (wordBreak) delta -= 5;
    else if (BREAK_BEFORE_CHARS.has(chars[index])) delta -= 3;
    else if (starts.has(index) && AFTER_CHARS.has(chars[index - 1])) delta -= 3;
    else if (/[0-9A-Za-z０-９]/.test(chars[index - 1]) !== /[0-9A-Za-z０-９]/.test(chars[index])) delta -= 2;
    else if (starts.size > 0 && !starts.has(index)) delta += 60;

    return delta;
  }

  function splitTitleIndex(text) {
    var chars = Array.from(String(text || "").trim());
    var n = chars.length;
    if (n <= 4) return -1;

    var analysis = analyzeBoundaries(chars);
    var blocked = analysis.blocked;
    var starts = analysis.starts;
    var wordInterior = analysis.wordInterior;
    var unitsBefore = analysis.unitsBefore;
    var total = analysis.total;

    function search(strictWord) {
      var best = -1;
      var bestScore = Infinity;
      var bestDist = Infinity;

      for (var index = 1; index < n; index += 1) {
        if (blocked.has(index)) continue;
        if (strictWord && wordInterior.has(index)) continue;
        var leftUnits = unitsBefore[index];
        var rightUnits = total - leftUnits;
        var score = Math.abs(leftUnits - rightUnits);
        if (index < 3) score += 24;
        if (n - index < 3) score += 24;
        score += boundaryBonus(chars, index, starts);

        var dist = Math.abs(index - n / 2);
        if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) < 1e-9 && dist < bestDist)) {
          bestScore = score;
          best = index;
          bestDist = dist;
        }
      }
      return best;
    }

    var best = search(true);
    if (best < 0) best = search(false);
    if (best < 0) best = Math.ceil(n / 2);
    return best;
  }

  function splitTwo(line) {
    var chars = Array.from(String(line || "").trim());
    if (!chars.length) return [];
    var index = splitTitleIndex(chars.join(""));
    if (index < 0) return [chars.join("")];
    return [chars.slice(0, index).join("").trim(), chars.slice(index).join("").trim()].filter(Boolean);
  }

  function splitThree(line) {
    var chars = Array.from(String(line || "").trim());
    var n = chars.length;
    if (n <= 9) return splitTwo(chars.join(""));

    var analysis = analyzeBoundaries(chars);
    var blocked = analysis.blocked;
    var starts = analysis.starts;
    var wordInterior = analysis.wordInterior;
    var unitsBefore = analysis.unitsBefore;
    var total = analysis.total;
    var target = total / 3;

    function search(strictWord) {
      var bestPair = null;
      var bestScore = Infinity;
      for (var i = 2; i <= n - 4; i += 1) {
        if (blocked.has(i)) continue;
        if (strictWord && wordInterior.has(i)) continue;
        for (var j = i + 2; j <= n - 2; j += 1) {
          if (blocked.has(j)) continue;
          if (strictWord && wordInterior.has(j)) continue;
          var u1 = unitsBefore[i];
          var u2 = unitsBefore[j] - unitsBefore[i];
          var u3 = total - unitsBefore[j];
          var score =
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
    }

    var pair = search(true) || search(false);
    if (!pair) return splitTwo(chars.join(""));
    var i = pair[0];
    var j = pair[1];
    return [
      chars.slice(0, i).join("").trim(),
      chars.slice(i, j).join("").trim(),
      chars.slice(j).join("").trim()
    ].filter(Boolean);
  }

  function splitTitleLines(text, options) {
    var opts = options && typeof options === "object" ? options : {};
    var maxLines = Math.max(1, Math.min(4, Number(opts.maxLines) || 3));
    var preferSingleMaxUnits = Number.isFinite(Number(opts.preferSingleMaxUnits)) ? Number(opts.preferSingleMaxUnits) : 8;
    var maxUnitsPerLine = Number.isFinite(Number(opts.maxUnitsPerLine)) ? Number(opts.maxUnitsPerLine) : 14;
    var rawLines = String(text || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    if (!rawLines.length) return [];
    if (rawLines.length > 1) {
      var expanded = [];
      for (var r = 0; r < rawLines.length; r += 1) {
        var row = rawLines[r];
        if (textUnits(row) > maxUnitsPerLine && expanded.length + (rawLines.length - r) < maxLines) {
          expanded = expanded.concat(splitTwo(row));
        } else {
          expanded.push(row);
        }
      }
      return expanded.slice(0, maxLines);
    }
    var single = rawLines[0];
    var units = textUnits(single);
    if (maxLines === 1 || units <= preferSingleMaxUnits) return [single];
    if (maxLines >= 3 && units > maxUnitsPerLine * 1.85) {
      return splitThree(single).slice(0, maxLines);
    }
    return splitTwo(single).slice(0, maxLines);
  }

  function formatMultilineTitle(text, options) {
    var opts = options && typeof options === "object" ? options : {};
    return splitTitleLines(text, {
      maxLines: Number(opts.maxLines) || 2,
      preferSingleMaxUnits: Number.isFinite(Number(opts.preferSingleMaxUnits)) ? Number(opts.preferSingleMaxUnits) : 10,
      maxUnitsPerLine: Number.isFinite(Number(opts.maxUnitsPerLine)) ? Number(opts.maxUnitsPerLine) : 12
    }).join("\n");
  }

  function fitTitleBlock(text, options) {
    var opts = options && typeof options === "object" ? options : {};
    var width = Math.max(120, Number(opts.width) || 900);
    var maxHeight = Math.max(0, Number(opts.maxHeight) || 0);
    var maxSize = Math.max(12, Number(opts.maxSize) || 72);
    var minSize = Math.max(12, Number(opts.minSize) || 32);
    var hardMinSize = Math.max(12, Math.min(minSize, Number(opts.hardMinSize) || 22));
    var lineHeight = Number(opts.lineHeight) || 1.2;
    var letterSpacing = Number(opts.letterSpacing) || 0;
    var maxLines = Math.max(1, Math.min(4, Number(opts.maxLines) || 3));
    var preferSingleMaxUnits = Number.isFinite(Number(opts.preferSingleMaxUnits)) ? Number(opts.preferSingleMaxUnits) : 10;
    var maxUnitsPerLine = Number.isFinite(Number(opts.maxUnitsPerLine)) ? Number(opts.maxUnitsPerLine) : 14;

    var rawText = String(text || "").replace(/\r\n?/g, "\n").trim();
    if (!rawText) return { lines: [], size: maxSize };

    function measureLines(lines) {
      var sizeByWidth = maxSize;
      for (var i = 0; i < lines.length; i += 1) {
        var line = lines[i];
        var units = Math.max(1, textUnits(line));
        var chars = Array.from(line).length;
        var trackExtra = Math.max(0, chars - 1) * Math.max(0, letterSpacing);
        var avail = Math.max(80, width - trackExtra);
        var fitW = Math.floor(avail / (units * 1.08));
        if (fitW < sizeByWidth) sizeByWidth = fitW;
      }
      var sizeByHeight = maxHeight > 0
        ? Math.floor(maxHeight / (Math.max(1, lines.length) * lineHeight))
        : maxSize;
      var bounded = Math.min(maxSize, sizeByWidth, sizeByHeight);
      return { lines: lines, size: Math.max(hardMinSize, bounded) };
    }

    if (rawText.indexOf("\n") >= 0) {
      var manualLines = splitTitleLines(rawText, {
        maxLines: maxLines,
        preferSingleMaxUnits: preferSingleMaxUnits,
        maxUnitsPerLine: maxUnitsPerLine
      });
      return measureLines(manualLines);
    }

    var primaryLines = splitTitleLines(rawText, {
      maxLines: Math.min(2, maxLines),
      preferSingleMaxUnits: preferSingleMaxUnits,
      maxUnitsPerLine: maxUnitsPerLine
    });
    var primary = measureLines(primaryLines);
    if (primary.size < minSize && maxLines >= 3 && textUnits(rawText) > 12) {
      var triLines = splitThree(rawText).slice(0, maxLines);
      if (triLines.length > primaryLines.length) {
        var tri = measureLines(triLines);
        if (tri.size > primary.size) return tri;
      }
    }
    return primary;
  }

  global.OdTitleBreak = {
    textUnits: textUnits,
    splitTitleIndex: splitTitleIndex,
    splitTitleLines: splitTitleLines,
    formatMultilineTitle: formatMultilineTitle,
    fitTitleBlock: fitTitleBlock
  };
})(typeof window !== "undefined" ? window : globalThis);
