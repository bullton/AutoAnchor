import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_CHANNEL,
  deleteChannel,
  getChannel,
  listChannels,
  normalizeChannel,
  saveChannel,
  validateChannelSafety,
} from "../pipeline/channels.mjs";
import {
  createEpisode,
  deleteEpisode,
  getEpisode,
  hashScriptText,
  listEpisodes,
  resolveEpisodeReview,
  saveEpisodeReview,
  syncEpisodeDeliverables,
  updateEpisode,
} from "../pipeline/episodes.mjs";
import { maskedPrivate, resolveRuntimeMode, runtimeState, setupState, writePrivate } from "../pipeline/private.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("runtime mode precedence: env OD_RUNTIME_MODE overrides private.json and agent mode skips AI key check", () => {
  const prevCfg = process.env.OD_PRIVATE_CONFIG;
  const prevMode = process.env.OD_RUNTIME_MODE;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-runtime-"));
  const privFile = path.join(tmp, "private.json");
  try {
    process.env.OD_PRIVATE_CONFIG = privFile;
    delete process.env.OD_RUNTIME_MODE;

    // Fresh/missing private.json defaults to "agent" mode
    assert.equal(resolveRuntimeMode(), "agent");
    assert.equal(runtimeState().mode, "agent");

    writePrivate({ setupCompleted: true, runtime: { mode: "standalone", defaultChannel: "default" } });
    assert.equal(resolveRuntimeMode(), "standalone");
    assert.equal(runtimeState().source, "config");

    writePrivate({ runtime: { mode: "agent", defaultChannel: "finance" } });
    assert.equal(resolveRuntimeMode(), "agent");
    assert.equal(runtimeState().defaultChannel, "finance");

    process.env.OD_RUNTIME_MODE = "standalone";
    assert.equal(resolveRuntimeMode(), "standalone");
    assert.equal(runtimeState().lockedByEnv, true);

    process.env.OD_RUNTIME_MODE = "agent";
    const setup = setupState();
    assert.equal(setup.runtime.mode, "agent");
    const aiCheck = setup.checks.find((c) => c.key === "ai");
    assert.equal(aiCheck.ok, true);
    assert.match(aiCheck.text, /Agent/);
    assert.equal(maskedPrivate().runtime.mode, "agent");
  } finally {
    if (prevCfg === undefined) delete process.env.OD_PRIVATE_CONFIG;
    else process.env.OD_PRIVATE_CONFIG = prevCfg;
    if (prevMode === undefined) delete process.env.OD_RUNTIME_MODE;
    else process.env.OD_RUNTIME_MODE = prevMode;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("channels: CRUD, normalization, safety validation (rejects secrets & absolute paths), and default delete guard", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-channels-"));
  try {
    // Always provides fallback default channel even in empty dir
    const initial = listChannels({ dir });
    assert.equal(initial.length, 1);
    assert.equal(initial[0].id, "default");
    assert.deepEqual(normalizeChannel(DEFAULT_CHANNEL).targets, ["9:16"]);

    // Rejects secrets and absolute paths
    assert.equal(validateChannelSafety({ id: "bad", apiKey: "sk-123" }).ok, false);
    assert.equal(validateChannelSafety({ id: "bad", voiceProfile: { voice: "C:\\secret\\voice.wav" } }).ok, false);
    assert.equal(validateChannelSafety({ id: "bad", voiceProfile: { voice: "/Users/me/voice.wav" } }).ok, false);
    assert.throws(() => saveChannel({ id: "bad", token: "secret-abc" }, { dir }), /禁止包含密钥/);
    assert.throws(() => saveChannel({ id: "bad", digitalHuman: { reference: "D:\\avatar\\a.mp4" } }, { dir }), /禁止包含本机绝对路径/);

    // Save valid channel
    const saved = saveChannel(
      {
        id: "tech-daily",
        name: "科技日报",
        styleId: "tech",
        aspectRatio: "3:4",
        targets: ["9:16", "3:4"],
        voiceProfile: { provider: "edge", gapSeconds: 0.22 },
        promptRules: { storyboard: "每幕标题不超过14字" },
      },
      { dir },
    );
    assert.equal(saved.id, "tech-daily");
    assert.equal(saved.aspectRatio, "3:4");
    assert.deepEqual(saved.targets, ["9:16", "3:4"]);

    const loaded = getChannel("tech-daily", { dir });
    assert.equal(loaded.name, "科技日报");
    assert.equal(loaded.promptRules.storyboard, "每幕标题不超过14字");
    assert.equal(listChannels({ dir }).length, 2);

    assert.throws(() => deleteChannel("default", { dir }), /不能删除/);
    deleteChannel("tech-daily", { dir });
    assert.equal(getChannel("tech-daily", { dir }), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("episodes: create, list, update, review workflow, and deliverables packaging", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-episodes-"));
  const chDir = path.join(tmp, "channels");
  const epDir = path.join(tmp, "episodes");
  const extWs = path.join(tmp, "external-ws");
  try {
    saveChannel({ id: "finance", name: "财经频道" }, { dir: chDir });
    assert.throws(
      () =>
        createEpisode({
          channelId: "finance",
          episodeId: "ep-bad-ws",
          script: "测试禁止将根目录设成外部工作区。",
          workspaceDir: path.join(ROOT, "output"),
          dir: epDir,
          channelsDir: chDir,
        }),
      /不能位于程序根目录内/,
    );
    const created = createEpisode(
      {
        channelId: "finance",
        episodeId: "ep-test-01",
        script: "第一句开场白。\n第二句核心数据增长30%。\n第三句总结行动。",
        title: "财经测试标题\\n第二行",
        tagline: "一句话副标题",
        workspaceDir: extWs,
        dir: epDir,
        channelsDir: chDir,
      },
    );
    assert.equal(created.episode.id, "ep-test-01");
    assert.equal(created.episode.title, "财经测试标题\n第二行");
    assert.equal(created.episode.workspaceDir, extWs);
    assert.equal(created.episode.channelId, "finance");
    assert.equal(created.episode.status, "draft");
    assert.equal(created.sentences.length, 3);
    assert.equal(created.episode.scriptHash, hashScriptText("第一句开场白。\n第二句核心数据增长30%。\n第三句总结行动。"));
    assert.ok(fs.existsSync(created.paths.contractsDir));
    assert.ok(fs.existsSync(created.paths.artifactsDir));
    assert.ok(fs.existsSync(created.paths.deliverablesDir));

    const updated = updateEpisode("ep-test-01", { status: "qa_review", latestRunId: "run-1" }, { dir: epDir });
    assert.equal(updated.status, "qa_review");

    // Simulate artifacts + publish contract
    fs.writeFileSync(path.join(created.paths.artifactsDir, "final.mp4"), "fake-mp4", "utf8");
    fs.writeFileSync(path.join(created.paths.artifactsDir, "subtitles.srt"), "1\n00:00:00,000 --> 00:00:01,000\nHi\n", "utf8");
    fs.writeFileSync(path.join(created.paths.artifactsDir, "qa-report.json"), "{\"status\":\"pass\"}", "utf8");
    fs.writeFileSync(path.join(created.paths.artifactsDir, "cover-frame0.jpg"), "fake-cover", "utf8");
    fs.writeFileSync(path.join(created.paths.contractsDir, "publish.json"), "{\"version\":\"publish.pack.v1\"}", "utf8");

    const copied = syncEpisodeDeliverables("ep-test-01", { dir: epDir });
    assert.deepEqual(copied, ["final.mp4", "subtitles.srt", "qa-report.json", "cover-frame0.jpg", "publish.json"]);
    for (const fileName of copied) {
      assert.ok(fs.existsSync(path.join(extWs, "deliverables", fileName)), `Expected mirrored ${fileName}`);
    }

    // Reject moves back to planned, then resolveEpisodeReview clears pending flag
    const rejected = saveEpisodeReview(
      "ep-test-01",
      {
        decision: "reject",
        summary: "第2幕字体偏小",
        sceneComments: [{ sceneId: "sc02", reason: "标题换两行", severity: "blocker" }],
      },
      { dir: epDir },
    );
    assert.equal(rejected.episode.status, "planned");
    assert.equal(listEpisodes({ dir: epDir })[0].reviewPending, true);

    const resolved = resolveEpisodeReview("ep-test-01", { dir: epDir, note: "已重渲修复" });
    assert.equal(resolved.resolved, true);
    assert.equal(listEpisodes({ dir: epDir })[0].reviewPending, false);

    const approved = saveEpisodeReview("ep-test-01", { decision: "approve", summary: "通过" }, { dir: epDir });
    assert.equal(approved.episode.status, "ready");

    const detail = getEpisode("ep-test-01", { dir: epDir });
    assert.equal(detail.deliverables.length, 5);
    assert.equal(detail.review.decision, "approve");

    deleteEpisode("ep-test-01", { dir: epDir });
    assert.equal(listEpisodes({ dir: epDir }).length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("pipeline/config.mjs honors OD_EPISODE_DIR for isolated artifacts and script paths", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-epcfg-"));
  const epRoot = path.join(tmp, "ep-01");
  try {
    fs.mkdirSync(path.join(epRoot, "artifacts"), { recursive: true });
    fs.writeFileSync(path.join(epRoot, "script.txt"), "隔离测试文案。\n", "utf8");
    fs.writeFileSync(
      path.join(epRoot, "artifacts", "ui.json"),
      JSON.stringify({ aspectRatio: "16:9", photoOrientation: "landscape", avoidTextPhotos: false }),
      "utf8",
    );
    const res = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import { files, paths, readVideoSpec } from './pipeline/config.mjs'; console.log(JSON.stringify({ files, paths, spec: readVideoSpec() }));",
      ],
      {
        cwd: ROOT,
        env: { ...process.env, OD_EPISODE_DIR: epRoot },
        encoding: "utf8",
      },
    );
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout.trim());
    assert.equal(parsed.paths.output, path.join(epRoot, "artifacts"));
    assert.equal(parsed.files.script, path.join(epRoot, "script.txt"));
    assert.equal(parsed.spec.aspectRatio, "16:9");
    assert.equal(parsed.spec.effectiveOrientation, "landscape");
    assert.equal(parsed.spec.avoidTextPhotos, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
