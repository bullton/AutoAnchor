import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HAS_CJK,
  buildSceneChineseQuery,
  extractChineseKeywords,
  isOffTopicAudienceQuery,
  refineScenePhotoQueries,
} from "../pipeline/photo-query.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("extractChineseKeywords preserves aircraft/product codes and filters audience/CTA filler", () => {
  const kw = extractChineseKeywords(
    "家人们，歼-35A也已经飞抵珠海，这次还将首次实现真机进馆近距离展出！观众可实现近距离静态观摩，评论区告诉我！",
    { max: 4 },
  );
  assert.ok(kw.includes("歼-35A"), `Expected 歼-35A in ${JSON.stringify(kw)}`);
  assert.ok(kw.includes("珠海"), `Expected 珠海 in ${JSON.stringify(kw)}`);
  assert.equal(kw.some((w) => /家人|观众|评论区|告诉我|观摩/.test(w)), false);
});

test("isOffTopicAudienceQuery flags audience/interaction queries while allowing topical ones", () => {
  assert.equal(isOffTopicAudienceQuery("观众 评论区 互动", ["中国航展", "战机"]), true);
  assert.equal(isOffTopicAudienceQuery("audience smartphone commenting", ["中国航展"]), true);
  assert.equal(isOffTopicAudienceQuery("中国航展 观众 观摩", ["中国航展"]), false);
  assert.equal(isOffTopicAudienceQuery("歼-35A 中国航展", ["中国航展"]), false);
});

test("refineScenePhotoQueries enforces Chinese topic-aligned queries for first, middle, and closing scenes", () => {
  const scenes = [
    {
      id: "sc01",
      role: "hook",
      title: "珠海空域迎来焦点",
      lines: ["家人们，珠海的天空彻底沸腾了！"],
      bullets: [],
      photoKey: "topic",
      photoQuery: "excited people sky",
      photoSource: "network",
    },
    {
      id: "sc02",
      role: "list",
      title: "中外主力机型集结",
      lines: ["从国产大飞机AG600“鲲龙”，到轰-6K、歼-10C、伊尔-76震撼登场！"],
      bullets: ["AG600鲲龙率先归来", "轰-6K与歼-10C抵珠"],
      photoKey: "lineup",
      photoQuery: "audience watching airplane show",
      photoSource: "network",
    },
    {
      id: "sc03",
      role: "reveal",
      title: "自定义实拍场景",
      lines: ["这里是已选择的本地素材"],
      bullets: [],
      photoKey: "custom-123",
      photoQuery: "",
      photoSource: "material",
    },
    {
      id: "sc04",
      role: "closing",
      title: "你最想看哪一款",
      lines: ["这阵容太顶了，评论区告诉我！"],
      bullets: ["欢迎在评论区留言关注"],
      photoKey: "audience-comment",
      photoQuery: "观众 评论区 互动",
      photoSource: "network",
    },
  ];

  refineScenePhotoQueries(scenes, {
    seriesTitle: "中国航展战机集结\n歼-35A真机进馆",
    seriesTagline: "金湾机场密集接机",
  });

  // First scene stays aligned with masthead title in Chinese
  assert.match(scenes[0].photoQuery, /中国航展|战机|歼-35A/);
  assert.equal(HAS_CJK.test(scenes[0].photoQuery), true);
  assert.notEqual(scenes[0].photoKey, "topic");

  // Middle scene clears off-topic English/audience query and keeps body entities
  assert.equal(HAS_CJK.test(scenes[1].photoQuery), true);
  assert.equal(/audience/i.test(scenes[1].photoQuery), false);

  // Material scene untouched
  assert.equal(scenes[2].photoKey, "custom-123");
  assert.equal(scenes[2].photoQuery, "");

  // Closing scene circles back to video theme rather than audience/comments
  assert.equal(HAS_CJK.test(scenes[3].photoQuery), true);
  assert.equal(/观众|评论|留言|关注/.test(scenes[3].photoQuery), false);
  assert.match(scenes[3].photoQuery, /中国航展|战机|歼-35A/);

  const mid = buildSceneChineseQuery(scenes[1], {
    seriesTitle: "中国航展战机集结\n歼-35A真机进馆",
    index: 1,
    total: 4,
  });
  assert.equal(HAS_CJK.test(mid), true);
});

test("all 24 Remotion variants and app.js preview render assigned scene photos without plotOnly suppression", () => {
  const variantsSrc = fs.readFileSync(path.join(ROOT, "remotion", "src", "narrated", "variants.tsx"), "utf8");
  for (const name of ["ProgressLayout", "RevealStackLayout", "BarsLayout", "ListStackLayout"]) {
    const start = variantsSrc.indexOf(`export const ${name}`);
    assert.ok(start >= 0, `Missing ${name}`);
    const body = variantsSrc.slice(start, start + 2600);
    assert.match(body, /scene\.photo\s*\?\s*\(\s*<PhotoLayer/, `${name} must render PhotoLayer when scene.photo exists`);
    assert.match(body, /overlay=\{Boolean\(scene\.photo\)\}/, `${name} TitleBar must set overlay={Boolean(scene.photo)}`);
  }

  const appSrc = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  assert.equal(/const\s+plotOnly\s*=/.test(appSrc), false, "app.js must not suppress photos with plotOnly");
});

test("extractChineseKeywords preserves US stock financial terms and filters temporal filler words", () => {
  const kw1 = extractChineseKeywords("美股刚刚上演绝地反击！", { max: 4 });
  assert.ok(kw1.includes("美股"), `Expected 美股 in ${JSON.stringify(kw1)}`);
  assert.equal(kw1.some((w) => /刚刚|上演/.test(w)), false, `Unexpected filler in ${JSON.stringify(kw1)}`);

  const kw2 = extractChineseKeywords(
    "经历前一周的剧烈抛售后，标普500本周大涨5.6%，道指涨5.5%，纳指更是狂飙6.7%。",
    { max: 4 },
  );
  assert.ok(kw2.some((w) => /标普|道指|纳指/.test(w)), `Expected index keywords in ${JSON.stringify(kw2)}`);
  assert.equal(kw2.some((w) => /经历|一周|本周|创下|最大/.test(w)), false, `Unexpected filler in ${JSON.stringify(kw2)}`);
});
