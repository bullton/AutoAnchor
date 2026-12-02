import crypto from "node:crypto";

export const HAS_CJK = /[\u3400-\u9fff]/;

const FILLER_CN = new Set([
  "我们", "你们", "他们", "自己", "大家", "这个", "那个", "这些", "那些", "这样", "那样",
  "什么", "怎么", "为什么", "为何", "如何", "哪个", "哪一", "哪款", "哪一架", "一些", "一个", "一次", "一阵", "一种",
  "正在", "已经", "曾经", "现在", "目前", "如今", "未来", "今天", "明天", "昨天", "最近", "这几天", "近日",
  "这次", "本届", "本次", "终于", "简直", "非常", "真的", "特别", "尤其", "更加", "居然", "竟然", "甚至",
  "彻底", "实在", "其实", "不过", "但是", "然而", "因为", "所以", "如果", "虽然", "而且", "并且", "还是", "就是",
  "不是", "而是", "以及", "包括", "比如", "例如", "关于", "对于", "通过", "随着", "为了", "除了", "之后", "之前",
  "以后", "以前", "同时", "此外", "另外", "最后", "首先", "其次", "第一", "第二", "第三", "关键", "核心", "重点",
  "原因", "问题", "方法", "建议", "总结", "开场", "收尾", "互动", "对比", "数据", "清单", "流程", "地点", "现场",
  "焦点", "阵容", "看看", "聊聊", "想法", "时候", "事情", "东西", "地方", "方面", "情况", "状态", "过程", "结果", "距离",
  "震撼", "激动", "开启", "预热", "正式", "首次", "实现", "陆续", "依次", "同步", "集中", "共同", "一起", "令人", "已经",
  "迎来", "进入", "进行", "成为", "带来", "具有", "相关", "其中", "还有", "可能", "需要", "可以", "能够", "没有", "这里",
  "刚刚", "刚才", "上演", "经历", "一周", "本周", "上周", "下周", "去年", "今年", "明年", "此前", "目前", "仍在", "还是",
  "急着", "盲目", "乐观", "强劲", "说明", "完全", "紧接着", "两大", "考验", "觉得", "徘徊", "消退", "大举", "创下", "最大",
  "单周", "剧烈", "以来", "主要", "并不", "只是", "不仅", "到底", "其实", "真的", "这次", "那样", "这样",
]);

const AUDIENCE_CTA_CN = new Set([
  "家人", "家人们", "人们", "朋友", "朋友们", "老铁", "老铁们", "伙伴", "小伙伴们", "大家好", "你好",
  "观众", "网友", "粉丝", "用户", "读者", "听众", "看官",
  "评论", "评论区", "留言", "私信", "点赞", "关注", "订阅", "收藏", "转发", "分享", "三连",
  "告诉我", "你怎么看", "最想看", "想看", "欢迎", "记得", "点击", "下方", "讨论", "观摩",
  "手机", "屏幕", "思考", "发愁",
]);

const AUDIENCE_CTA_RE =
  /(家人们|大家好|观众|网友|粉丝|评论区|留言|点赞|关注|订阅|转发|三连|告诉我|你怎么看|最想看)/;

const AUDIENCE_EN_RE =
  /\b(audience|crowd|spectator|spectators|viewer|viewers|comment|comments|commenting|smartphone|phone|subscribe|like|likes|follow|handshake|meeting|conference|thinking|thought|question|discussion|social media)\b/i;

const MODEL_CODE_RE =
  /(?:[\u4e00-\u9fff]{1,3}[-–—]\d+[A-Za-z0-9.\-]*|[\u4e00-\u9fff]{1,2}\d+[A-Za-z][A-Za-z0-9\-]*|[\u4e00-\u9fff]{2}\d{3,4}|[A-Za-z]{1,12}[-–—]?\d+[A-Za-z0-9.\-]*|[A-Za-z]{2,12}-[A-Za-z0-9]+)/g;

