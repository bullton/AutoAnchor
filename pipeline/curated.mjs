import fs from "node:fs";
import path from "node:path";
import { paths } from "./config.mjs";

const EMPTY_DOMAIN_RULES = () => ({
  cities: [],
  topicPhotos: [],
  barTitles: [],
  seriesRules: [],
  photoKeyAliases: [],
  cityOverrideKeyPattern: "",
});

const EMPTY_CURATED_PEOPLE = () => ({
  packs: [],
  fallbackQueryExpansions: [],
});

function defaultCuratedDir() {
  const override = String(process.env.OD_CURATED_DIR || "").trim();
  return override ? path.resolve(override) : path.join(paths.root, "assets", "curated");
}

function readJsonSafe(file) {
  try {
    const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function listPackFiles(dir, baseName) {
  const resolved = dir ? path.resolve(dir) : defaultCuratedDir();
  if (!fs.existsSync(resolved)) return [];
  const mainFile = `${baseName}.json`;
  const prefix = `${baseName}.`;
  let entries = [];
  try {
    entries = fs.readdirSync(resolved);
  } catch {
    return [];
  }
  const extras = entries
    .filter((name) => name !== mainFile && name.startsWith(prefix) && name.endsWith(".json"))
    .sort();
  const files = [];
  if (entries.includes(mainFile)) files.push(mainFile);
  files.push(...extras);
  return files.map((name) => path.join(resolved, name));
}

/**
 * Safely compile a regex string, returning null when the pattern is empty or invalid.
 */
export function compileRegex(pattern, flags = "") {
  if (!pattern || typeof pattern !== "string") return null;
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

/**
 * Load domain storyboard rules from `assets/curated/domain-rules*.json`.
 * Falls back cleanly to empty arrays when files are absent or invalid.
 */
export function loadDomainRules(dir) {
  const out = EMPTY_DOMAIN_RULES();
  for (const file of listPackFiles(dir, "domain-rules")) {
    const data = readJsonSafe(file);
    if (!data) continue;
    if (Array.isArray(data.cities)) out.cities.push(...data.cities.filter((item) => item && typeof item === "object"));
    if (Array.isArray(data.topicPhotos)) out.topicPhotos.push(...data.topicPhotos.filter((item) => item && typeof item === "object"));
    if (Array.isArray(data.barTitles)) out.barTitles.push(...data.barTitles.filter((item) => item && typeof item === "object"));
    if (Array.isArray(data.seriesRules)) out.seriesRules.push(...data.seriesRules.filter((item) => item && typeof item === "object"));
    if (Array.isArray(data.photoKeyAliases)) out.photoKeyAliases.push(...data.photoKeyAliases.filter((item) => item && typeof item === "object"));
    if (typeof data.cityOverrideKeyPattern === "string" && data.cityOverrideKeyPattern.trim()) {
      out.cityOverrideKeyPattern = data.cityOverrideKeyPattern.trim();
    }
  }
  return out;
}

/**
 * Load curated people packs from `assets/curated/curated-people*.json`.
 * Falls back cleanly to empty arrays when files are absent or invalid.
 */
export function loadCuratedPeople(dir) {
  const out = EMPTY_CURATED_PEOPLE();
  for (const file of listPackFiles(dir, "curated-people")) {
    const data = readJsonSafe(file);
    if (!data) continue;
    if (Array.isArray(data.packs)) out.packs.push(...data.packs.filter((item) => item && typeof item === "object"));
    if (Array.isArray(data.fallbackQueryExpansions)) {
      out.fallbackQueryExpansions.push(
        ...data.fallbackQueryExpansions.filter((item) => item && typeof item === "object"),
      );
    }
  }
  return out;
}

/**
 * Match the first configured city rule against scene or script text.
 */
export function matchCityRule(text, rules) {
  const value = String(text || "");
  for (const city of rules?.cities || []) {
    const re = compileRegex(city.pattern);
    if (re && re.test(value)) {
      return {
        name: String(city.name || ""),
        photoKey: String(city.photoKey || ""),
        query: String(city.query || ""),
      };
    }
  }
  return null;
}

/**
 * Match scene photo key/query/wikiTitle from curated city and topic rules.
 */
export function matchPhotoForScene(barTitle, text, rules) {
  const value = String(text || "");
  if (barTitle === "开场" || barTitle === "行动建议") {
    const city = matchCityRule(value, rules);
    if (city?.photoKey) return { key: city.photoKey, query: city.query || "" };
  }
  for (const topic of rules?.topicPhotos || []) {
    const re = compileRegex(topic.pattern);
    if (re && re.test(value)) {
      const out = { key: String(topic.key || "topic"), query: String(topic.query || "") };
      if (topic.wikiTitle) out.wikiTitle = String(topic.wikiTitle);
      return out;
    }
  }
  const city = matchCityRule(value, rules);
  if (city?.photoKey) return { key: city.photoKey, query: city.query || "" };
  return { key: "topic", query: "" };
}

/**
 * Match an optional domain-specific barTitle from curated rules.
 */
export function matchBarTitle(text, rules) {
  const value = String(text || "");
  for (const rule of rules?.barTitles || []) {
    const re = compileRegex(rule.pattern);
    if (re && re.test(value) && rule.title) return String(rule.title);
  }
  return "";
}

/**
 * Match a fallback series title rule (such as `{city}美食攻略`).
 */
export function matchSeriesFallbackTitle(corpus, cityName, rules) {
  const value = String(corpus || "");
  for (const rule of rules?.seriesRules || []) {
    if (rule.requireCity && !cityName) continue;
    const re = compileRegex(rule.pattern);
    if (re && re.test(value) && rule.template) {
      return String(rule.template).replaceAll("{city}", String(cityName || ""));
    }
  }
  return "";
}

/**
 * Normalize or rewrite a photoKey/query pair using configured key aliases.
 */
export function matchPhotoKeyAlias(key, rules) {
  const value = String(key || "");
  for (const alias of rules?.photoKeyAliases || []) {
    const re = compileRegex(alias.keyPattern);
    if (re && re.test(value)) {
      return {
        key: String(alias.key || value),
        query: String(alias.query || ""),
        wikiTitle: String(alias.wikiTitle || ""),
      };
    }
  }
  return null;
}

/**
 * Check whether text mentions any configured city/place pattern.
 */
export function hasDomainPlaceMention(text, rules) {
  return Boolean(matchCityRule(text, rules));
}

function matchesCondition(query, when, unless) {
  if (when) {
    const re = compileRegex(when, "i");
    if (!re || !re.test(query)) return false;
  }
  if (unless) {
    const re = compileRegex(unless, "i");
    if (re && re.test(query)) return false;
  }
  return true;
}

/**
 * Resolve curated Commons `File:...` titles for a search query.
 */
export function resolveCuratedPeopleTitles(query, config) {
  const q = String(query || "");
  const titles = [];
  for (const pack of config?.packs || []) {
    const matchRe = compileRegex(pack.match, "i");
    if (!matchRe || !matchRe.test(q)) continue;
    const groups = pack.groups && typeof pack.groups === "object" ? pack.groups : {};
    let chosenOrder = Array.isArray(pack.defaultOrder) ? pack.defaultOrder : [];
    for (const rule of pack.priorityRules || []) {
      if (matchesCondition(q, rule.when, rule.unless)) {
        chosenOrder = Array.isArray(rule.order) ? rule.order : [];
        break;
      }
    }
    for (const groupName of chosenOrder) {
      if (Array.isArray(groups[groupName])) titles.push(...groups[groupName]);
    }
    for (const rule of pack.appendRules || []) {
      if (matchesCondition(q, rule.when, rule.unless)) {
        for (const groupName of rule.groups || []) {
          if (Array.isArray(groups[groupName])) titles.push(...groups[groupName]);
        }
      }
    }
  }
  return [...new Set(titles.filter(Boolean))];
}

/**
 * Resolve curated supplemental search queries for a photo search query.
 */
export function resolveCuratedQueryExpansions(query, config) {
  const q = String(query || "");
  const expansions = [];
  let matchedPack = false;
  for (const pack of config?.packs || []) {
    const matchRe = compileRegex(pack.match, "i");
    if (!matchRe || !matchRe.test(q)) continue;
    matchedPack = true;
    for (const block of pack.queryExpansions || []) {
      if (!matchesCondition(q, block.when, block.unless)) continue;
      for (const item of block.items || []) {
        if (matchesCondition(q, item.when, item.unless) && item.query) {
          expansions.push(String(item.query));
        }
      }
    }
  }
  if (!matchedPack) {
    for (const rule of config?.fallbackQueryExpansions || []) {
      if (matchesCondition(q, rule.when, rule.unless) && rule.query) {
        expansions.push(String(rule.query));
      }
    }
  }
  return [...new Set(expansions.filter(Boolean))];
}
