import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SAFE_ZONE_IDS, listSafeZonePresets, resolveSafeZone } from "../pipeline/safe-zones.mjs";
import { buildCoverSpecs } from "../pipeline/04b_cover.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("resolveSafeZone covers all 5 presets and tri-platform equals union of platform occlusions", () => {
  const dy = resolveSafeZone("douyin", 1080, 1920, "9:16");
  const wx = resolveSafeZone("wechat_channels", 1080, 1920, "9:16");
  const xhs = resolveSafeZone("xiaohongshu", 1080, 1920, "9:16");
  const tri = resolveSafeZone("tri-platform", 1080, 1920, "9:16");
  const none = resolveSafeZone("none", 1080, 1920, "9:16");

  assert.equal(tri.insets.top, Math.max(dy.insets.top, wx.insets.top, xhs.insets.top));
  assert.equal(tri.insets.bottom, Math.max(dy.insets.bottom, wx.insets.bottom, xhs.insets.bottom));
  assert.equal(tri.insets.right, Math.max(dy.insets.right, wx.insets.right, xhs.insets.right));
  assert.ok(wx.centerCrop && wx.centerCrop.height < 1920);
  assert.equal(none.occlusions.length, 0);
  assert.equal(none.insets.bottom, 0);
  assert.equal(none.subtitleMinMarginV, 0);

  const xhs34 = resolveSafeZone("xiaohongshu", 1080, 1440, "3:4");
  const presets = listSafeZonePresets(1080, 1440, "3:4");
  assert.equal(presets.length, SAFE_ZONE_IDS.length);
  assert.ok(xhs34.subtitleMinMarginV > 200);
  assert.ok(xhs34.safeRect.width > 800 && xhs34.safeRect.height > 1000);
});

test("buildCoverSpecs builds xhs_3x4, wx_3x4, dy_9x16 specs and honors publish.pack.v1", () => {
  const props = {
    meta: {
      seriesTitle: "终端运维真相",
      seriesTagline: "为什么自动化半年回本",
      channelName: "效率实验室",
    },
    style: { id: "tech", motion: "standard" },
    scenes: [
      { id: "sc01", title: "每天300次重复请求", barTitle: "效率黑洞", tag: "实测", photo: "photos/server.jpg" },
    ],
  };
  const publish = {
    platforms: {
      xiaohongshu: { title: "600台电脑运维怎么省半个人" },
      wechat_channels: { title: "终端自动化半年回本实测" },
      douyin: { title: "运维团队每天少加2小时班" },
    },
  };
  const specs = buildCoverSpecs(props, publish);
  assert.equal(specs.length, 3);
  assert.deepEqual(
    specs.map((s) => [s.id, s.width, s.height]),
    [
      ["xhs_3x4", 1080, 1440],
      ["wx_3x4", 1080, 1440],
      ["dy_9x16", 1080, 1920],
    ],
  );
  assert.equal(specs[0].props.title, "600台电脑运维怎么省半个人");
  assert.equal(specs[1].props.title, "终端自动化半年回本实测");
  assert.equal(specs[2].props.title, "运维团队每天少加2小时班");
  assert.equal(specs[0].props.photo, "photos/server.jpg");
});

test("Remotion Root.tsx registers CoverImage Still and CoverImage.tsx integrates titleBreak & StyleContext", () => {
  const rootSrc = fs.readFileSync(path.join(ROOT, "remotion/src/Root.tsx"), "utf8");
  const coverSrc = fs.readFileSync(path.join(ROOT, "remotion/src/CoverImage.tsx"), "utf8");
  assert.match(rootSrc, /<Still[\s\S]*id="CoverImage"/);
  assert.match(coverSrc, /resolveStyle/);
  assert.match(coverSrc, /fitTitleBlock/);
  assert.match(coverSrc, /wx_3x4/);
});

test("03_timeline.mjs raises ASS subtitle MarginV for tri-platform safe zone compared to none", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-safezone-"));
  try {
    const scriptText = "第一句测试文案。\n第二句测试文案。\n";
    const scriptHash = crypto.createHash("sha1").update(scriptText.replace(/\s+/g, "")).digest("hex").slice(0, 16);
    fs.writeFileSync(path.join(tmp, "script.txt"), scriptText, "utf8");
    const slides = {
      meta: { scriptHash, seriesTitle: "测试" },
      slides: [
        { id: "s01", index: 0, title: "第一句", speech: "第一句测试文案。" },
        { id: "s02", index: 1, title: "第二句", speech: "第二句测试文案。" },
      ],
      scenes: [
        { id: "sc01", index: 0, layout: "list", role: "hook", variant: "bullet-stack", title: "开场", lineIds: ["s01", "s02"], lines: ["第一句测试文案。", "第二句测试文案。"], photoKey: "topic" },
      ],
    };
    const timeline = {
      provider: "edge",
      total: 4.0,
      items: [
        { id: "s01", index: 0, start: 0, end: 2.0, duration: 2.0, speech: "第一句测试文案。" },
        { id: "s02", index: 1, start: 2.0, end: 4.0, duration: 2.0, speech: "第二句测试文案。" },
      ],
    };
    fs.writeFileSync(path.join(tmp, "slides.json"), JSON.stringify(slides, null, 2), "utf8");
    fs.writeFileSync(path.join(tmp, "timeline.json"), JSON.stringify(timeline, null, 2), "utf8");
    fs.writeFileSync(path.join(tmp, "ui.json"), JSON.stringify({ aspectRatio: "9:16", styleId: "amber" }), "utf8");
    fs.writeFileSync(path.join(tmp, "layout.json"), JSON.stringify({ mode: "none" }), "utf8");

    const runNone = spawnSync(process.execPath, ["pipeline/03_timeline.mjs", "--safe-zone", "none", "--tag", "none"], {
      cwd: ROOT,
      env: { ...process.env, OD_OUTPUT_DIR: tmp },
      encoding: "utf8",
    });
    assert.equal(runNone.status, 0, runNone.stderr);

    const runTri = spawnSync(process.execPath, ["pipeline/03_timeline.mjs", "--safe-zone", "tri-platform", "--tag", "tri"], {
      cwd: ROOT,
      env: { ...process.env, OD_OUTPUT_DIR: tmp },
      encoding: "utf8",
    });
    assert.equal(runTri.status, 0, runTri.stderr);

    const assNone = fs.readFileSync(path.join(tmp, "subtitles.none.ass"), "utf8");
    const assTri = fs.readFileSync(path.join(tmp, "subtitles.tri.ass"), "utf8");
    const marginNone = Number(assNone.match(/Style: Default,[^,]+,\d+,[^,]*,[^,]*,[^,]*,[^,]*,-?\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,(\d+),(\d+),/)?.[2]);
    const marginTri = Number(assTri.match(/Style: Default,[^,]+,\d+,[^,]*,[^,]*,[^,]*,[^,]*,-?\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,\d+,(\d+),(\d+),/)?.[2]);
    assert.ok(marginTri > marginNone, `Expected tri-platform MarginV (${marginTri}) > none MarginV (${marginNone})`);
    const propsTri = JSON.parse(fs.readFileSync(path.join(tmp, "props.tri.json"), "utf8"));
    assert.equal(propsTri.meta.safeZone, "tri-platform");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