const CN_MISSION_RE =
  /(?:神舟|嫦娥|天宫|天问|长征|北斗|墨子|悟空|夸父|鹊桥|玉兔|祝融|蛟龙|奋斗者|辽宁|山东|福建|雪龙|复兴|和谐)[零一二三四五六七八九十百千万两\d]{1,4}(?:号|舰|系列)?/g;

const DOMAIN_COMPOUNDS_RE =
  /(?:美股|港股|A股|道指|纳指|非农|降息|加息|芯片股|科技股|半导体|人工智能|新能源|算力|国债|原油|黄金|汇率|关税|战机|航展|航母|火箭|高铁|无人机|电动车|神舟飞船|返回舱|空间站|着陆场|航天员|欢迎仪式|运载火箭|航天器|发射场)/g;

const CN_NUMERAL_ONLY_RE =
  /^[零一二三四五六七八九十百千万亿两]+(?:号|年|月|日|天|次|个|名|人|位|项|条|步|级|代|批|组|架|艘|枚)?$/;

const CN_NUMERAL_BARE_RE = /^[零一二三四五六七八九十百千万亿两]+(?:号|个|条|项)?$/;

function cleanText(text) {
  return String(text || "")
    .replace(/\\r\\n|\\n/g, " ")
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isGoodKeyword(word, extraSet = new Set()) {
  const clean = String(word || "").trim();
  if (!clean || clean.length < 2) return false;
  if (FILLER_CN.has(clean) || AUDIENCE_CTA_CN.has(clean) || extraSet.has(clean)) return false;
  if (CN_NUMERAL_ONLY_RE.test(clean)) return false;
  if (/^[第]?\d+[届次轮场个条项]$/.test(clean) || /^第[一二三四五六七八九十百]+[届次轮场个条项]?$/.test(clean)) return false;
  return true;
}

function pushUnique(out, token) {
  const clean = String(token || "").trim();
  if (!clean) return;
  const lower = clean.toLowerCase();
  if (out.some((item) => item.toLowerCase() === lower || item.includes(clean) && clean.length <= 2)) return;
  out.push(clean);
}

function segmentText(text) {
  const str = String(text || "").trim();
  if (!str) return [];
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    try {
      const seg = new Intl.Segmenter("zh-CN", { granularity: "word" });
      return [...seg.segment(str)].filter((p) => p.isWordLike).map((p) => p.segment);
    } catch {}
  }
  return str.match(/[\u3400-\u9fff]{2,6}|[A-Za-z0-9.\-]+/g) || [];
}

/**
 * 从中文文本提取适合搜图的具象关键词（保留型号代号与航天/工程任务名，剔除口水词与纯数字序词）。
 */
export function extractChineseKeywords(text, { max = 3, extraStop = [] } = {}) {
  const source = cleanText(text);
  if (!source) return [];
  const extraSet = new Set(extraStop.map((item) => String(item || "").trim()).filter(Boolean));

  const missionMatches = [];
  let stripped = source.replace(CN_MISSION_RE, (hit) => {
    missionMatches.push(hit);
    return " ";
  });

  const compoundMatches = [];
  stripped = stripped.replace(DOMAIN_COMPOUNDS_RE, (hit) => {
    compoundMatches.push(hit);
    return " ";
  });

  const codeMatches = [];
  stripped = stripped.replace(MODEL_CODE_RE, (hit) => {
    const cleanCode = hit.replace(/[–—]/g, "-").trim();
    if (cleanCode && !/^\d+$/.test(cleanCode) && cleanCode.length <= 24) {
      codeMatches.push(cleanCode);
    }
    return " ";
  });

  const cjkTokens = [];
  for (const part of segmentText(stripped)) {
    const clean = part.replace(/[^\u3400-\u9fff]/g, "");
    if (!isGoodKeyword(clean, extraSet)) continue;
    cjkTokens.push(clean);
  }

  // 兼具任务专名、领域复合词、中文主题词与型号代号（预留配额给型号代号与复合实体，避免被口水词挤出）
  const limit = Math.max(1, max);
  const priorityEntities = [...missionMatches, ...compoundMatches];
  const codeQuota = codeMatches.length ? Math.min(codeMatches.length, Math.max(1, Math.floor(limit / 2))) : 0;
  const cjkQuota = Math.max(1, limit - codeQuota);
  const merged = [];
  const seen = new Set();
  const ordered = [
    ...priorityEntities.slice(0, limit),
    ...codeMatches.slice(0, codeQuota),
    ...cjkTokens.slice(0, cjkQuota),
    ...priorityEntities.slice(limit),
    ...codeMatches.slice(codeQuota),
    ...cjkTokens.slice(cjkQuota),
  ];
  for (const token of ordered) {
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    pushUnique(merged, token);
    if (merged.length >= limit) break;
  }
  return merged.slice(0, limit);
}

