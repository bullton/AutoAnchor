import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { files, paths, readVideoSpec } from "./config.mjs";
import { planScenes, loadAiConfig, resolveApiKey } from "./ai.mjs";
import { normalizeMultilineTitle } from "./props-shared.mjs";
import { applyMediaReviewOverrides, refineScenePhotoQueries } from "./photo-query.mjs";
import { formatMultilineTitle, textUnits, truncateAtWordBoundary } from "./title-break.mjs";
import {
  compileRegex,
  hasDomainPlaceMention,
  loadDomainRules,
  matchBarTitle,
  matchCityRule,
  matchPhotoForScene,
  matchPhotoKeyAlias,
  matchSeriesFallbackTitle,
} from "./curated.mjs";
import {
  PLAN_VERSION,
  normalizePlanDetailed,
  planToScenes,
  roleOfLayout,
  sceneCountBounds,
  variantsOfRole,
  variantLayout,
} from "./plan.mjs";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

const scriptPath = path.resolve(arg("script", files.script));
const outPath = path.resolve(arg("out", files.slides));
const planArg = String(arg("plan", "") || "").trim();
const planPath = planArg ? path.resolve(planArg) : path.join(path.dirname(outPath), "plan.json");
const seriesTitleArg = String(arg("series-title", "") || "").trim();
const seriesTaglineArg = String(arg("series-tagline", "") || "").trim();

if (!fs.existsSync(scriptPath)) {
  console.error(`找不到文案文件：${scriptPath}`);
  process.exit(1);
}

const raw = fs.readFileSync(scriptPath, "utf8").replace(/\r/g, "");
const scriptHash = crypto
  .createHash("sha1")
  .update(raw.replace(/^\uFEFF/, "").replace(/\s+/g, ""))
  .digest("hex")
  .slice(0, 16);
const photoOverrideFile = paths.episodeDir
  ? path.join(paths.output, "photo-overrides.json")
  : path.join(paths.root, "pipeline", "photo-overrides.json");

const DISCOURSE =
  /^(数据显示|更关键的是|值得注意的是|更重要的是|简单来说|总的来说|首先|其次|最后|此外|同时|因此|所以|但是|不过|其实|换句话说|我们发现|我认为|我们的)[，,：:]?\s*/;

const ORDINAL = /^(第[一二三四五六七八九十]+|其一|其二|其三)[，,、：:\s]+/;

