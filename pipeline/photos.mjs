import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { paths } from "./config.mjs";
import { loadCuratedPeople, resolveCuratedPeopleTitles, resolveCuratedQueryExpansions } from "./curated.mjs";
import { filterBlacklistedCandidates, isCandidateBlacklisted, readPhotoBlacklist } from "./photo-blacklist.mjs";

const API = "https://commons.wikimedia.org/w/api.php";
const WIKI = "https://en.wikipedia.org/w/api.php";
const OPENVERSE = "https://api.openverse.org/v1/images/";
const BAIDU = "https://image.baidu.com/search/acjson";
const UA = "OralVideoPipeline/1.0 (local project)";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const LICENSE_OK = ["cc0", "public domain", "cc by", "cc-by"];
const OPENVERSE_LICENSE_OK = new Set(["cc0", "pdm", "by", "by-sa"]);
const STOP = new Set([
  "the","a","an","of","in","on","at","and","or","for","with","from","to","city","view","day","night",
  "building","buildings","people","person","photo","image","stock","modern","skyline",
]);

/** 出现这些词时，画面里大概率有人物，优先选中国人/华人素材 */
const PEOPLE = /\b(people|person|persons|man|men|woman|women|boy|boys|girl|girls|child|children|kid|kids|player|players|coach|coaches|team|teams|student|students|teacher|teachers|worker|workers|farmer|farmers|fisherman|fishermen|chef|chefs|cook|cooks|crowd|crowds|fan|fans|athlete|athletes|footballer|footballers|resident|residents|passenger|passengers|customer|customers|family|families|dancer|dancers|soldier|soldiers|officer|officers|doctor|doctors|nurse|nurses|businessman|businessmen|businesswoman|businesswomen|volunteer|volunteers|reporter|reporters|anchor|anchors|crew|journalist|journalists|presenter|presenters|host|hosts|guest|guests|speaker|speakers|official|officials|minister|ministers|president|ceo|founder|investor|investors|tourist|tourists|traveler|travelers|commuter|commuters|shopper|shoppers|vendor|vendors|seller|sellers|buyer|buyers|patient|patients|conference|interview|meeting|handshake|ceremony|audience|speech)\b/i;