export function extractThemeKeywords({ seriesTitle = "", seriesTagline = "", scenes = [] } = {}) {
  const titleKw = extractChineseKeywords(seriesTitle, { max: 3 });
  if (titleKw.length >= 2) return titleKw;
  const tagKw = extractChineseKeywords(seriesTagline, { max: 3 });
  const combined = [...titleKw];
  for (const kw of tagKw) {
    if (!combined.includes(kw)) combined.push(kw);
    if (combined.length >= 3) break;
  }
  if (combined.length >= 2) return combined;
  const fallbackCorpus = (Array.isArray(scenes) ? scenes : [])
    .slice(0, 3)
    .map((s) => `${s?.title || ""} ${(s?.lines || []).join(" ")}`)
    .join(" ");
  for (const kw of extractChineseKeywords(fallbackCorpus, { max: 3 })) {
    if (!combined.includes(kw)) combined.push(kw);
    if (combined.length >= 3) break;
  }
  return combined;
}

export function isOffTopicAudienceQuery(query, themeTerms = []) {
  const q = cleanText(query);
  if (!q) return true;
  const lower = q.toLowerCase();
  const hasThemeHit = themeTerms.some((term) => term && lower.includes(String(term).toLowerCase()));
  if (AUDIENCE_CTA_RE.test(q) && !hasThemeHit) return true;
  if (AUDIENCE_EN_RE.test(q)) return true;
  // 中文分词全部落在观众/引导词里也判定为跑偏
  const tokens = segmentText(q).map((s) => s.trim()).filter((s) => s.length >= 2);
  if (tokens.length && tokens.every((tok) => AUDIENCE_CTA_CN.has(tok) || FILLER_CN.has(tok))) return true;
  return false;
}

