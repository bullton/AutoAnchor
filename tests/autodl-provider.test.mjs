import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { paths } from "../pipeline/config.mjs";
import { maskedPrivate, setupState, writePrivate } from "../pipeline/private.mjs";
import {
  computeFileSha256,
  planActiveAvatarSegments,
  probeVideoMeta,
  resolveDigitalHumanProvider,
  sliceAudioForSegments,
  stitchAvatarSegments,
} from "../pipeline/digital_human/providers/base.mjs";
import {
  createAutoDlClient,
  createAutoDlLeaseManager,
  runHeyGemWorkerJob,
} from "../pipeline/digital_human/providers/autodl-pro.mjs";

test("maskedPrivate and setupState mask autodl.devToken and expose hasDevToken", () => {
  const prevCfg = process.env.OD_PRIVATE_CONFIG;
  const prevTok = process.env.AUTODL_DEV_TOKEN;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-autodl-mask-"));
  try {
    process.env.OD_PRIVATE_CONFIG = path.join(tmp, "private.json");
    delete process.env.AUTODL_DEV_TOKEN;
    writePrivate({
      autodl: {
        devToken: "secret-autodl-token-123",
        imageUuid: "img-abc",
      },
    });
    const masked = maskedPrivate();
    assert.equal(masked.autodl.devToken, "");
    assert.equal(masked.autodl.hasDevToken, true);

    const setup = setupState();
    assert.equal(setup.autodl.devToken, "");
    assert.equal(setup.autodl.hasDevToken, true);
    assert.equal(resolveDigitalHumanProvider("auto", masked), "kaggle-latentsync");
    assert.equal(
      resolveDigitalHumanProvider("auto", { autodl: { devToken: "secret-autodl-token-123" } }),
      "autodl-pro",
    );
  } finally {
    if (prevCfg === undefined) delete process.env.OD_PRIVATE_CONFIG;
    else process.env.OD_PRIVATE_CONFIG = prevCfg;
    if (prevTok === undefined) delete process.env.AUTODL_DEV_TOKEN;
    else process.env.AUTODL_DEV_TOKEN = prevTok;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("createAutoDlClient checks wallet, queries multi-DC GPU stock, creates and stops deployment", async () => {
  const calls = [];
  const fakeFetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method, auth: opts.headers?.Authorization, body: opts.body ? JSON.parse(opts.body) : null });
    if (url.endsWith("/api/v1/dev/wallet/balance")) {
      return new Response(JSON.stringify({ code: "Success", data: { assets: 25500 } }), { status: 200 });
    }
    if (url.endsWith("/api/v1/dev/machine/region/gpu_stock")) {
      const dc = JSON.parse(opts.body).region_sign;
      const stock = dc === "westDC2" ? [{ "RTX 4090": { idle_gpu_num: 0 } }] : [{ "RTX 4090": { idle_gpu_num: 4 } }];
      return new Response(JSON.stringify({ code: "Success", data: stock }), { status: 200 });
    }
    if (url.endsWith("/api/v1/dev/deployment")) {
      return new Response(JSON.stringify({ code: "Success", data: { deployment_uuid: "dep-9988" } }), { status: 200 });
    }
    if (url.endsWith("/api/v1/dev/deployment/operate")) {
      return new Response(JSON.stringify({ code: "Success", data: {} }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };

  const client = createAutoDlClient({ devToken: "tok-test", fetchImpl: fakeFetch });
  const wallet = await client.getWalletBalance();
  assert.equal(wallet.yuan, 25.5);

  const stock = await client.queryGpuStock(["westDC2", "westDC3"], { gpuNameSet: ["RTX 4090"] });
  assert.equal(stock.selected.dc, "westDC3");
  assert.equal(stock.selected.idleCount, 4);

  const dep = await client.createDeployment({ imageUuid: "img-123", dcList: ["westDC3"] });
  assert.equal(dep.deploymentUuid, "dep-9988");
  await client.stopDeployment(dep.deploymentUuid);
  assert.ok(calls.every((c) => c.auth === "tok-test"));
  assert.equal(calls[calls.length - 1].body.operate, "stop");
});

test("createAutoDlLeaseManager acquires, reuses warm deployment across jobs, and stops on release", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-autodl-lease-"));
  const leaseFile = path.join(tmp, ".autodl-lease.json");
  let depCreateCount = 0;
  let depStopCount = 0;

  const fakeClient = {
    async getWalletBalance() {
      return { yuan: 50 };
    },
    async queryGpuStock() {
      return { selected: { dc: "westDC3", gpuName: "RTX 4090", idleCount: 2 }, all: [] };
    },
    async createDeployment() {
      depCreateCount += 1;
      return { deploymentUuid: `dep-${depCreateCount}` };
    },
    async listDeploymentContainers() {
      return [{ status: "running", service_url: "http://127.0.0.1:18383" }];
    },
    async stopDeployment() {
      depStopCount += 1;
    },
  };
  const fakeFetch = async (url) => {
    if (url.endsWith("/health")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
    return new Response("{}", { status: 404 });
  };

  try {
    const mgr = createAutoDlLeaseManager({ leaseFile, client: fakeClient, fetchImpl: fakeFetch, pollMs: 10, log: () => {} });
    const l1 = await mgr.acquire({ imageUuid: "img-1", minBalance: 5, dcList: ["westDC3"], gpuNameSet: ["RTX 4090"] });
    assert.equal(l1.deploymentUuid, "dep-1");
    assert.equal(l1.reused, false);
    assert.equal(depCreateCount, 1);

    // Second acquire reuses existing warm deployment without calling dep-create
    const l2 = await mgr.acquire({ imageUuid: "img-1", minBalance: 5 });
    assert.equal(l2.deploymentUuid, "dep-1");
    assert.equal(l2.reused, true);
    assert.equal(depCreateCount, 1);

    await mgr.release({ keepWarm: false });
    assert.equal(depStopCount, 1);
    assert.equal(fs.existsSync(leaseFile), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("runHeyGemWorkerJob skips PUT upload on fingerprint cache hit and uploads on miss", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-heygem-job-"));
  try {
    const refPath = path.join(tmp, "ref.mp4");
    const audioPath = path.join(tmp, "audio.wav");
    const outPath = path.join(tmp, "out.mp4");
    fs.writeFileSync(refPath, Buffer.from("fake-ref-video-bytes"));
    fs.writeFileSync(audioPath, Buffer.from("fake-wav-bytes"));
    const refSha = computeFileSha256(refPath);

    let refPutCount = 0;
    let refHit = false;
    const fakeFetch = async (url, opts = {}) => {
      if (url.endsWith(`/v1/assets/${refSha}`) && opts.method === "HEAD") {
        return new Response("", { status: refHit ? 200 : 404 });
      }
      if (url.endsWith(`/v1/assets/${refSha}`) && opts.method === "PUT") {
        refPutCount += 1;
        refHit = true;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/v1/assets/") && opts.method === "HEAD") {
        return new Response("", { status: 404 });
      }
      if (url.includes("/v1/assets/") && opts.method === "PUT") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith("/v1/jobs") && opts.method === "POST") {
        return new Response(JSON.stringify({ jobId: "job-1" }), { status: 202 });
      }
      if (url.endsWith("/v1/jobs/job-1") && opts.method === "GET") {
        return new Response(JSON.stringify({ jobId: "job-1", status: "done", progress: 1 }), { status: 200 });
      }
      if (url.endsWith("/v1/jobs/job-1/result") && opts.method === "GET") {
        return new Response(Buffer.from("rendered-mp4-data"), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    const res1 = await runHeyGemWorkerJob({
      workerUrl: "http://worker.local:8383",
      referencePath: refPath,
      audioPath,
      outVideoPath: outPath,
      fetchImpl: fakeFetch,
      pollIntervalMs: 5,
      log: () => {},
    });
    assert.equal(res1.referenceReused, false);
    assert.equal(refPutCount, 1);
    assert.equal(fs.readFileSync(outPath, "utf8"), "rendered-mp4-data");

    const res2 = await runHeyGemWorkerJob({
      workerUrl: "http://worker.local:8383",
      referencePath: refPath,
      audioPath,
      outVideoPath: outPath,
      fetchImpl: fakeFetch,
      pollIntervalMs: 5,
      log: () => {},
    });
    assert.equal(res2.referenceReused, true);
    assert.equal(refPutCount, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("planActiveAvatarSegments skips hidden scenes and FFmpeg slice+stitch preserves total duration", () => {
  const ffmpegBin = paths.ffmpeg || "ffmpeg";
  const ffprobeBin = paths.ffprobe || "ffprobe";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-active-seg-"));
  try {
    const scenes = [
      { id: "sc01", audioStart: 0.0, audioEnd: 1.5, avatar: { preset: "hero-full" } },
      { id: "sc02", audioStart: 1.5, audioEnd: 4.5, avatar: { preset: "hidden" } },
      { id: "sc03", audioStart: 4.5, audioEnd: 6.0, avatar: { preset: "corner-pip" } },
    ];
    const timeline = { total: 6.0, items: [] };
    const plan = planActiveAvatarSegments(scenes, timeline, { segmentMode: "active-scenes", paddingSec: 0, mergeGapSec: 0.3 });
    assert.equal(plan.mode, "active-scenes");
    assert.equal(plan.segments.length, 2);
    assert.ok(plan.savedRatio >= 0.45, `Expected savedRatio >= 0.45, got ${plan.savedRatio}`);

    const voicePath = path.join(tmp, "voice.wav");
    const mkVoice = spawnSync(
      ffmpegBin,
      ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=24000:duration=6.0", "-ac", "1", "-c:a", "pcm_s16le", voicePath],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(mkVoice.status, 0, mkVoice.stderr);

    const sliced = sliceAudioForSegments(ffmpegBin, voicePath, plan.segments, tmp);
    assert.equal(sliced.length, 2);
    assert.ok(fs.existsSync(sliced[0].audioPath));

    const clip0 = path.join(tmp, "clip0.mp4");
    const clip1 = path.join(tmp, "clip1.mp4");
    for (const [idx, cPath] of [[0, clip0], [1, clip1]]) {
      const dur = plan.segments[idx].endSec - plan.segments[idx].startSec;
      const mkClip = spawnSync(
        ffmpegBin,
        ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `color=c=0x223344:s=360x640:r=30:d=${dur}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", cPath],
        { encoding: "utf8", windowsHide: true },
      );
      assert.equal(mkClip.status, 0, mkClip.stderr);
    }

    const stitchedOut = path.join(tmp, "avatar.mp4");
    stitchAvatarSegments(ffmpegBin, ffprobeBin, [clip0, clip1], plan.segments, 6.0, stitchedOut, {
      width: 360,
      height: 640,
      fps: 30,
      workDir: tmp,
    });
    const meta = probeVideoMeta(ffprobeBin, stitchedOut);
    assert.equal(meta.width, 360);
    assert.equal(meta.height, 640);
    assert.ok(Math.abs(meta.duration - 6.0) < 0.25, `Expected stitched duration ~6.0s, got ${meta.duration}s`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
