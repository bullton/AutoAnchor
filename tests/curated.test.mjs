import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compileRegex,
  hasDomainPlaceMention,
  loadCuratedPeople,
  loadDomainRules,
  matchBarTitle,
  matchCityRule,
  matchPhotoForScene,
  matchPhotoKeyAlias,
  matchSeriesFallbackTitle,
  resolveCuratedPeopleTitles,
  resolveCuratedQueryExpansions,
} from "../pipeline/curated.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("loadDomainRules loads default assets/curated/domain-rules.json and matches cities/topics/barTitles", () => {
  const rules = loadDomainRules();
  assert.ok(rules.cities.length >= 4);
  assert.ok(rules.topicPhotos.length >= 5);
  assert.ok(rules.barTitles.length >= 6);

  assert.equal(matchCityRule("周末去深圳南山吃牛肉火锅", rules)?.photoKey, "shenzhen-skyline");
  assert.equal(matchCityRule("香港维港夜景", rules)?.name, "香港");
  assert.equal(hasDomainPlaceMention("走进香港中环", rules), true);
  assert.equal(hasDomainPlaceMention("今天聊聊终端运维", rules), false);

  assert.equal(matchPhotoForScene("开场", "深圳街头美食", rules).key, "shenzhen-skyline");
  assert.equal(matchPhotoForScene("专题", "潮汕牛肉火锅吊龙", rules).key, "chaoshan-beef-hotpot");
  assert.equal(matchPhotoForScene("专题", "完全无关的技术主题", rules).key, "topic");

  assert.equal(matchBarTitle("香港遗产承办程序会冻结资产", rules), "遗产承办");
  assert.equal(matchBarTitle("普通内容片段", rules), "");

  assert.equal(matchSeriesFallbackTitle("来深圳吃美食火锅", "深圳", rules), "深圳美食攻略");
  assert.equal(matchSeriesFallbackTitle("来深圳搞技术运维", "深圳", rules), "");

  const alias = matchPhotoKeyAlias("coconut-chicken-pot", rules);
  assert.equal(alias?.key, "coconut-chicken-soup");
  assert.equal(alias?.query, "海南 椰子鸡 火锅");
});

test("loadCuratedPeople loads default assets/curated/curated-people.json and resolves titles & expansions", () => {
  const people = loadCuratedPeople();
  assert.ok(people.packs.length >= 1);

  const coachTitles = resolveCuratedPeopleTitles("football coach instructing", people);
  assert.ok(coachTitles.includes("File:Shao Jiayi 2026.jpg"));
  assert.equal(coachTitles.includes("File:旧宫一小--孙晨.jpg"), false);

  const youthTitles = resolveCuratedPeopleTitles("youth football school team", people);
  assert.equal(youthTitles[0], "File:孙晨--旧宫一小.jpg");

  const grassTitles = resolveCuratedPeopleTitles("grassroots football training", people);
  assert.equal(grassTitles[0], "File:旧宫一小--孙晨.jpg");
  assert.ok(grassTitles.includes("File:Shao Jiayi 2026.jpg"));

  assert.deepEqual(resolveCuratedPeopleTitles("quantum computing server", people), []);

  const youthExp = resolveCuratedQueryExpansions("youth football coach training", people);
  assert.ok(youthExp.includes("教练 足球 训练"));
  assert.ok(youthExp.includes("China youth football training"));
  assert.ok(youthExp.includes("China youth football"));

  const genericCoachExp = resolveCuratedQueryExpansions("basketball coach training", people);
  assert.deepEqual(genericCoachExp, ["教练 足球 训练"]);
});

test("curated loaders fall back safely when directory is missing, empty, or contains invalid JSON/regex", (t) => {
  const missingDir = path.join(os.tmpdir(), `ovs-curated-missing-${Date.now()}`);
  const emptyRules = loadDomainRules(missingDir);
  assert.deepEqual(emptyRules.cities, []);
  assert.deepEqual(emptyRules.topicPhotos, []);
  assert.equal(matchPhotoForScene("开场", "深圳", emptyRules).key, "topic");
  assert.equal(matchBarTitle("遗产承办", emptyRules), "");

  const emptyPeople = loadCuratedPeople(missingDir);
  assert.deepEqual(resolveCuratedPeopleTitles("football coach", emptyPeople), []);
  assert.deepEqual(resolveCuratedQueryExpansions("youth football", emptyPeople), []);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-curated-test-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  fs.writeFileSync(path.join(tmpDir, "domain-rules.json"), "{not-valid-json", "utf8");
  fs.writeFileSync(
    path.join(tmpDir, "domain-rules.custom.json"),
    JSON.stringify({
      cities: [{ name: "成都", pattern: "[broken-regex(", photoKey: "cd", query: "成都" }, { name: "杭州", pattern: "杭州|西湖", photoKey: "hz-lake", query: "杭州 西湖" }],
      barTitles: [{ pattern: "算力|GPU", title: "算力底座" }],
    }),
    "utf8",
  );
  const customRules = loadDomainRules(tmpDir);
  assert.equal(compileRegex("[broken-regex("), null);
  assert.equal(matchCityRule("杭州西湖游览", customRules)?.photoKey, "hz-lake");
  assert.equal(matchBarTitle("GPU算力集群", customRules), "算力底座");
});

test("01_storyboard.mjs and photos.mjs no longer hardcode domain or curated football dictionaries", () => {
  const storyboardSrc = read("pipeline/01_storyboard.mjs");
  for (const token of ["CITY_PHOTOS", "TOPIC_PHOTOS", "FOOD_RE", "遗产承办", "跨境税务", "内地税制"]) {
    assert.equal(storyboardSrc.includes(token), false, `01_storyboard.mjs still contains hardcoded ${token}`);
  }

  const photosSrc = read("pipeline/photos.mjs");
  for (const token of ["CURATED_PEOPLE", "Shao Jiayi", "旧宫一小", "youthFootball"]) {
    assert.equal(photosSrc.includes(token), false, `photos.mjs still contains hardcoded ${token}`);
  }
});