export function isSuspiciousPhotoQuery(query, themeTerms = []) {
  const clean = cleanText(query);
  if (!clean) return true;
  if (isOffTopicAudienceQuery(clean, themeTerms)) return true;
  const parts = clean.split(/\s+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return true;
  if (parts.every((p) => /^\d+$/.test(p) || CN_NUMERAL_ONLY_RE.test(p) || FILLER_CN.has(p) || AUDIENCE_CTA_CN.has(p))) {
    return true;
  }
  if (parts.some((p) => CN_NUMERAL_BARE_RE.test(p)) && !CN_MISSION_RE.test(clean)) {
    return true;
  }
  return false;
}

export function buildSceneChineseQuery(
  scene,
  { seriesTitle = "", seriesTagline = "", index = 0, total = 1, themeTerms = null } = {},
) {
  const resolvedTheme = Array.isArray(themeTerms) && themeTerms.length
    ? themeTerms
    : extractThemeKeywords({ seriesTitle, seriesTagline, scenes: [scene] });
  const isFirst = index === 0 || scene?.role === "hook";
  const isLast = (total > 1 && index === total - 1) || scene?.role === "closing";

  if (isFirst) {
    const firstSpecific = extractChineseKeywords(
      `${scene?.title || ""} ${(scene?.bullets || []).join(" ")}`,
      { max: 2 },
    );
    const out = [...resolvedTheme];
    for (const kw of firstSpecific) {
      if (out.length >= 3) break;
      if (!out.some((item) => item.includes(kw) || kw.includes(item))) out.push(kw);
    }
    return out.slice(0, 3).join(" ");
  }

  if (isLast) {
    if (resolvedTheme.length) return resolvedTheme.slice(0, 3).join(" ");
  }

  // 中间幕：优先提取正文（lines + bullets）与幕标题的具象实体词，并用主题首词消歧
  const bodySource = [
    ...(Array.isArray(scene?.lines) ? scene.lines : []),
    scene?.speech || "",
    ...(Array.isArray(scene?.bullets) ? scene.bullets : []),
    scene?.title || "",
  ]
    .filter(Boolean)
    .join(" ");
  const bodyKw = extractChineseKeywords(bodySource, { max: 3 });
  const out = [...bodyKw];
  const anchor = resolvedTheme[0] || "";
  if (anchor && !out.some((item) => item.includes(anchor) || anchor.includes(item))) {
    if (out.length < 3) out.push(anchor);
    else out[out.length - 1] = anchor;
  }
  if (!out.length) return resolvedTheme.slice(0, 3).join(" ");
  return out.slice(0, 3).join(" ");
}

function makeSlugPhotoKey(query, fallbackIdx = 0) {
  const ascii = String(query || "")
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.slice(0, 3)
    .join("-");
  const digest = crypto.createHash("sha1").update(String(query || fallbackIdx)).digest("hex").slice(0, 6);
  return ascii && ascii.length >= 3 ? `topic-${ascii}-${digest}` : `scene-${String(fallbackIdx + 1).padStart(2, "0")}-${digest}`;
}

/**
 * 校验并修正各幕配图检索词：
 * - 优先使用中文；
 * - 首幕贴紧大标题；
 * - 中间幕以正文关键字为主并消除观众/互动跑偏；
 * - 末幕必须回扣主题；
 * - 跳过已绑定自定义素材的幕。
 */
export function refineScenePhotoQueries(
  scenes,
  { seriesTitle = "", seriesTagline = "", preserveExplicit = false } = {},
) {
  if (!Array.isArray(scenes) || !scenes.length) return scenes;
  const themeTerms = extractThemeKeywords({ seriesTitle, seriesTagline, scenes });
  const validThemeTerms = themeTerms.filter((term) => term && !CN_NUMERAL_ONLY_RE.test(term));
  const total = scenes.length;

  for (let i = 0; i < total; i += 1) {
    const scene = scenes[i];
    if (!scene || scene.photoSource === "material") continue;

    const currentQuery = cleanText(scene.photoQuery || "");
    if (currentQuery !== scene.photoQuery && currentQuery) {
      scene.photoQuery = currentQuery;
    }
    const isExplicit = Boolean(preserveExplicit || scene._explicitPhotoQuery);
    const hasChinese = HAS_CJK.test(currentQuery);
    const suspicious = isSuspiciousPhotoQuery(currentQuery, validThemeTerms);
    if (isExplicit && hasChinese && !suspicious) {
      if (!scene.photoKey || scene.photoKey === "topic") {
        scene.photoKey = makeSlugPhotoKey(currentQuery || scene.title, i);
      }
      if (scene.wikiTitle && AUDIENCE_EN_RE.test(scene.wikiTitle)) {
        scene.wikiTitle = "";
      }
      continue;
    }

    const isFirst = i === 0 || scene.role === "hook";
    const isLast = (total > 1 && i === total - 1) || scene.role === "closing";
    const needsChinese = !currentQuery || !hasChinese;
    const offTopic = suspicious;
    const firstMissingTheme =
      !isExplicit &&
      isFirst &&
      validThemeTerms.length > 0 &&
      !validThemeTerms.some((term) => currentQuery.toLowerCase().includes(term.toLowerCase()));
    const lastMissingTheme =
      !isExplicit &&
      isLast &&
      validThemeTerms.length > 0 &&
      !validThemeTerms.some((term) => currentQuery.toLowerCase().includes(term.toLowerCase()));

    if (needsChinese || offTopic || firstMissingTheme || lastMissingTheme || !scene.photoKey || scene.photoKey === "topic") {
      const nextQuery = buildSceneChineseQuery(scene, {
        seriesTitle,
        seriesTagline,
        index: i,
        total,
        themeTerms: validThemeTerms.length ? validThemeTerms : themeTerms,
      });
      if (nextQuery && (needsChinese || offTopic || firstMissingTheme || lastMissingTheme)) {
        scene.photoQuery = nextQuery;
      }
      if (!scene.photoKey || scene.photoKey === "topic") {
        scene.photoKey = makeSlugPhotoKey(scene.photoQuery || scene.title, i);
      }
      if (scene.wikiTitle && AUDIENCE_EN_RE.test(scene.wikiTitle)) {
        scene.wikiTitle = "";
      }
    }
  }
  return scenes;
}

function bustPhotoKey(prevKey, queryOrSeed, tag = "r") {
  const raw = String(prevKey || "scene").trim();
  const base = raw && raw !== "topic"
    ? raw.replace(/-[rx][a-f0-9]{6}$/, "").replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 32) || "scene"
    : "scene";
  const digest = crypto.createHash("sha1").update(String(queryOrSeed || prevKey || Date.now())).digest("hex").slice(0, 6);
  return `${base}-${tag}${digest}`;
}