const CHINA_LATIN = /\b(china|chinese|prc|beijing|shanghai|shenzhen|guangzhou|hangzhou|chengdu|wuhan|chongqing|nanjing|tianjin|suzhou|xiamen|qingdao|kunming|harbin|urumqi|lhasa|xi'?an|hong ?kong|macau|macao|taiwan|taipei|asian|asia)\b/i;
const CHINA_CJK = /(中国|中华|北京|上海|广州|深圳|杭州|成都|武汉|重庆|南京|天津|苏州|厦门|青岛|昆明|哈尔滨|乌鲁木齐|拉萨|香港|澳门|台湾|台北)/;

// 维基条目描述里出现这些词，说明是"人物条目"，应优先使用其本人照片
const PERSON_DESC = /\b(born|businessman|businesswoman|business magnate|entrepreneur|executive|chief executive|ceo|founder|co-founder|engineer|scientist|physicist|chemist|economist|politician|statesman|diplomat|actor|actress|singer|musician|rapper|athlete|footballer|soccer player|basketball player|tennis player|baseball player|player|coach|manager|journalist|reporter|news anchor|anchor|presenter|writer|author|novelist|poet|artist|painter|sculptor|director|filmmaker|producer|investor|philanthropist|royal|president|prime minister|minister|governor|mayor|general|admiral|lawyer|attorney|judge|professor|scholar|model|designer|architect|chef|monk|priest|emperor|king|queen|prince|princess|duke|activist)\b/i;

const ACTION = new Set(["playing", "play", "instructing", "instruction", "training", "train", "small", "sided", "game", "games"]);
const TEXT_HEAVY_META_RE =
  /(海报|PPT|模板|截图|长图|流程图|思维导图|思维图|报价单|排行榜|公告|图解|一图看懂|一文看懂|文字记录|图文|长文|全览|解析|解读|速览|一览表|明细表|对照表|课件|大字报|数据表|目录页|宣传单|infographic|poster|slide|slides|ppt|screenshot|flowchart|mindmap|diagram|brochure|flyer|banner|thumbnail|cover\s*template)/i;

export function textMetaPenalty(candidate) {
  if (!candidate || typeof candidate !== "object") return 0;
  const hay = `${candidate.title || ""} ${candidate.fileTitle || ""} ${candidate.source || ""}`;
  return TEXT_HEAVY_META_RE.test(hay) ? 2 : 0;
}
const PEOPLE_CJK = /(小学|中学|大学|学生|孩子|儿童|少年|青年|球员|队员|教练|老师|市民|人群|家庭|游客|顾客|工人|农民|医生|护士|记者|主持|观众|足球员|运动员)/;
const SCENE = /(训练|比赛|联赛|赛场|球场|踢球|运动|冠军|合影|学生|队员|球队|school|training|match|league|game|playing|team|players)/i;
const PROMO_TITLE = /(冠军赛|荣获冠军|总冠军|奖杯|发布会|启动仪式|开幕式|闭幕式|合影|trophy|champion|ceremony|award|press)/i;
const SUBJECT_CN = {
  football: ["足球"],
  soccer: ["足球"],
  basketball: ["篮球"],
  tennis: ["网球"],
  volleyball: ["排球"],
  swimming: ["游泳"],
  running: ["跑步", "马拉松"],
  training: ["训练", "集训", "练习"],
  coach: ["教练", "主帅", "指导"],
  instructing: ["指导", "教练"],
  youth: ["青训", "青少年", "少年", "青年"],
  children: ["孩子", "儿童", "小学", "小学生"],
  kids: ["孩子", "儿童", "小学", "小学生"],
  grass: ["草皮", "草地", "草坪"],
  field: ["球场", "场地"],
  playing: ["踢球", "比赛"],
  match: ["比赛", "联赛", "赛场"],
  food: ["美食", "菜"],
  dish: ["菜"],
  restaurant: ["餐厅", "餐馆"],
  city: ["城市"],
  building: ["建筑"],
  school: ["学校"],
  hospital: ["医院"],
  street: ["街道", "街"],
  park: ["公园"],
  mountain: ["山"],
  beach: ["海滩", "沙滩"],
  train: ["火车"],
  bus: ["公交"],
  car: ["汽车"],
  computer: ["电脑"],
  phone: ["手机"],
  money: ["钱", "货币"],
  bank: ["银行"],
  house: ["房子", "住宅"],
  snow: ["雪"],
  rain: ["雨"],
  pitch: ["球场"],
  stadium: ["体育场", "球场"],
};

const mentionsPeople = (text) => PEOPLE.test(String(text || "")) || PEOPLE_CJK.test(String(text || ""));
const chinaRelated = (text) => {
  const value = String(text || "")
    .replace(/china lake/gi, " ")
    .replace(/chinese six/gi, " ");
  return CHINA_LATIN.test(value) || CHINA_CJK.test(value);
};
/** 取图时的强证据：描述里的中国地名常是无关提及，只认标题与中文内容 */
const chinaStrong = (title, description = "") =>
  CHINA_CJK.test(`${title} ${description}`) || CHINA_LATIN.test(String(title || ""));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const openverseCache = new Map();

async function fetchJson(url, attempt = 0) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (res.status === 429) {
    if (attempt >= 3) throw new Error("HTTP 429（限流）");
    await sleep(8000 + attempt * 7000);
    return fetchJson(url, attempt + 1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function encode(params) {
  return new URLSearchParams(params).toString();
}

async function search(query) {
  const url = `${API}?${encode({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: "10",
    prop: "imageinfo",
    iiprop: "url|extmetadata|size",
    iiurlwidth: "1600",
  })}`;
  const data = await fetchJson(url);
  return Object.values(data?.query?.pages || {});
}

/** 只接受照片类位图，SVG/GIF/图标一类直接排除 */
function photoLike(title) {
  return !/\.(svg|gif|tif|tiff|webp)$/i.test(String(title || ""));
}

const stripHtml = (value) =>
  String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function tokens(text) {
  return String(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

const HAS_CJK = /[\u3400-\u9fff]/;

/** 中文按词组/二元组切分，用于判断返回图是否真的和关键词有关 */
function cjkTerms(text) {
  const runs = String(text || "").match(/[\u3400-\u9fff]+/g) || [];
  const terms = new Set();
  for (const run of runs) {
    terms.add(run);
    if (run.length > 2) {
      for (let i = 0; i < run.length - 1; i += 1) terms.add(run.slice(i, i + 2));
    }
  }
  return [...terms];
}

function cjkRelevant(query, text) {
  if (!HAS_CJK.test(query)) return true;
  const terms = cjkTerms(query);
  if (!terms.length) return true;
  const hay = String(text || "");
  return terms.some((term) => hay.includes(term));
}

/** 关键词重合度：标题/描述至少有 1 个非通用词命中，避免抓回完全无关的图 */
function relevant(query, title, description) {
  if (HAS_CJK.test(query)) return cjkRelevant(query, `${title} ${description}`);
  const want = tokens(query);
  if (!want.length) return true;
  const hay = new Set([...tokens(title), ...tokens(description)]);
  return want.some((t) => hay.has(t));
}

export function classifyOrientation(width, height) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w <= 0 || h <= 0) return "";
  if (h > w * 1.05) return "portrait";
  if (w > h * 1.05) return "landscape";
  return "square";
}

export function orientationScore(width, height, desired = "any") {
  if (!desired || desired === "any") return 0;
  const actual = classifyOrientation(width, height);
  if (!actual) return 0;
  if (actual === desired) return 2;
  if (actual === "square") return 0;
  return -2;
}

function normalizeOrientationOpt(value) {
  return value === "portrait" || value === "landscape" || value === "any" ? value : "any";
}

function pick(pages, query, { chinese = false, strict = false, exclude = new Set(), orientation = "any", blacklist = null } = {}) {
  const desired = normalizeOrientationOpt(orientation);
  const pool = [];
  for (const page of pages) {
    const info = page?.imageinfo?.[0];
    if (!info?.thumburl) continue;
    if (!photoLike(page.title)) continue;
    const meta = info.extmetadata || {};
    const license = String(meta.LicenseShortName?.value || "");
    if (license && !LICENSE_OK.some((k) => license.toLowerCase().includes(k))) continue;
    const width = Number(info.width) || 0;
    const height = Number(info.height) || 0;
    if (Math.max(width, height) < 1000 || Math.min(width, height) < 550) continue;
    const description = stripHtml(meta.ImageDescription?.value || "");
    const searchable = `${page.title || ""} ${description} ${info.descriptionurl || ""}`;
    const hasCjk = /[\u4e00-\u9fff]/.test(searchable);
    if (!(chinese && hasCjk) && !relevant(query, page.title || "", description)) continue;
    const hayTokens = new Set(tokens(`${page.title || ""} ${description}`));
    const subject = tokens(query).filter((word) => !PEOPLE.test(word) && !CHINA_LATIN.test(word));
    const hits = subject.filter((word) =>
      hasCjk ? (SUBJECT_CN[word] || []).some((cn) => searchable.includes(cn)) : hayTokens.has(word),
    );
    if (chinese && subject.length && !hits.length) continue;
    pool.push({
      url: info.thumburl,
      title: page.title || "",
      width,
      height,
      orientation: classifyOrientation(width, height),
      orientScore: orientationScore(width, height, desired),
      license,
      author: stripHtml(meta.Artist?.value || "").slice(0, 80),
      source: info.descriptionurl || "",
      china: chinaStrong(page.title || "", description),
      people: mentionsPeople(searchable),
      scene: SCENE.test(searchable),
      promo: PROMO_TITLE.test(page.title || ""),
      metaPenalty: textMetaPenalty({ title: page.title || "", source: info.descriptionurl || "" }),
      score: hits.length,
    });
  }
  const cleanPool = blacklist?.entries?.length ? filterBlacklistedCandidates(pool, blacklist) : pool;
  const available = cleanPool.filter((item) => !exclude.has(item.title));
  const base = available.length ? available : cleanPool;
  if (!chinese) {
    return (
      [...base].sort(
        (a, b) =>
          (desired === "any" ? 0 : b.orientScore - a.orientScore) ||
          (a.metaPenalty || 0) - (b.metaPenalty || 0),
      )[0] || null
    );
  }
  const chinesePool = base.filter((item) => item.china);
  const ordered = [...chinesePool].sort(
    (a, b) =>
      b.orientScore - a.orientScore ||
      (a.metaPenalty || 0) - (b.metaPenalty || 0) ||
      b.score - a.score ||
      Number(a.promo) - Number(b.promo) ||
      Number(b.people && b.scene) - Number(a.people && a.scene) ||
      Number(b.people) - Number(a.people) ||
      Number(b.scene) - Number(a.scene),
  );
  if (strict && !ordered.length) return null;
  if (ordered[0]) return ordered[0];
  return (
    [...base].sort(
      (a, b) =>
        (desired === "any" ? 0 : b.orientScore - a.orientScore) ||
        (a.metaPenalty || 0) - (b.metaPenalty || 0),
    )[0] || null
  );
}

/** 用维基百科条目首图（支持中/英文条目），通常比全文检索更贴合主题、画质也更好 */
async function pageImage(title) {
  if (!title) return null;
  const origins = HAS_CJK.test(title) ? ["https://zh.wikipedia.org/w/api.php", WIKI] : [WIKI];
  for (const endpoint of origins) {
    const url = `${endpoint}?${encode({
      action: "query",
      format: "json",
      titles: title,
      prop: "pageimages|description",
      piprop: "name|thumbnail",
      pithumbsize: "1600",
      redirects: "1",
    })}`;
    let data;
    try {
      data = await fetchJson(url);
    } catch {
      continue;
    }
    const page = Object.values(data?.query?.pages || {})[0];
    if (!page?.pageimage || !photoLike(page.pageimage)) continue;
    const hit = await fileInfo(`File:${page.pageimage}`);
    if (hit) {
      const description = String(page.description || "");
      hit.china = chinaStrong(hit.title);
      hit.description = description;
      hit.person = PERSON_DESC.test(description);
      return hit;
    }
  }
  return null;
}

async function fileInfo(fileTitle) {
  const url = `${API}?${encode({
    action: "query",
    format: "json",
    titles: fileTitle,
    prop: "imageinfo",
    iiprop: "url|extmetadata|size",
    iiurlwidth: "1600",
  })}`;
  let data;
  try {
    data = await fetchJson(url);
  } catch {
    return null;
  }
  const page = Object.values(data?.query?.pages || {})[0];
  const info = page?.imageinfo?.[0];
  if (!info?.thumburl) return null;
  if (!photoLike(fileTitle)) return null;
  const meta = info.extmetadata || {};
  const license = String(meta.LicenseShortName?.value || "");
  if (license && !LICENSE_OK.some((k) => license.toLowerCase().includes(k))) return null;
  const width = Number(info.width) || 0;
  const height = Number(info.height) || 0;
  if (Math.max(width, height) < 1000 || (width > 0 && height > 0 && Math.min(width, height) < 550)) return null;
  return {
    url: info.thumburl,
    title: page.title || fileTitle,
    license,
    author: stripHtml(meta.Artist?.value || "").slice(0, 80),
    source: info.descriptionurl || "",
    width,
    height,
  };
}

/** 统一走 Special:FilePath 取缩略图，避免直连原图被 upload.wikimedia.org 限流 */
function thumbUrl(fileTitle, width = 1200) {
  const name = String(fileTitle || "").replace(/^File:/, "");
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}?width=${width}`;
}

async function download(url, attempt = 0) {
  const headers = { "User-Agent": BROWSER_UA, Accept: "image/*" };
  if (/baidu\.com|bdimg\.com|bcebos\.com/i.test(String(url))) headers.Referer = "https://image.baidu.com/";
  const res = await fetch(url, { headers });
  if (res.status === 429 || res.status === 503) {
    if (attempt >= 3) throw new Error(`HTTP ${res.status}（图片下载限流）`);
    const wait = Number(res.headers.get("retry-after")) * 1000 || 6000 + attempt * 9000;
    await sleep(Math.min(wait, 45000));
    return download(url, attempt + 1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = String(res.headers.get("content-type") || "");
  if (type && !/^image\//i.test(type)) throw new Error(`非图片内容：${type}`);
  return Buffer.from(await res.arrayBuffer());
}

async function downloadThumbQuick(url, timeoutMs = 6000) {
  const cleanUrl = String(url || "").trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return null;
  const maxBytes = 3000000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { "User-Agent": BROWSER_UA, Accept: "image/*" };
    if (/baidu\.com|bdimg\.com|bcebos\.com/i.test(cleanUrl)) headers.Referer = "https://image.baidu.com/";
    const res = await fetch(cleanUrl, { headers, signal: controller.signal });
    if (!res.ok) return null;
    const type = String(res.headers.get("content-type") || "");
    if (type && !/^image\//i.test(type)) return null;
    const len = Number(res.headers.get("content-length") || 0);
    if (len > maxBytes) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 512 || buf.length > maxBytes) return null;
    return buf;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function scoreCandidateBuffers(entries) {
  const valid = (Array.isArray(entries) ? entries : []).filter((e) => e && Buffer.isBuffer(e.buffer) && e.buffer.length > 0);
  if (!valid.length) return { engine: "none", map: new Map() };
  const scriptPath = path.join(paths.root, "pipeline", "photo_text_score.py");
  if (!fs.existsSync(scriptPath)) return { engine: "none", map: new Map() };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-pts-"));
  try {
    const items = [];
    for (let i = 0; i < valid.length; i += 1) {
      const id = String(valid[i].id ?? i);
      const filePath = path.join(tmpDir, `${i}.img`);
      fs.writeFileSync(filePath, valid[i].buffer);
      items.push({ id, path: filePath });
    }
    const pyBin = paths.python && fs.existsSync(paths.python) ? paths.python : "python";
    const res = spawnSync(pyBin, [scriptPath], {
      cwd: paths.root,
      input: JSON.stringify({ items }),
      encoding: "utf8",
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      timeout: 25000,
      windowsHide: true,
    });
    if (res.status !== 0 || !res.stdout) return { engine: "none", map: new Map() };
    const parsed = JSON.parse(String(res.stdout).trim());
    const map = new Map();
    for (const row of parsed?.results || []) {
      if (row && row.ok) map.set(String(row.id), row);
    }
    return { engine: String(parsed?.engine || "heuristic"), map };
  } catch {
    return { engine: "none", map: new Map() };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function applyTextScore(cand, score) {
  if (!cand || !score) return cand;
  cand.textAreaRatio = Number(score.textAreaRatio) || 0;
  cand.centerTextRatio = Number(score.centerTextRatio) || 0;
  cand.textBoxCount = Number(score.textBoxCount) || 0;
  cand.textPenalty = Number(score.textPenalty) || 0;
  cand.isTextHeavy = Boolean(score.isTextHeavy);
  return cand;
}

export function rankCandidatesWithTextScores(
  candidates,
  scoreMap,
  { desiredOrientation = "any", avoidText = true, wantsPeople = false } = {},
) {
  const list = (Array.isArray(candidates) ? candidates : []).map((item, idx) => {
    const score = scoreMap instanceof Map ? scoreMap.get(String(idx)) : null;
    if (!score) return { ...item };
    return applyTextScore({ ...item }, score);
  });
  const resScore = (item) =>
    Math.max(item.width || 0, item.height || 0) >= 800 && Math.min(item.width || 0, item.height || 0) >= 450 ? 1 : 0;
  const textTier = (item) => {
    if (item.isTextHeavy === false) return 3;
    if (item.isTextHeavy === true) return -2;
    return textMetaPenalty(item) > 0 ? 0 : 1;
  };

  return list.sort((a, b) => {
    if (avoidText) {
      const tDiff = textTier(b) - textTier(a);
      if (tDiff !== 0) return tDiff;
    }
    const oDiff =
      orientationScore(b.width, b.height, desiredOrientation) -
      orientationScore(a.width, a.height, desiredOrientation);
    if (oDiff !== 0) return oDiff;
    if (avoidText) {
      const pA = typeof a.textPenalty === "number" ? a.textPenalty : 0.08 + textMetaPenalty(a) * 0.08;
      const pB = typeof b.textPenalty === "number" ? b.textPenalty : 0.08 + textMetaPenalty(b) * 0.08;
      if (Math.abs(pA - pB) >= 0.015) return pA - pB;
    }
    if (wantsPeople) {
      const cA = chinaRelated(`${a.title} ${a.author} ${a.source}`) ? 1 : 0;
      const cB = chinaRelated(`${b.title} ${b.author} ${b.source}`) ? 1 : 0;
      if (cB !== cA) return cB - cA;
    }
    return resScore(b) - resScore(a);
  });
}

async function scoreTopCandidates(candidates, limit = 12) {
  const subset = (Array.isArray(candidates) ? candidates : []).slice(0, limit);
  if (!subset.length) return { engine: "none", map: new Map() };
  const buffers = await Promise.all(
    subset.map(async (cand, idx) => {
      const primaryUrl = cand.remoteThumb || cand.thumb || cand.downloadUrl;
      let buf = await downloadThumbQuick(primaryUrl);
      if (!buf && cand.downloadUrl && cand.downloadUrl !== primaryUrl && /^https?:\/\//i.test(cand.downloadUrl)) {
        buf = await downloadThumbQuick(cand.downloadUrl);
      }
      return buf ? { id: String(idx), buffer: buf } : null;
    }),
  );
  return scoreCandidateBuffers(buffers.filter(Boolean));
}

/**
 * 为缺失的 photoKey 抓图。优先中文检索词走百度图片，指名人物或无果再回退维基百科 / Wikimedia / Openverse。
 * 返回 { fetched:[], failed:[] }
 */
export async function fetchMissingPhotos(root, requests, log = console.log, options = {}) {
  const desiredOrientation = normalizeOrientationOpt(options?.orientation);
  const avoidText = options?.avoidText !== false;
  const blacklist = options?.blacklist && Array.isArray(options.blacklist.entries)
    ? options.blacklist
    : readPhotoBlacklist(options?.blacklistFile || "");
  const photoDir = path.join(root, "assets", "photos");
  const manifestFile = path.join(photoDir, "manifest.json");
  let manifest = {};
  try {
    manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    manifest = {};
  }

  const exts = [".jpg", ".jpeg", ".png", ".webp"];
  const has = (key) => exts.some((ext) => fs.existsSync(path.join(photoDir, `${key}${ext}`)));

  const fetched = [];
  const failed = [];
  const usedTitles = new Set();
  const usedUrls = new Set();
  fs.mkdirSync(photoDir, { recursive: true });

  for (const { key, query, wikiTitle } of requests) {
    if (!key || has(key)) continue;
    const q = String(query || key.replace(/-/g, " ")).trim();
    const chineseQuery = HAS_CJK.test(q);
    const wantsPeople = mentionsPeople(q) || mentionsPeople(wikiTitle || "");
    const wikiHit = wikiTitle ? await pageImage(wikiTitle) : null;
    const usableWikiHit = wikiHit && !isCandidateBlacklisted(wikiHit, blacklist) ? wikiHit : null;
    const namedPerson = Boolean(usableWikiHit?.person);
    const label = namedPerson
      ? `指名人物 ${wikiTitle}`
      : wantsPeople
        ? "优先中国人物"
        : desiredOrientation === "portrait"
          ? "优先竖图"
          : desiredOrientation === "landscape"
            ? "优先横图"
            : chineseQuery
              ? "中文优先"
              : "";
    log(`[03] 补图 ${key} ← "${q}"${wikiTitle ? `（条目 ${wikiTitle}）` : ""}${label ? `（${label}）` : ""}`);
    try {
      let hit = null;
      let directBuffer = null;
      let textHeavyFallback = null;
      const recordTextHeavyFallback = (cand, buf) => {
        const penalty = typeof cand?.textPenalty === "number" ? cand.textPenalty : 1;
        if (!textHeavyFallback || penalty < textHeavyFallback.penalty) {
          textHeavyFallback = { hit: cand, buffer: buf, penalty };
        }
      };

      if (namedPerson) {
        hit = usableWikiHit;
        log(`[03] 指名人物采用本人照片：${usableWikiHit.title}`);
      } else if (chineseQuery) {
        // 优先使用百度中文搜图，按目标方向（横/竖）与文字占比排序挑出首个可用干净大图
        for (const lookup of searchVariants(q).slice(0, 3)) {
          let baiduHits = [];
          try {
            baiduHits = await searchBaiduImages(lookup, 18, { orientation: desiredOrientation });
          } catch {
            baiduHits = [];
          }
          baiduHits = filterBlacklistedCandidates(baiduHits, blacklist);
          if (!baiduHits.length) continue;
          const preRanked = [...baiduHits]
            .filter((cand) => {
              const urlKey = String(cand.downloadUrl || cand.remoteThumb || "");
              return Boolean(urlKey) && !usedUrls.has(urlKey);
            })
            .sort((a, b) => {
              const oDiff =
                orientationScore(b.width, b.height, desiredOrientation) -
                orientationScore(a.width, a.height, desiredOrientation);
              if (oDiff !== 0) return oDiff;
              if (avoidText) {
                const mDiff = textMetaPenalty(a) - textMetaPenalty(b);
                if (mDiff !== 0) return mDiff;
              }
              const resA = Math.max(a.width || 0, a.height || 0) >= 800 && Math.min(a.width || 0, a.height || 0) >= 450 ? 1 : 0;
              const resB = Math.max(b.width || 0, b.height || 0) >= 800 && Math.min(b.width || 0, b.height || 0) >= 450 ? 1 : 0;
              return resB - resA;
            });
          let ranked = preRanked;
          if (avoidText && preRanked.length) {
            const topSlice = preRanked.slice(0, 12);
            const { map } = await scoreTopCandidates(topSlice, 12);
            const scoredTop = rankCandidatesWithTextScores(topSlice, map, {
              desiredOrientation,
              avoidText: true,
              wantsPeople,
            });
            ranked = [...scoredTop, ...preRanked.slice(12)];
          }
          let checked = 0;
          const MAX_CHECKS_PER_LOOKUP = 10;
          for (const cand of ranked) {
            const urlKey = String(cand.downloadUrl || cand.remoteThumb || "");
            if (!urlKey || usedUrls.has(urlKey)) continue;
            if (avoidText && cand.isTextHeavy === true && textHeavyFallback && textHeavyFallback.penalty <= (cand.textPenalty ?? 1)) {
              continue;
            }
            let buf = null;
            for (const src of [cand.downloadUrl, cand.remoteThumb].filter((u) => /^https?:\/\//i.test(String(u || "")))) {
              try {
                const got = await download(src);
                if (got && got.length >= 8192) {
                  buf = got;
                  break;
                }
              } catch {}
            }
            if (!buf) continue;
            if (avoidText && cand.isTextHeavy === true) {
              recordTextHeavyFallback(cand, buf);
              continue;
            }
            checked += 1;
            if (avoidText && typeof cand.isTextHeavy !== "boolean") {
              const { map } = scoreCandidateBuffers([{ id: "0", buffer: buf }]);
              applyTextScore(cand, map.get("0"));
            }
            if (avoidText && cand.isTextHeavy === true) {
              recordTextHeavyFallback(cand, buf);
              if (checked >= MAX_CHECKS_PER_LOOKUP) break;
              continue;
            }
            directBuffer = buf;
            hit = cand;
            usedUrls.add(urlKey);
            break;
          }
          if (hit && directBuffer) {
            const textNote =
              avoidText && typeof hit.textAreaRatio === "number"
                ? `（文字占比 ${Math.round(hit.textAreaRatio * 100)}%）`
                : "";
            log(`[03] 中文搜图命中（百度）：${hit.title}${textNote}`);
            break;
          }
        }
      }

      if (!hit && wantsPeople) {
        const curatedConfig = loadCuratedPeople();
        for (const fileTitle of curatedTitles(q, curatedConfig)) {
          if (usedTitles.has(fileTitle)) continue;
          const info = await commonsFile(fileTitle);
          if (!info || isCandidateBlacklisted(info, blacklist)) continue;
          hit = { ...info, china: true, people: true };
          log(`[03] 采用中国人物精选图：${info.title}`);
          break;
        }
      }
      if (!hit && !namedPerson && usableWikiHit) {
        if (!relevant(q, usableWikiHit.title, usableWikiHit.description || "")) {
          log(`[03] 条目首图不相关（${usableWikiHit.title}），改用检索`);
        } else if (wantsPeople && !usableWikiHit.china) {
          log(`[03] 条目首图非中国人物（${usableWikiHit.title}），改用检索`);
        } else {
          hit = usableWikiHit;
          log(`[03] 采用条目首图：${usableWikiHit.title}${usableWikiHit.china ? "（中国相关）" : ""}`);
        }
      }
      if (!hit) {
        const words = tokens(q);
        const tries = words.length ? [3, 2, 1].map((n) => words.slice(0, n).join(" ")) : [];
        const keywords = words.filter((word) => !ACTION.has(word));
        const generic = keywords.length ? keywords.join(" ") : q;
        const head = keywords.slice(0, 2).join(" ");
        const tail = keywords.slice(-2).join(" ");
        const cnSpecific = resolveCuratedQueryExpansions(q, loadCuratedPeople());
        const cnTries = wantsPeople
          ? chinaRelated(q)
            ? [q, ...tries]
            : [
                ...cnSpecific,
                `Chinese ${q}`,
                `China ${q}`,
                `Chinese ${generic}`,
                `China ${generic}`,
                head ? `Chinese ${head}` : "",
                tail ? `Chinese ${tail}` : "",
                ...tries.map((item) => `Chinese ${item}`),
              ].filter(Boolean)
          : [];
        const lookups = [...new Set([...(chineseQuery ? searchVariants(q) : []), ...cnTries, q, ...tries])];
        let fallback = null;
        for (const lookup of lookups) {
          if (!lookup) continue;
          const preferChinese = wantsPeople && chinaRelated(lookup);
          if (lookup !== q) log(`[03] 检索式 "${lookup}"`);
          const candidate = pick(await search(lookup), q, {
            chinese: wantsPeople,
            strict: preferChinese,
            exclude: usedTitles,
            orientation: desiredOrientation,
            blacklist,
          });
          if (candidate) {
            if (wantsPeople && !candidate.people) {
              if (!fallback) fallback = candidate;
              log(`[03] 暂不采用无人物素材：${candidate.title}`);
              await sleep(500);
              continue;
            }
            hit = candidate;
            break;
          }
          await sleep(800);
        }
        if (!hit && fallback) hit = fallback;
        if (hit && wantsPeople && !hit.china) log(`[03] 未找到中国人物素材，暂用通用图：${hit.title}`);
      }
      if (!hit && textHeavyFallback) {
        hit = textHeavyFallback.hit;
        directBuffer = textHeavyFallback.buffer;
        const fbUrl = String(hit.downloadUrl || hit.remoteThumb || "");
        if (fbUrl) usedUrls.add(fbUrl);
        log(`[03] 无纯图可用，回退文字最少候选：${hit.title}（文字占比 ${Math.round((hit.textAreaRatio || 0) * 100)}%）`);
      }
      if (!hit) {
        failed.push(key);
        log(`[03] 补图失败 ${key}：没有匹配的可用图片`);
        continue;
      }
      let buffer = directBuffer || (await download(hit.downloadUrl || thumbUrl(hit.title)));
      if (avoidText && !namedPerson && !directBuffer && Buffer.isBuffer(buffer)) {
        const { map } = scoreCandidateBuffers([{ id: "0", buffer }]);
        applyTextScore(hit, map.get("0"));
        if (hit.isTextHeavy === true && textHeavyFallback && textHeavyFallback.penalty < (hit.textPenalty ?? 1)) {
          hit = textHeavyFallback.hit;
          buffer = textHeavyFallback.buffer;
          const fbUrl = String(hit.downloadUrl || hit.remoteThumb || "");
          if (fbUrl) usedUrls.add(fbUrl);
          log(`[03] 候选图文字过多，改用文字更少的兜底图：${hit.title}（文字占比 ${Math.round((hit.textAreaRatio || 0) * 100)}%）`);
        }
      }
      usedTitles.add(hit.title);
      fs.writeFileSync(path.join(photoDir, `${key}.jpg`), buffer);
      manifest[key] = { author: hit.author, license: hit.license, source: hit.source, title: hit.title };
      fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), "utf8");
      fetched.push(key);
      log(`[03] 补图完成 ${key}：${Math.round(buffer.length / 1024)} KB · ${hit.license} · ${hit.author}`);
      await sleep(directBuffer ? 600 : 3000);
    } catch (err) {
      failed.push(key);
      log(`[03] 补图失败 ${key}：${err?.message || err}`);
    }
  }
  return { fetched, failed };
}

/** 从可选精选人物包（assets/curated/curated-people.json）解析 Wikimedia 精选文件列表 */
function curatedTitles(q, config = loadCuratedPeople()) {
  return resolveCuratedPeopleTitles(q, config);
}

async function commonsFile(fileTitle) {
  const url = `${API}?${encode({
    action: "query",
    format: "json",
    titles: fileTitle,
    prop: "imageinfo",
    iiprop: "url|extmetadata|size",
    iiurlwidth: "1600",
  })}`;
  const data = await fetchJson(url);
  const page = Object.values(data?.query?.pages || {})[0];
  const info = page?.imageinfo?.[0];
  if (!info?.thumburl) return null;
  const meta = info.extmetadata || {};
  return {
    title: page.title || fileTitle,
    fileTitle: page.title || fileTitle,
    thumb: thumbUrl(page.title || fileTitle, 480),
    license: String(meta.LicenseShortName?.value || ""),
    author: stripHtml(meta.Artist?.value || "").slice(0, 80),
    source: info.descriptionurl || "",
  };
}

function candidateFromPage(page) {
  const info = page?.imageinfo?.[0];
  if (!info?.thumburl) return null;
  if (!photoLike(page.title)) return null;
  const meta = info.extmetadata || {};
  const license = String(meta.LicenseShortName?.value || "");
  if (license && !LICENSE_OK.some((k) => license.toLowerCase().includes(k))) return null;
  const width = Number(info.width) || 0;
  const height = Number(info.height) || 0;
  if (Math.max(width, height) < 850 || Math.min(width, height) < 480) return null;
  return {
    title: page.title || "",
    fileTitle: page.title || "",
    thumb: thumbUrl(page.title, 480),
    downloadUrl: thumbUrl(page.title, 1600),
    width,
    height,
    orientation: classifyOrientation(width, height),
    license,
    author: stripHtml(meta.Artist?.value || "").slice(0, 80),
    source: info.descriptionurl || "",
    provider: "wikimedia",
    searchText: `${page.title || ""} ${stripHtml(meta.ImageDescription?.value || "")}`,
  };
}

function openverseLicense(short, version) {
  const key = String(short || "").toLowerCase();
  if (key === "cc0") return "CC0";
  if (key === "pdm") return "Public Domain";
  return `CC ${key.toUpperCase()}${version ? ` ${version}` : ""}`;
}

function openverseCandidate(item) {
  const width = Number(item?.width) || 0;
  const height = Number(item?.height) || 0;
  if (width && height && (Math.max(width, height) < 750 || Math.min(width, height) < 420)) return null;
  if (!OPENVERSE_LICENSE_OK.has(String(item?.license || "").toLowerCase())) return null;
  const url = String(item?.url || item?.thumbnail || "").trim();
  if (!url) return null;
  const title = String(item?.title || item?.id || "").trim();
  if (!title) return null;
  return {
    title,
    fileTitle: title,
    thumb: String(item.thumbnail || url),
    downloadUrl: url,
    width,
    height,
    orientation: classifyOrientation(width, height),
    license: openverseLicense(item.license, item.license_version),
    author: String(item.creator || "").slice(0, 120),
    source: item.foreign_landing_url || url,
    provider: "openverse",
    searchText: [
      item.title,
      item.description,
      ...(Array.isArray(item.tags) ? item.tags.map((tag) => tag?.name || "") : []),
    ]
      .filter(Boolean)
      .join(" "),
  };
}

async function searchOpenverse(query, limit = 12, { orientation = "any" } = {}) {
  const desired = normalizeOrientationOpt(orientation);
  const cacheKey = `${query}|${limit}|${desired}`;
  const cached = openverseCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.value;
  const params = {
    q: query,
    page_size: String(desired === "any" ? Math.max(limit, 8) : Math.max(limit * 2, 16)),
    license_type: "commercial,modification",
  };
  if (desired === "portrait") params.aspect_ratio = "tall";
  else if (desired === "landscape") params.aspect_ratio = "wide";
  const url = `${OPENVERSE}?${encode(params)}`;
  const data = await fetchJson(url);
  const value = (data?.results || []).map(openverseCandidate).filter(Boolean);
  if (openverseCache.size > 40) openverseCache.clear();
  openverseCache.set(cacheKey, { at: Date.now(), value });
  return value;
}

function httpsUrl(value) {
  const text = String(value || "").trim();
  if (/^http:\/\//i.test(text)) return text.replace(/^http:\/\//i, "https://");
  return /^https:\/\//i.test(text) ? text : "";
}

/** 百度图片：中文人名/地名/新闻事件命中率远高于 Openverse 与 Wikimedia */
function baiduCandidate(item, index) {
  const thumb = httpsUrl(item?.middleURL || item?.hoverURL || item?.thumbURL);
  if (!thumb) return null;
  const original = httpsUrl(item?.replaceUrl?.[0]?.ObjURL || item?.replaceUrl?.[0]?.ObjUrl);
  const title =
    stripHtml(item?.fromPageTitleEnc || item?.fromPageTitle || "").replace(/\.{3}$/, "").trim() ||
    `百度图片 ${index + 1}`;
  const page = httpsUrl(item?.replaceUrl?.[0]?.FromURL) || httpsUrl(item?.fromURL);
  const host = String(item?.fromURLHost || "").trim();
  const width = Number(item?.width) || 0;
  const height = Number(item?.height) || 0;
  return {
    title,
    fileTitle: title,
    thumb,
    remoteThumb: thumb,
    downloadUrl: original || thumb,
    width,
    height,
    orientation: classifyOrientation(width, height),
    license: "网络图片（版权需确认）",
    author: host || "Baidu",
    source: page || thumb,
    provider: "baidu",
  };
}

async function searchBaiduImages(query, limit = 12, { orientation = "any" } = {}) {
  const desired = normalizeOrientationOpt(orientation);
  const rn = desired === "any" ? Math.max(limit, 8) : Math.max(limit * 2, 24);
  const url = `${BAIDU}?${encode({
    tn: "resultjson_com",
    ipn: "rj",
    ct: "201326592",
    fp: "result",
    queryWord: query,
    cl: "2",
    lm: "-1",
    ie: "utf-8",
    oe: "utf-8",
    st: "-1",
    word: query,
    pn: "0",
    rn: String(rn),
    gsm: "1e",
  })}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/json, text/plain, */*",
      Referer: "https://image.baidu.com/",
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("百度图片返回了非 JSON 内容（可能被反爬拦截）");
  }
  return (Array.isArray(data?.data) ? data.data : [])
    .filter((item) => item && (item.middleURL || item.thumbURL))
    .map(baiduCandidate)
    .filter(Boolean);
}

/** 长句按词数拆成更短的关键词组合；同时支持中文空格分词与英文分词 */
function searchVariants(query) {
  const clean = String(query || "").trim();
  const variants = [clean];
  if (HAS_CJK.test(clean)) {
    const terms = clean.split(/[\s，,、；;]+/).filter(Boolean);
    if (terms.length > 2) {
      variants.push(terms.slice(0, 3).join(" "), terms.slice(0, 2).join(" "), terms.slice(-2).join(" "));
    } else if (terms.length === 2) {
      variants.push(terms[0]);
    }
    return [...new Set(variants.map((item) => item.trim()).filter(Boolean))];
  }
  const words = tokens(clean);
  for (const size of [4, 3, 2]) {
    if (words.length > size) {
      variants.push(words.slice(0, size).join(" "), words.slice(-size).join(" "));
    }
  }
  return [...new Set(variants.map((item) => String(item).trim()).filter(Boolean))];
}

/** 搜索可替换的网络配图。自动模式优先中文网站（百度图片），并按目标横竖屏方向排序。 */
export async function searchPhotoCandidates(query, limit = 12, options = {}) {
  const clean = String(query || "").trim();
  if (!clean) return [];
  const requested = String(options.provider || "auto").toLowerCase();
  const provider = ["auto", "openverse", "wikimedia", "baidu"].includes(requested) ? requested : "auto";
  const desiredOrientation = normalizeOrientationOpt(options.orientation);
  const avoidText = options.avoidText !== false;
  const wantsPeople = mentionsPeople(clean) && !chinaRelated(clean);
  const chineseQuery = HAS_CJK.test(clean);
  const order =
    provider === "auto"
      ? ["baidu", ...(chineseQuery ? ["wikimedia", "openverse"] : ["openverse", "wikimedia"])]
      : [provider];

  const seenQueries = new Set();
  const queries = [];
  for (const base of searchVariants(clean)) {
    for (const item of wantsPeople && !chineseQuery ? [`Chinese ${base}`, base] : [base]) {
      const key = `q:${item}`;
      if (seenQueries.has(key)) continue;
      seenQueries.add(key);
      queries.push(item);
    }
  }

  const collected = [];
  const seen = new Set();
  const blacklist = options?.blacklist && Array.isArray(options.blacklist.entries)
    ? options.blacklist
    : readPhotoBlacklist(options?.blacklistFile || "");
  const add = (items) => {
    for (const item of filterBlacklistedCandidates(items, blacklist)) {
      const key = `${item.provider}:${String(item.fileTitle || item.title || "").toLowerCase()}`;
      const urlKey = String(item.downloadUrl || "");
      if (seen.has(key) || (urlKey && seen.has(urlKey))) continue;
      seen.add(key);
      if (urlKey) seen.add(urlKey);
      collected.push({
        ...item,
        orientation: item.orientation || classifyOrientation(item.width, item.height),
      });
    }
  };

  for (const source of order) {
    for (const item of queries) {
      try {
        let hits =
          source === "baidu"
            ? await searchBaiduImages(item, limit, { orientation: desiredOrientation })
            : source === "openverse"
              ? await searchOpenverse(item, limit, { orientation: desiredOrientation })
              : (await search(item)).map(candidateFromPage).filter(Boolean);
        if (chineseQuery && source !== "baidu") {
          hits = hits.filter((hit) => cjkRelevant(clean, hit.searchText || hit.title || ""));
        }
        add(hits);
      } catch (err) {
        if (provider !== "auto") throw err;
      }
      const matchedOrientCount =
        desiredOrientation === "any"
          ? collected.length
          : collected.filter((c) => orientationScore(c.width, c.height, desiredOrientation) > 0).length;
      if (matchedOrientCount >= Math.min(limit, 6) && collected.length >= (source === "baidu" && chineseQuery ? limit : Math.min(limit, 6))) break;
      if (wantsPeople) await sleep(600);
    }
    const totalMatched =
      desiredOrientation === "any"
        ? collected.length
        : collected.filter((c) => orientationScore(c.width, c.height, desiredOrientation) > 0).length;
    if (totalMatched >= limit) break;
    if (provider === "auto" && source === "baidu" && chineseQuery && totalMatched >= Math.min(limit, 6)) break;
  }

  if (wantsPeople || desiredOrientation !== "any" || avoidText) {
    collected.sort((a, b) => {
      const oDiff =
        orientationScore(b.width, b.height, desiredOrientation) -
        orientationScore(a.width, a.height, desiredOrientation);
      if (oDiff !== 0) return oDiff;
      if (avoidText) {
        const mDiff = textMetaPenalty(a) - textMetaPenalty(b);
        if (mDiff !== 0) return mDiff;
      }
      if (wantsPeople) {
        const cA = chinaRelated(`${a.title} ${a.author} ${a.source}`) ? 1 : 0;
        const cB = chinaRelated(`${b.title} ${b.author} ${b.source}`) ? 1 : 0;
        if (cB !== cA) return cB - cA;
      }
      return 0;
    });
  }
  let rankedCollected = collected;
  if (avoidText && collected.length) {
    const inspectCount = Math.min(collected.length, Math.max(limit, 12));
    const topSlice = collected.slice(0, inspectCount);
    const { map } = await scoreTopCandidates(topSlice, inspectCount);
    const scoredTop = rankCandidatesWithTextScores(topSlice, map, {
      desiredOrientation,
      avoidText: true,
      wantsPeople,
    });
    rankedCollected = [...scoredTop, ...collected.slice(inspectCount)];
  }
  return rankedCollected.slice(0, Math.max(1, limit)).map(({ searchText, ...item }) => item);
}

/** 把选中的网络候选图下载到 assets/photos，并登记来源信息 */
export async function savePhotoCandidate(root, key, candidate) {
  const fileTitle = String(candidate?.fileTitle || candidate?.title || "").trim();
  if (!fileTitle) throw new Error("候选图片缺少文件名");
  const photoDir = path.join(root, "assets", "photos");
  fs.mkdirSync(photoDir, { recursive: true });
  const direct = String(candidate?.downloadUrl || "").trim();
  const remoteThumb = String(candidate?.remoteThumb || "").trim();
  const sources = [direct, remoteThumb].filter((item) => /^https?:\/\//i.test(item));
  if (!sources.length) sources.push(thumbUrl(fileTitle, 1600));
  let buffer = null;
  let lastError = null;
  for (const source of sources) {
    try {
      buffer = await download(source);
      if (buffer?.length) break;
    } catch (err) {
      lastError = err;
    }
  }
  if (!buffer?.length) throw lastError || new Error("图片下载为空");
  fs.writeFileSync(path.join(photoDir, `${key}.jpg`), buffer);
  const manifestFile = path.join(photoDir, "manifest.json");
  let manifest = {};
  try {
    manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    manifest = {};
  }
  manifest[key] = {
    author: String(candidate?.author || "").slice(0, 120),
    license: String(candidate?.license || ""),
    source: String(candidate?.source || ""),
    title: fileTitle,
  };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), "utf8");
  return { file: path.join(photoDir, `${key}.jpg`), bytes: buffer.length };
}