function cleanClause(input) {
  let t = input.trim().replace(/\*\*/g, "");
  for (let i = 0; i < 2; i += 1) t = t.replace(DISCOURSE, "").trim();
  t = t.replace(ORDINAL, "").trim();
  return t.replace(/[。！？!?；;，,、\s”"']+$/g, "").trim();
}

function splitSentences(paragraph) {
  return paragraph
    .split(/(?<=[。！？!?；;])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function splitClauses(sentence) {
  return sentence
    .split(/[，,、；;：:]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function numberTokens(sentence) {
  const tokens = [];
  const re = /(\d+(?:\.\d+)?)\s*(%|％|倍|台|个|小时|分钟|秒|天|周|页|条|招|人|次|万|亿|GB|TB|核|步|年|个月)?/g;
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const value = parseFloat(m[1]);
    const unit = (m[2] ?? "").replace("％", "%");
    tokens.push({ value, raw: m[1], unit });
  }
  return tokens;
}

function pickHeroNumber(sentence) {
  const tokens = numberTokens(sentence);
  if (tokens.length === 0) return null;

  const pcts = tokens.filter((t) => t.unit === "%");
  const hasChange = /跃升|下降|提升|增长|减少|降低|上升|节省|缩短|升到|升至|提高到|降至|降到/.test(sentence);
  if (pcts.length >= 2 && hasChange) {
    const last = pcts[pcts.length - 1];
    return { number: last.raw, unit: "%", value: last.value };
  }

  const years = tokens.filter((t) => t.unit === "年" && t.value >= 1900 && t.value <= 2100);
  if (years.length) return { number: years[0].raw, unit: "年", value: years[0].value };

  const strong = tokens.find(
    (t) => t.unit === "%" || t.unit === "倍" || t.value >= 100,
  );
  if (strong) return { number: strong.raw, unit: strong.unit, value: strong.value };
  return null;
}

function simplifyUnit(unit) {
  const map = { 个小时: "小时", 个分钟: "分钟", 个台: "台" };
  return map[unit] ?? unit;
}

function buildSlide(sentence, i, total) {
  const display = sentence.replace(/[。！？!?；;]+$/g, "").trim();
  const kicker = String(i + 1).padStart(2, "0") + " / " + String(total).padStart(2, "0");
  const id = `s${String(i + 1).padStart(2, "0")}`;
  const base = { id, index: i, total, kicker, speech: sentence };

  if (i === 0) {
    const clauses = splitClauses(display).map(cleanClause).filter(Boolean);
    const shortLead = clauses.length > 1 && clauses[0].length <= 12;
    return {
      ...base,
      type: "title",
      kicker: "",
      title: shortLead ? clauses[0] : display,
      caption: shortLead ? clauses.slice(1).join(" · ") : "",
    };
  }

  if (i === total - 1) {
    const clauses = splitClauses(display).map(cleanClause).filter(Boolean);
    return {
      ...base,
      type: "closing",
      title: display,
      caption: clauses.length >= 2 ? clauses.slice(1).join(" · ") : "END",
    };
  }

  const clauses = splitClauses(display).map(cleanClause).filter((s) => s.length > 0);

  if (/[？?]/.test(sentence) || clauses.length === 0) {
    return { ...base, type: "quote", title: display, caption: "" };
  }

  const withNumbers = clauses.filter((c) => /\d/.test(c));
  const others = clauses.filter((c) => !/\d/.test(c));

  let title = clauses[0];
  let body = clauses.slice(1);

  if (withNumbers.length >= 2) {
    const firstOther = others.find((c) => c.length >= 4);
    title = firstOther ?? withNumbers[0];
    body = clauses.filter((c) => c !== title);
  }

  if (body.length === 0) {
    return { ...base, type: "quote", title: display, caption: "" };
  }

  return { ...base, type: "bullets", title, body: body.slice(0, 3) };
}

const paragraphs = raw
  .split(/\n\s*\n/)
  .map((p) => p.trim())
  .filter(Boolean);

const sentences = [];
paragraphs.forEach((para) => {
  for (const s of splitSentences(para)) {
    if (s.replace(/[\s。！？!?；;，,、]/g, "").length < 1) continue;
    sentences.push(s);
  }
});

if (sentences.length === 0) {
  console.error("文案为空或无法切分，请检查 input/script.txt");
  process.exit(1);
}

const slides = sentences.map((s, i) => buildSlide(s, i, sentences.length));

// ---------- 幕规划（6–8 幕，参考技能包的信息块切分） ----------

const domainRules = loadDomainRules();

function cityPhotoKey(text) {
  return matchCityRule(text, domainRules)?.photoKey || "";
}

function cityPhotoQuery(key) {
  const hit = (domainRules.cities || []).find((city) => city.photoKey === key);
  return hit?.query || "";
}

function photoForScene(barTitle, text) {
  return matchPhotoForScene(barTitle, text, domainRules);
}

function joinSentences(list) {
  return list.join(" ");
}

/** 按字数做 DP 分组；短文案取 5–8 幕，长文案按总句数动态扩展幕数 */
function planGroups(list) {
  if (!list.length) return [];
  const lens = list.map((s) => s.length);
  const totalChars = lens.reduce((a, b) => a + b, 0);
  const isLong = list.length > 31;
  const bounds = isLong ? sceneCountBounds(list.length) : null;
  const maxPerScene = isLong ? Math.max(4, Math.min(6, Math.ceil(list.length / 16))) : 4;
  const minK = isLong
    ? Math.min(list.length, Math.max(bounds.min, Math.ceil(list.length / maxPerScene)))
    : Math.min(5, list.length);
  const maxK = isLong ? Math.min(list.length, bounds.max) : Math.min(8, list.length);

  const solve = (K) => {
    const avg = totalChars / K;
    const INF = Number.POSITIVE_INFINITY;
    const dp = Array.from({ length: K + 1 }, () => Array(list.length + 1).fill(INF));
    const back = Array.from({ length: K + 1 }, () => Array(list.length + 1).fill(-1));
    dp[0][0] = 0;

    for (let k = 1; k <= K; k += 1) {
      for (let i = k; i <= list.length; i += 1) {
        let chars = 0;
        for (let j = i - 1; j >= k - 1; j -= 1) {
          chars += lens[j];
          const count = i - j;
          if (count > maxPerScene) break;
          if (k === 1 && count > Math.min(3, maxPerScene)) continue;
          let cost = ((chars - avg) ** 2) / 100;
          if (chars > 92 && count > 1) cost += 240;
          if (chars > 120) cost += 900;
          if (count === 1 && chars < 20) cost += 60;
          const candidate = dp[k - 1][j] + cost;
          if (candidate < dp[k][i]) {
            dp[k][i] = candidate;
            back[k][i] = j;
          }
        }
      }
    }
    if (!Number.isFinite(dp[K][list.length])) return null;

    const groups = [];
    let i = list.length;
    for (let k = K; k >= 1; k -= 1) {
      const j = back[k][i];
      groups.unshift([j, i]);
      i = j;
    }
    return { groups, cost: dp[K][list.length] };
  };

  let best = null;
  for (let K = minK; K <= maxK; K += 1) {
    const res = solve(K);
    if (!res) continue;
    if (!best || res.cost < best.cost) best = { ...res, K };
  }
  if (!best) {
    const groups = [];
    const step = Math.max(1, maxPerScene);
    for (let start = 0; start < list.length; start += step) {
      groups.push([start, Math.min(list.length, start + step)]);
    }
    return groups;
  }
  return best.groups;
}

const groups = planGroups(sentences);

function pickTitle(clauses, fallback) {
  const scored = clauses
    .map((c) => {
      let score = 0;
      if (/\d/.test(c)) score += 3;
      if (/[？！?!%]/.test(c)) score += 2;
      if (/(突破|逆转|重返|横扫|爆发|暴跌|暴涨|翻倍|关键|真相|原因|攻略|避坑|秘诀|重磅|首次)/.test(c)) score += 2;
      if (c.length >= 6 && c.length <= 18) score += 2;
      if (c.length > 22) score -= 2;
      return { c, score };
    })
    .sort((a, b) => b.score - a.score);
  const best = (scored[0]?.c || fallback)
    .replace(/[“”"《》]/g, "")
    .replace(/^[（(【\s]+/, "")
    .replace(/[。；;，,、]+$/u, "")
    .trim();
  const len = Array.from(best).length;
  return len > 20 ? truncateAtWordBoundary(best, 20) : best;
}

function sceneLayout(idx, total, words, clauses, hero, numericClauses) {
  if (idx === 0) return "hero";
  if (idx === total - 1) return "closing";
  if (numericClauses.length >= 2) return "bars";
  if (hero && numericClauses.length >= 1 && words.length <= 90) return "number";
  if (/(第一|第二|其一|其二|首先|其次)/.test(words) && clauses.length >= 2) return "list";
  if (/(相比|对比|而|却|高于|低于|相反)/.test(words) && clauses.length >= 2) return "compare";
  if (clauses.length >= 2) return "band";
  return "abstract";
}

/** 内容驱动的幕角色：先判断这一幕在片子里干什么 */
function roleForScene(idx, total, words, layout, hero, numericClauses) {
  if (idx === 0) return "hook";
  if (idx === total - 1) return "closing";
  if (layout === "bars" || layout === "number") return "data";
  if (layout === "compare" || /(相比|对比|相反|高于|低于|前者|后者)/.test(words)) return "compare";
  if (/(步骤|流程|先[，,]|然后|接着|最后一步|第一步|第二步)/.test(words)) return "process";
  if (layout === "list" || /(第一|第二|其一|其二|首先|其次)/.test(words)) return "list";
  if (/[？?]/.test(words)) return "quote";
  if (/(位于|地点|现场|走进|来到)/.test(words) || hasDomainPlaceMention(words, domainRules)) return "place";
  if (/(原来|真相|真相是|发现|揭晓|最终|结论|答案)/.test(words)) return "reveal";
  return roleOfLayout(layout);
}

function chooseVariant(role, idx, layout, numericCount, hero) {
  const list = variantsOfRole(role);
  if (role === "hook") return list[idx % list.length];
  if (role === "closing") return list[0];
  if (role === "data") {
    if (layout === "bars") return "bars";
    if (numericCount >= 2) return "stat-row";
    if (hero) return "stat-hero";
    return idx % 2 === 0 ? "progress" : "stat-row";
  }
  if (role === "list") return idx % 2 === 0 ? "list-stack" : numericCount >= 1 ? "list-cards" : "list-chips";
  return list[idx % list.length];
}

function defaultFocalForRole(role) {
  if (role === "data") return "number";
  if (role === "quote") return "quote";
  if (role === "place") return "photo";
  if (role === "reveal") return "keyword";
  return "title";
}

function defaultTransitionForRole(role, idx) {
  if (idx === 0) return "cut";
  if (role === "data") return "push";
  if (role === "compare") return "wipe";
  if (role === "quote") return "blur";
  if (role === "reveal") return "scale";
  return "fade";
}

function defaultPaceForRole(role) {
  if (role === "data" || role === "compare") return "fast";
  if (role === "quote" || role === "closing") return "calm";
  return "steady";
}

function extractHeuristicEmphasis(lines, hero) {
  const list = [];
  const push = (token) => {
    const clean = String(token || "").replace(/\s+/g, " ").trim();
    if (clean && !list.includes(clean)) list.push(clean);
  };
  for (const line of lines) {
    for (const m of line.matchAll(/(\d+(?:\.\d+)?\s*(?:%|％|倍|亿|万|年|个月|小时|分钟|天|台|个|次)?)/g)) {
      push(m[1]);
      if (list.length >= 4) return list;
    }
    for (const m of line.matchAll(/[「“"']([^」”"'\n]{2,10})[」”"']/g)) {
      push(m[1]);
      if (list.length >= 4) return list;
    }
  }
  if (!list.length && hero?.number) push(`${hero.number}${simplifyUnit(hero.unit || "")}`);
  return list.slice(0, 4);
}

let scenes = groups.map(([from, to], idx) => {
  const lines = sentences.slice(from, to);
  const words = lines.join("");
  const clauses = lines
    .flatMap((s) => splitClauses(s))
    .map(cleanClause)
    .filter((c) => c.length >= 2);

  const heroCandidates = lines.map(pickHeroNumber).filter(Boolean);
  const hero = heroCandidates.sort((a, b) => (b.unit === "%" ? 1 : 0) - (a.unit === "%" ? 1 : 0))[0] || null;

  const numericClauses = clauses.filter((c) => /\d/.test(c));
  const title = pickTitle(clauses, clauses[0] || "…");
  const baseLayout = sceneLayout(idx, groups.length, words, clauses, hero, numericClauses);
  const role = roleForScene(idx, groups.length, words, baseLayout, hero, numericClauses);
  const variant = chooseVariant(role, idx, baseLayout, numericClauses.length, hero);
  const layout = variantLayout(variant);

  const stripMarks = (c) => c.replace(/[“”"]/g, "");
  const DROP_LEAD = /^(这|那|为什么|为何|如何|怎样|怎么|是否|不管|不论|无论|如果|假如|即使|哪怕)/;
  const CUT_LEAD = /^(但是|但|而是|所以|因此|因为|不过|另外|同时|而且|并且|以及|包括|其中)/;
  const bullets = clauses
    .map(stripMarks)
    .filter((c) => c !== title && c.length >= 3 && !DROP_LEAD.test(c))
    .map((c) => c.replace(CUT_LEAD, "").trim())
    .filter((c) => c.length >= 3)
    .map((c) => (c.length > 22 ? c.slice(0, 22) : c))
    .slice(0, 3);

  const emphasis = extractHeuristicEmphasis(lines, hero);

  const lineIds = slides.slice(from, to).map((s) => s.id);
  let barTitle = "专题";
  if (idx === 0) barTitle = "开场";
  else if (idx === groups.length - 1) barTitle = "行动建议";
  else barTitle = matchBarTitle(words, domainRules) || "专题";

  const photo = photoForScene(barTitle, words);

  return {
    id: `sc${String(idx + 1).padStart(2, "0")}`,
    index: idx,
    total: groups.length,
    kicker: `${String(idx + 1).padStart(2, "0")} / ${String(groups.length).padStart(2, "0")}`,
    barTitle,
    tag: barTitle,
    role,
    variant,
    layout,
    focal: defaultFocalForRole(role),
    transition: defaultTransitionForRole(role, idx),
    pace: defaultPaceForRole(role),
    title,
    bullets,
    number: hero ? hero.number : "",
    unit: hero ? simplifyUnit(hero.unit) : "",
    emphasis,
    emphasisCues: emphasis.map((text) => ({ text })),
    lines,
    lineIds,
    speech: joinSentences(lines),
    photoKey: photo.key,
    photoQuery: photo.query,
    wikiTitle: photo.wikiTitle,
    mood: layout === "hero" || layout === "closing" ? "dramatic" : "steady",
  };
});

// 避免连续两幕同一构图变体，保持节奏
for (let i = 1; i < scenes.length; i += 1) {
  const cur = scenes[i];
  const prev = scenes[i - 1];
  if (!cur.variant || cur.variant !== prev.variant) continue;
  const list = variantsOfRole(cur.role);
  const index = Math.max(0, list.indexOf(cur.variant));
  cur.variant = list[(index + 1) % list.length] || cur.variant;
  cur.layout = variantLayout(cur.variant);
}

let planSource = "heuristic";
let planModel = "";
let aiFallbackReason = "";
let plannedSeries = { title: "", tagline: "" };
const videoSpec = readVideoSpec();

function emphasisOf(lines) {
  const list = [];
  for (const line of lines) {
    for (const m of line.matchAll(/(\d+(?:\.\d+)?\s*(?:%|倍|亿|万|年|个月)?)/g)) {
      const token = m[1].trim();
      if (token && !list.includes(token)) list.push(token);
    }
  }
  return list;
}

function logScene(scene) {
  const displayTitle = String(scene.title || "").replace(/\n+/g, " / ");
  console.log(
    `[01] ${scene.id} [${scene.role || "?"}/${scene.variant || scene.layout}] 「${displayTitle}」 · ` +
      `${scene.lines.length} 句 / ${scene.bullets.length} 要点 · 图 ${scene.photoKey}` +
      (scene.photoQuery ? ` ← "${scene.photoQuery}"` : ""),
  );
}

function readExternalPlan() {
  let raw = null;
  try {
    const episodePlan = paths.episodeDir ? path.join(paths.episodeDir, "contracts", "plan.json") : "";
    const file = planArg
      ? planPath
      : [episodePlan, path.join(path.dirname(outPath), "plan.json"), path.join(paths.output, "plan.json")]
          .filter(Boolean)
          .find((candidate) => fs.existsSync(candidate));
    if (!file) return null;
    raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    const meta = raw?.meta || {};
    const fromContract = Boolean(episodePlan && path.resolve(file) === path.resolve(episodePlan));
    if (!planArg) {
      if (!fromContract && meta.source !== "external") return null;
      const hash = meta.scriptHash || raw?.scriptHash;
      if (hash && hash !== scriptHash) {
        console.warn(`[01] 外部方案与当前文案不一致（${String(hash).slice(0, 8)} ≠ ${scriptHash.slice(0, 8)}），已忽略`);
        return null;
      }
      if (!fromContract && !hash) return null;
    }
    const detailed = normalizePlanDetailed(raw, sentences.length);
    if (!detailed.ok || !detailed.scenes) {
      const bounds = sceneCountBounds(sentences.length);
      console.warn(`[01] 外部方案结构不合格（需连续覆盖 ${sentences.length} 句、${bounds.min}-${bounds.max} 幕），已忽略`);
      return null;
    }
    return {
      scenes: detailed.scenes,
      seriesTitle: detailed.seriesTitle || "",
      seriesTagline: detailed.seriesTagline || "",
      model: String(meta.model || "external"),
      file,
    };
  } catch (err) {
    if (planArg) console.warn(`[01] 读取外部方案失败：${err?.message || err}`);
    return null;
  }
}

const externalPlan = readExternalPlan();
if (externalPlan) {
  scenes = planToScenes(externalPlan.scenes, sentences, slides);
  plannedSeries = {
    title: externalPlan.seriesTitle || "",
    tagline: externalPlan.seriesTagline || "",
  };
  planSource = "external";
  planModel = externalPlan.model;
  console.log(`[01] 使用外部导演方案：${path.basename(externalPlan.file)} · ${scenes.length} 幕`);
  for (const scene of scenes) logScene(scene);
} else {
  try {
    const totalChars = sentences.join("").replace(/\s/g, "").length;
    console.log(`[01] 文案解析：${sentences.length} 句 / ${totalChars} 字`);
    const cfg = loadAiConfig();
    if (cfg.enabled) {
      const hasKey = Boolean(resolveApiKey(cfg));
      console.log(`[01] AI 分镜：${cfg.model} @ ${cfg.baseUrl}（key ${hasKey ? "已配置" : `缺失：${cfg.keyEnv}`}，temperature ${cfg.temperature}）`);
      if (hasKey) console.log("[01] 正在请求模型，等待结构化分镜…");
    }

    const planned = await planScenes(sentences, {
      script: raw,
      aspectRatio: videoSpec.aspectRatio,
      brief: seriesTaglineArg || seriesTitleArg || "",
    });
    if (planned.ok && planned.scenes.length >= 4) {
      const usage = planned.usage
        ? `tokens ${planned.usage.prompt_tokens ?? "?"}+${planned.usage.completion_tokens ?? "?"}`
        : "tokens 未返回";
      console.log(`[01] AI 返回正常：${(planned.elapsedMs / 1000).toFixed(1)}s，${usage}，${planned.scenes.length} 幕`);
      scenes = planToScenes(planned.scenes, sentences, slides);
      plannedSeries = {
        title: planned.seriesTitle || "",
        tagline: planned.seriesTagline || "",
      };
      planSource = `ai:${planned.model}`;
      planModel = planned.model;
      fs.writeFileSync(
        path.join(path.dirname(outPath), "plan.ai.json"),
        JSON.stringify(
          {
            version: PLAN_VERSION,
            model: planned.model,
            createdAt: new Date().toISOString(),
            seriesTitle: plannedSeries.title,
            seriesTagline: plannedSeries.tagline,
            scenes: planned.scenes,
          },
          null,
          2,
        ),
        "utf8",
      );
      console.log(`分镜来源：AI（${planned.model}）`);
      for (const scene of scenes) logScene(scene);
    } else if (planned.reason && planned.reason !== "disabled") {
      aiFallbackReason = String(planned.reason);
      console.warn(`[01] AI 分镜不可用：${planned.reason}；已回退规则版`);
      if (planned.preview) console.warn(`[01] 模型原始输出片段：${planned.preview}`);
      if (planned.elapsedMs) console.warn(`[01] 本次请求耗时 ${(planned.elapsedMs / 1000).toFixed(1)}s`);
    } else {
      console.log("[01] 分镜来源：规则版（AI 未启用）");
    }
  } catch (err) {
    aiFallbackReason = String(err?.message || err || "unknown");
    console.warn(`[01] AI 分镜异常：${aiFallbackReason}；已回退规则版`);
  }
}

for (const scene of scenes) {
  if (scene.title && !scene.title.includes("\n") && textUnits(scene.title) > 10.5) {
    const formatted = formatMultilineTitle(scene.title, {
      maxLines: 3,
      preferSingleMaxUnits: 10.5,
      maxUnitsPerLine: 11.5,
    });
    if (formatted) scene.title = formatted;
  }
}

function cleanSeriesText(input) {
  return String(input || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\*\*/g, "")
    .replace(/[《》]/g, "")
    .split("\n")
    .map((line) =>
      line
        .replace(/^[#>\-\s"'“”‘’]+/u, "")
        .replace(/["'“”‘’]/g, "")
        .replace(/[。；;，,、\s]+$/u, "")
        .trim(),
    )
    .filter(Boolean)
    .join("\n");
}

function fitSeriesTitle(input, max = 18) {
  const clean = cleanSeriesText(input);
  if (!clean) return "";
  if (clean.includes("\n")) return normalizeMultilineTitle(clean, max, 2);
  const chars = Array.from(clean);
  if (chars.length <= max) return clean.replace(/[。！？!?；;，,、\s]+$/u, "").trim();
  const clauseAt = clean.search(/[，,、；;：:。！？!?]/u);
  if (clauseAt > 3) {
    const clause = truncateAtWordBoundary(clean.slice(0, clauseAt), max);
    if (Array.from(clause).length >= 4) return clause;
  }
  return truncateAtWordBoundary(clean, max);
}

function keywordSeriesTitle(corpus) {
  const suffix = corpus.match(/小技巧|技巧|指南|攻略|清单|方法|常识|知识|教程|秘籍|秘笈|避坑|测评/u);
  if (!suffix) return "";
  const before = Array.from(corpus.slice(Math.max(0, suffix.index - 4), suffix.index).replace(/[^\u4e00-\u9fa5]/gu, ""))
    .slice(-2)
    .join("");
  return `${before}${suffix[0]}`;
}

function deriveSeries(text, sentenceList, sceneListArg = []) {
  const corpus = `${text} ${sentenceList.join("")}`;
  const city = matchCityRule(corpus, domainRules)?.name || "";

  const firstSentence = sentenceList[0] || text;
  const clauses = splitClauses(firstSentence).map(cleanSeriesText).filter(Boolean);
  const firstSceneTitle = cleanSeriesText(sceneListArg[0]?.title);
  const headline = firstSceneTitle || clauses[0] || cleanSeriesText(firstSentence);
  const headlineSingle = headline.replace(/\n+/g, "");
  const headlineLength = Array.from(headlineSingle).length;

  let title = headlineLength >= 4 && headlineLength <= 20 ? headline : "";
  if (!title) {
    const hint = keywordSeriesTitle(corpus);
    if (hint) title = city && !hint.includes(city) ? `${city}${hint}` : hint;
  }
  if (!title) {
    title = matchSeriesFallbackTitle(corpus, city, domainRules);
  }
  if (!title) title = fitSeriesTitle(headline, 18);
  if (Array.from(title.replace(/\n+/g, "")).length < 4) {
    title = fitSeriesTitle(headline, 18) || fitSeriesTitle(sentenceList[0] || text, 18) || title;
  }

  const taglineCandidates = [
    ...sceneListArg
      .slice(1, 3)
      .map((item) => cleanSeriesText(item?.title))
      .filter((item) => item && item !== headline),
    ...clauses.slice(1),
    ...splitClauses(sentenceList[1] || "").map(cleanSeriesText),
  ].filter((item) => Array.from(item.replace(/\n+/g, "")).length >= 6 && item !== title);
  const tagline =
    fitSeriesTitle(taglineCandidates[0] || "", 24) ||
    fitSeriesTitle(sentenceList[1] || sentenceList[0] || text, 24) ||
    fitSeriesTitle(cleanSeriesText(text), 24);
  return { title, tagline };
}

const CITY_KEY = cityPhotoKey(`${raw} ${sentences.join("")}`);
const cityOverrideKeyRe = compileRegex(domainRules.cityOverrideKeyPattern);
for (let i = 0; i < scenes.length; i += 1) {
  const scene = scenes[i];
  let key = scene.photoKey || "topic";
  let query = scene.photoQuery;
  let wikiTitle = scene.wikiTitle;
  const alias = matchPhotoKeyAlias(key, domainRules);
  if (alias) {
    key = alias.key;
    query = alias.query;
    wikiTitle = alias.wikiTitle;
  }
  if (
    CITY_KEY &&
    (i === 0 || i === scenes.length - 1) &&
    cityOverrideKeyRe &&
    cityOverrideKeyRe.test(key)
  ) {
    key = CITY_KEY;
    query = cityPhotoQuery(CITY_KEY);
    wikiTitle = "";
  }
  scene.photoKey = key;
  scene.photoQuery = query;
  scene.wikiTitle = wikiTitle;
}

for (let i = 0; i < scenes.length; i += 1) {
  const scene = scenes[i];
  if (scene.photoKey && scene.photoKey !== "topic") continue;
  let donor = null;
  for (let d = 1; d < scenes.length && !donor; d += 1) {
    for (const j of [i - d, i + d]) {
      const cand = scenes[j];
      if (cand && cand.photoKey && cand.photoKey !== "topic") {
        donor = cand;
        break;
      }
    }
  }
  if (donor) {
    scene.photoKey = donor.photoKey;
    scene.photoQuery = donor.photoQuery || "";
    scene.wikiTitle = donor.wikiTitle || "";
  }
}

for (const scene of scenes) {
  scene.photoSource = "network";
  scene.networkPhotoKey = scene.photoKey || "topic";
  scene.networkPhotoQuery = scene.photoQuery || "";
  scene.networkWikiTitle = scene.wikiTitle || "";
}

let photoOverrides = {};
let overridesMaterialsHash = "";
try {
  const saved = JSON.parse(fs.readFileSync(photoOverrideFile, "utf8").replace(/^\uFEFF/, ""));
  if (saved?.scriptHash === scriptHash && saved.scenes && typeof saved.scenes === "object") {
    photoOverrides = saved.scenes;
    overridesMaterialsHash = String(saved.materialsHash || "");
  }
} catch {
  photoOverrides = {};
}

const materialManifestFile = path.join(paths.root, "assets", "materials", "manifest.json");
let materialItems = [];
let materialsHash = "";
try {
  const rawManifest = fs.readFileSync(materialManifestFile, "utf8");
  materialsHash = crypto.createHash("sha1").update(rawManifest).digest("hex").slice(0, 16);
  const parsed = JSON.parse(rawManifest.replace(/^\uFEFF/, ""));
  materialItems = Array.isArray(parsed?.items)
    ? parsed.items
        .filter((item) => item && item.key)
        .map((item) => ({
          ...item,
          id: String(item.id || item.key),
          chapter: String(item.chapter || "未分章").trim() || "未分章",
        }))
    : [];
} catch {
  materialItems = [];
}

const materialPools = new Map();
for (const item of materialItems) {
  if (!materialPools.has(item.chapter)) materialPools.set(item.chapter, []);
  materialPools.get(item.chapter).push(item);
}

const materialChapterNames = [...materialPools.keys()]
  .filter((name) => name !== "未分章")
  .sort((a, b) => b.length - a.length);

function chapterAliases(name) {
  const clean = String(name).trim();
  const base = clean.replace(/[篇章节]$/u, "");
  return [...new Set([clean, base].filter((item) => item.length >= 2))].sort((a, b) => b.length - a.length);
}

function matchMaterialChapter(scene) {
  const corpus = `${scene.barTitle || ""} ${scene.title || ""} ${scene.speech || ""}`;
  for (const chapter of materialChapterNames) {
    if (chapterAliases(chapter).some((alias) => corpus.includes(alias))) return chapter;
  }
  return "";
}

const placedMaterialIds = new Set();
function assignMaterial(scene, item) {
  scene.chapter = item.chapter;
  scene.photoKey = item.key;
  scene.photoQuery = "";
  scene.wikiTitle = "";
  scene.materialName = item.name || "";
  scene.photoSource = "material";
  placedMaterialIds.add(item.id);
}

function firstUnplacedMaterial(chapter) {
  const pool = materialPools.get(chapter);
  if (!pool?.length) return null;
  return pool.find((item) => !placedMaterialIds.has(item.id)) || null;
}

for (const scene of scenes) {
  const chapter = matchMaterialChapter(scene);
  if (!chapter) continue;
  const item = firstUnplacedMaterial(chapter);
  if (item) assignMaterial(scene, item);
}
const chapterMatchedCount = scenes.filter((scene) => scene.materialName).length;

const leftoverMaterials = materialItems.filter((item) => !placedMaterialIds.has(item.id));
const unfilledScenes = scenes.filter((scene) => !scene.materialName);
for (const scene of unfilledScenes) {
  if (!leftoverMaterials.length) break;
  assignMaterial(scene, leftoverMaterials.shift());
}

const customSceneCount = scenes.filter((scene) => scene.materialName).length;
if (materialItems.length) {
  console.log(
    `[01] 自定义素材：${materialItems.length} 张 / ${scenes.length} 幕，章节匹配 ${chapterMatchedCount} 张，顺序补充 ${customSceneCount - chapterMatchedCount} 张，共放置 ${customSceneCount} 张`,
  );
  for (const scene of scenes) {
    if (scene.materialName) console.log(`[01] ${scene.id} 使用素材「${scene.materialName}」（${scene.chapter}）`);
  }
  if (leftoverMaterials.length) {
    console.log(`[01] 还有 ${leftoverMaterials.length} 张素材没有空余的幕可放`);
  }
}

for (const scene of scenes) {
  const override = photoOverrides[scene.id];
  if (override?.source === "network") {
    if (scene.materialName && overridesMaterialsHash !== materialsHash) continue;
    const picked = override.network || {};
    scene.photoKey = picked.photoKey || scene.networkPhotoKey || "topic";
    scene.photoQuery = picked.photoQuery ?? scene.networkPhotoQuery ?? "";
    scene.wikiTitle = picked.wikiTitle ?? scene.networkWikiTitle ?? "";
    if (picked.photoKey) {
      scene.networkPhotoKey = picked.photoKey;
      scene.networkPhotoQuery = picked.photoQuery || "";
      scene.networkWikiTitle = picked.wikiTitle || "";
    }
    scene.chapter = "";
    scene.materialName = "";
    scene.photoSource = "network";
  } else if (override?.source === "material" && override.previous?.photoKey) {
    scene.photoKey = override.previous.photoKey;
    scene.photoQuery = override.previous.photoQuery || "";
    scene.wikiTitle = override.previous.wikiTitle || "";
    scene.chapter = override.previous.chapter || "";
    scene.materialName = override.previous.materialName || "";
    scene.photoSource = "material";
  }
}

const fallbackSeries = deriveSeries(raw, sentences, scenes);
const series = {
  title: plannedSeries.title || fallbackSeries.title,
  tagline: plannedSeries.tagline || fallbackSeries.tagline,
};
if (series.title && !series.title.includes("\n") && textUnits(series.title) > 10) {
  series.title = formatMultilineTitle(series.title, {
    maxLines: 2,
    preferSingleMaxUnits: 10,
    maxUnitsPerLine: 11,
  });
}
if (series.tagline && !series.tagline.includes("\n") && textUnits(series.tagline) > 15) {
  series.tagline = formatMultilineTitle(series.tagline, {
    maxLines: 2,
    preferSingleMaxUnits: 15,
    maxUnitsPerLine: 16,
  });
}
if (seriesTitleArg) {
  const manualTitle = normalizeMultilineTitle(seriesTitleArg, 40, 3);
  if (manualTitle) series.title = manualTitle;
}
if (seriesTaglineArg) {
  const manualTagline = normalizeMultilineTitle(seriesTaglineArg, 80, 3);
  if (manualTagline) series.tagline = manualTagline;
}
console.log(
  `[01] 主标：${String(series.title || "").replace(/\n+/g, " / ")}` +
    (series.tagline ? ` · 副标：${String(series.tagline).replace(/\n+/g, " / ")}` : ""),
);

if (paths.episodeDir) {
  const mediaReviewFile = path.join(paths.episodeDir, "contracts", "media.review.json");
  if (fs.existsSync(mediaReviewFile)) {
    try {
      const mr = JSON.parse(fs.readFileSync(mediaReviewFile, "utf8").replace(/^\uFEFF/, ""));
      applyMediaReviewOverrides(scenes, mr, { scriptHash });
    } catch {}
  }
}

refineScenePhotoQueries(scenes, {
  seriesTitle: series.title,
  seriesTagline: series.tagline,
  preserveExplicit: planSource === "external",
});
for (const scene of scenes) {
  delete scene._explicitPhotoQuery;
  if (scene.photoSource === "material") continue;
  const override = photoOverrides[scene.id];
  if (override?.source === "network" && override.network?.photoKey) continue;
  scene.networkPhotoKey = scene.photoKey || "topic";
  scene.networkPhotoQuery = scene.photoQuery || "";
  scene.networkWikiTitle = scene.wikiTitle || "";
}

const payload = {
  meta: {
    title: path.basename(scriptPath),
    source: path.basename(scriptPath),
    width: videoSpec.width,
    height: videoSpec.height,
    aspectRatio: videoSpec.aspectRatio,
    fps: videoSpec.fps,
    createdAt: new Date().toISOString(),
    version: 2,
    planner: planSource,
    ...(aiFallbackReason ? { aiFallbackReason } : {}),
    seriesTitle: series.title,
    seriesTagline: series.tagline,
    scriptHash,
    materialsHash,
  },
  slides,
  scenes,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");

const slideOrder = new Map(slides.map((slide, index) => [slide.id, index + 1]));
const planPayload = {
  version: PLAN_VERSION,
  seriesTitle: series.title,
  seriesTagline: series.tagline,
  meta: {
    source: planSource === "external" ? "external" : planSource.startsWith("ai") ? "ai" : "heuristic",
    model: planModel || planSource,
    scriptHash,
    seriesTitle: series.title,
    seriesTagline: series.tagline,
    createdAt: new Date().toISOString(),
  },
  scenes: scenes.map((scene) => ({
    sentences: scene.lineIds.map((id) => slideOrder.get(id)).filter(Boolean),
    role: scene.role,
    variant: scene.variant,
    title: scene.title,
    barTitle: scene.barTitle,
    bullets: scene.bullets,
    number: scene.number || "",
    unit: scene.unit || "",
    focal: scene.focal || "title",
    transition: scene.transition || "fade",
    pace: scene.pace || "steady",
    emphasis:
      Array.isArray(scene.emphasisCues) && scene.emphasisCues.length
        ? scene.emphasisCues
        : (scene.emphasis || []).map((text) => ({ text })),
    media: {
      photoKey: scene.photoKey === "topic" ? "" : scene.photoKey || "",
      photoQuery: scene.photoQuery || "",
      wikiTitle: scene.wikiTitle || "",
    },
  })),
};
fs.writeFileSync(planPath, JSON.stringify(planPayload, null, 2), "utf8");

console.log(`分镜完成：${slides.length} 句 / ${scenes.length} 幕 -> ${outPath}`);
for (const s of scenes) {
  console.log(
    `  ${s.id} [${s.role || "?"}/${s.variant || s.layout}] ${String(s.title || "").replace(/\n+/g, " / ")}` +
      (s.number ? ` | ${s.number}${s.unit}` : "") +
      ` | ${s.lineIds.length} 句` +
      (s.photoKey ? ` | 图 ${s.photoKey}` : ""),
  );
}