/**
 * 将 `media.review.json` 中的 `replace` / `reject` 复核指令应用到分镜列表：
 * - 支持 `replace`（更换 `newQuery`、`photoKey` 或指定本地图 `localPath`）与 `reject`（废除旧图并重派生检索 Key）；
 * - 当更换了 `newQuery` 但未显式提供新 `photoKey` 时，自动生成带指纹后缀的 `photoKey` 以穿透旧图磁盘缓存。
 */
export function applyMediaReviewOverrides(scenes, mediaReview, { scriptHash = "" } = {}) {
  if (!Array.isArray(scenes) || !mediaReview || typeof mediaReview !== "object") return scenes;
  if (scriptHash && mediaReview.scriptHash && mediaReview.scriptHash !== scriptHash) return scenes;
  const list = Array.isArray(mediaReview.overrides) ? mediaReview.overrides : [];
  for (const ov of list) {
    if (!ov || typeof ov !== "object") continue;
    const action = String(ov.action || "");
    if (action !== "replace" && action !== "reject") continue;
    const scene = scenes.find((s) => s.id === ov.sceneId);
    if (!scene) continue;
    const oldKey = String(scene.photoKey || "").trim();

    if (action === "replace") {
      if (ov.localPath) {
        scene.localPhotoPath = ov.localPath;
        scene.photoSource = "material";
        continue;
      }
      if (ov.newQuery) {
        scene.photoQuery = ov.newQuery;
        scene._explicitPhotoQuery = true;
        scene.wikiTitle = "";
      }
      if (ov.photoKey && ov.photoKey !== oldKey) {
        scene.photoKey = ov.photoKey;
      } else if (ov.newQuery) {
        scene.photoKey = bustPhotoKey(oldKey, ov.newQuery, "r");
      }
      scene.photoSource = "network";
      delete scene.localPhotoPath;
    } else if (action === "reject") {
      scene.photoSource = "network";
      delete scene.localPhotoPath;
      scene.wikiTitle = "";
      if (ov.newQuery) {
        scene.photoQuery = ov.newQuery;
        scene._explicitPhotoQuery = true;
      }
      scene.photoKey =
        ov.photoKey && ov.photoKey !== oldKey
          ? ov.photoKey
          : bustPhotoKey(oldKey, `${ov.newQuery || scene.photoQuery || scene.title || scene.id}|reject`, "x");
    }
  }
  return scenes;
}
