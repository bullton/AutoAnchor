import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ROLES, VARIANT_LAYOUT } from "../pipeline/plan.mjs";
import { createEpisode } from "../pipeline/episodes.mjs";
import { buildCoverSpecs } from "../pipeline/04b_cover.mjs";
import { buildPublishPack } from "../pipeline/05b_publish_pack.mjs";
import { evaluateQaReport } from "../pipeline/qa-checks.mjs";
import { applyQaActionToEpisode, buildQaActionFromReport } from "../pipeline/qa-repair.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GOLDEN_DIR = path.join(ROOT, "tests", "fixtures", "golden-scripts");

function runNodeScript(relScript, args, env) {
  const res = spawnSync(process.execPath, [path.join(ROOT, relScript), ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
    windowsHide: true,
    timeout: 60000,
  });
  assert.equal(res.status, 0, `${relScript} failed (${res.status}):\n${res.stderr || res.stdout}`);
  return res;
}

const GOLDEN_CASES = [
  { file: "01-tech-data.txt", title: "制造业数字化产线实战", tagline: "交付周期减半的三步闭环" },
  { file: "02-story-list.txt", title: "口播爆款完播率密码", tagline: "前三秒留人的三条铁律" },
];

for (const item of GOLDEN_CASES) {
  test(`golden regression: ${item.file} completes offline dual-master + cover + pack + QA repair loop`, (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-golden-"));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const epBaseDir = path.join(tmp, "episodes");
    const scriptText = fs.readFileSync(path.join(GOLDEN_DIR, item.file), "utf8");
    const created = createEpisode({
      channelId: "default",
      episodeId: `golden-${item.file.replace(/[^a-z0-9]/gi, "-").toLowerCase()}`,
      script: scriptText,
      title: item.title,
      tagline: item.tagline,
      dir: epBaseDir,
    });

    const epDir = created.paths.root;
    const artDir = created.paths.artifactsDir;
    const delivDir = created.paths.deliverablesDir;
    fs.writeFileSync(path.join(artDir, "ui.json"), JSON.stringify({ styleId: "amber", safeZone: "tri-platform" }, null, 2), "utf8");
    fs.writeFileSync(path.join(artDir, "layout.json"), JSON.stringify({ mode: "none", avoid: true }, null, 2), "utf8");
    const env = {
      OD_RUNTIME_MODE: "agent",
      OD_SKIP_PHOTO_FETCH: "1",
      OD_EPISODES_DIR: epBaseDir,
      OD_EPISODE_DIR: epDir,
      OD_OUTPUT_DIR: artDir,
    };

    // 1. Storyboard generation (offline heuristic in agent mode)
    runNodeScript(
      "pipeline/01_storyboard.mjs",
      ["--script", created.paths.scriptFile, "--series-title", item.title, "--series-tagline", item.tagline],
      env,
    );
    const slides = JSON.parse(fs.readFileSync(path.join(artDir, "slides.json"), "utf8"));
    assert.equal(slides.meta.scriptHash, created.episode.scriptHash);
    assert.equal(slides.slides.length, created.sentences.length);
    assert.ok(slides.scenes.length >= 4 && slides.scenes.length <= 9);
    for (const sc of slides.scenes) {
      assert.ok(ROLES[sc.role], `Invalid role ${sc.role}`);
      assert.ok(VARIANT_LAYOUT[sc.variant], `Invalid variant ${sc.variant}`);
    }

    // 2. Preview props generation
    runNodeScript("pipeline/01b_preview_props.mjs", [], env);
    const previewProps = JSON.parse(fs.readFileSync(path.join(artDir, "props.json"), "utf8"));
    assert.equal(previewProps.scenes.length, slides.scenes.length);

    // 3. Deterministic timeline + Dual-Master 03_timeline (9:16 + 3:4)
    let cursor = 0.25;
    const timelineItems = slides.slides.map((s) => {
      const dur = Math.max(1.8, Math.min(6.5, s.speech.length * 0.22));
      const start = Number(cursor.toFixed(3));
      const end = Number((cursor + dur).toFixed(3));
      cursor = end + 0.25;
      return { id: s.id, speech: s.speech, start, end };
    });
    fs.writeFileSync(
      path.join(artDir, "timeline.json"),
      JSON.stringify({ provider: "golden-mock", total: Number(cursor.toFixed(3)), items: timelineItems }, null, 2),
      "utf8",
    );

    runNodeScript(
      "pipeline/03_timeline.mjs",
      ["--aspect", "9:16", "--tag", "9x16", "--safe-zone", "tri-platform"],
      env,
    );
    runNodeScript(
      "pipeline/03_timeline.mjs",
      ["--aspect", "3:4", "--tag", "3x4", "--safe-zone", "xiaohongshu"],
      env,
    );

    const props916 = JSON.parse(fs.readFileSync(path.join(artDir, "props.9x16.json"), "utf8"));
    const props34 = JSON.parse(fs.readFileSync(path.join(artDir, "props.3x4.json"), "utf8"));
    assert.equal(props916.meta.width, 1080);
    assert.equal(props916.meta.height, 1920);
    assert.equal(props916.meta.safeZone, "tri-platform");
    assert.ok(props916.meta.subtitlePlacement.marginV >= 400);
    assert.equal(props34.meta.width, 1080);
    assert.equal(props34.meta.height, 1440);
    assert.equal(props34.meta.safeZone, "xiaohongshu");
    assert.ok(fs.existsSync(path.join(artDir, "subtitles.9x16.ass")));
    assert.ok(fs.existsSync(path.join(artDir, "subtitles.3x4.srt")));

    // 4. Cover specs + Publish pack generation
    const covers = buildCoverSpecs(props916, null);
    assert.deepEqual(
      covers.map((c) => c.id),
      ["xhs_3x4", "wx_3x4", "dy_9x16"],
    );
    const manifest = buildPublishPack({
      artifactsDir: artDir,
      episodeDir: epDir,
      outDir: delivDir,
      targets: ["9:16", "3:4"],
    });
    assert.ok(fs.existsSync(path.join(delivDir, "xiaohongshu.txt")));
    assert.ok(fs.existsSync(path.join(delivDir, "wechat_channels.txt")));
    assert.ok(fs.existsSync(path.join(delivDir, "douyin.txt")));
    assert.ok(fs.existsSync(path.join(delivDir, "manifest.json")));
    assert.equal(manifest.version, "deliverables.v1");

    // 5. Evaluate QA + Repair Hints -> CP6 qa.action.v1 apply loop
    const qaReport = evaluateQaReport({
      videoPath: path.join(artDir, "video_9x16.mp4"),
      probe: {
        duration: cursor,
        sizeBytes: 512000,
        video: { codec: "h264", width: 1080, height: 1920, fps: 30, duration: cursor },
        audio: { codec: "aac", duration: cursor - 0.02 },
      },
      blackIntervals: [],
      loudness: { input_i: "-16.0", input_tp: "-1.5" },
      contactSheet: { ok: true, path: path.join(artDir, "qa-contact-sheet.9x16.jpg"), size: 10240 },
      props: props916,
    });
    assert.ok(Array.isArray(qaReport.repairHints));
    assert.ok(qaReport.checks.some((c) => c.id === "safe-zone" && c.status === "pass"));
    assert.ok(qaReport.checks.some((c) => c.id === "scene-pacing"));

    const qaAction = buildQaActionFromReport(qaReport, { runId: "golden-run-1" });
    const prevEnvDir = process.env.OD_EPISODES_DIR;
    process.env.OD_EPISODES_DIR = epBaseDir;
    try {
      const repairRes = applyQaActionToEpisode(created.episode.id, qaAction, {
        channelId: "default",
        dir: epBaseDir,
      });
      assert.equal(repairRes.ok, true);
      assert.equal(repairRes.episode.status, "planned");
      assert.ok(fs.existsSync(path.join(epDir, "contracts", "qa.action.json")));
    } finally {
      if (prevEnvDir === undefined) delete process.env.OD_EPISODES_DIR;
      else process.env.OD_EPISODES_DIR = prevEnvDir;
    }
  });
}
