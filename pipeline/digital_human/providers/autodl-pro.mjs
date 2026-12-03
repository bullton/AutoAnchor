import fs from "node:fs";
import path from "node:path";
import {
  computeFileSha256,
  planActiveAvatarSegments,
  probeVideoMeta,
  sliceAudioForSegments,
  stitchAvatarSegments,
} from "./base.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
}

function parseAutoDlResponse(data, endpoint) {
  if (!data || typeof data !== "object") throw new Error(`AutoDL 接口返回异常（${endpoint}）`);
  const code = String(data.code || "").trim();
  if (code && code !== "Success" && code !== "0" && code !== "200") {
    throw new Error(`AutoDL 错误（${endpoint}）：${data.msg || data.message || code}`);
  }
  return data.data !== undefined ? data.data : data;
}

export function createAutoDlClient({
  apiBase = "https://api.autodl.com",
  devToken = "",
  fetchImpl = globalThis.fetch,
} = {}) {
  const base = String(apiBase || "https://api.autodl.com").replace(/\/+$/, "");
  const token = String(devToken || "").trim();

  async function api(method, pathname, body = null, { timeoutMs = 30000 } = {}) {
    if (!token) throw new Error("缺少 AutoDL 开发者 Token（AUTODL_DEV_TOKEN 或 private.json autodl.devToken）");
    const res = await fetchImpl(`${base}${pathname}`, {
      method,
      headers: {
        Authorization: token,
        "Content-Type": "application/json",
      },
      ...(body !== null ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      if (!res.ok) throw new Error(`AutoDL HTTP ${res.status} (${pathname}): ${text.slice(0, 240)}`);
      throw new Error(`AutoDL 返回非 JSON (${pathname}): ${text.slice(0, 240)}`);
    }
    if (!res.ok) {
      throw new Error(`AutoDL HTTP ${res.status} (${pathname}): ${parsed?.msg || parsed?.message || text.slice(0, 200)}`);
    }
    return parseAutoDlResponse(parsed, pathname);
  }

  return {
    async getWalletBalance() {
      const data = await api("POST", "/api/v1/dev/wallet/balance", {});
      // AutoDL returns balance in milliyuan in `assets` or yuan in `balance`/`available_balance` depending on endpoint version
      if (Number.isFinite(Number(data?.available_balance))) {
        return { yuan: Number(data.available_balance), raw: data };
      }
      if (Number.isFinite(Number(data?.balance))) {
        return { yuan: Number(data.balance), raw: data };
      }
      if (Number.isFinite(Number(data?.assets))) {
        const assets = Number(data.assets);
        const yuan = Number.isInteger(assets) && assets >= 100 ? assets / 1000 : assets;
        return { yuan: Math.round(yuan * 1000) / 1000, raw: data };
      }
      return { yuan: 0, raw: data };
    },

    async queryGpuStock(dcList = ["westDC2", "westDC3"], { gpuNameSet = ["RTX 4090"], cudaFrom = 117, cudaTo = 128 } = {}) {
      const dcs = Array.isArray(dcList) && dcList.length ? dcList : ["westDC2"];
      const wantSet = new Set((gpuNameSet || []).map((s) => String(s).trim().toLowerCase()).filter(Boolean));
      const summary = [];
      for (const dc of dcs) {
        try {
          const data = await api("POST", "/api/v1/dev/machine/region/gpu_stock", {
            region_sign: dc,
            cuda_v_from: Number(cudaFrom) || 117,
            cuda_v_to: Number(cudaTo) || 128,
          });
          const rows = Array.isArray(data) ? data : Array.isArray(data?.list) ? data.list : [];
          for (const row of rows) {
            // Rows may be { "RTX 4090": { idle_gpu_num: 12 } } or { gpu_name: "RTX 4090", idle_gpu_num: 12 }
            if (row && typeof row === "object" && !row.gpu_name && !row.gpuName) {
              for (const [gpuName, info] of Object.entries(row)) {
                const idle = Number(info?.idle_gpu_num ?? info?.idle ?? info ?? 0) || 0;
                summary.push({ dc, gpuName, idleCount: idle });
              }
            } else if (row && typeof row === "object") {
              const gpuName = String(row.gpu_name || row.gpuName || "").trim();
              const idle = Number(row.idle_gpu_num ?? row.idle ?? row.count ?? 0) || 0;
              if (gpuName) summary.push({ dc, gpuName, idleCount: idle });
            }
          }
        } catch (err) {
          summary.push({ dc, gpuName: "", idleCount: 0, error: err?.message || String(err) });
        }
      }
      const match = summary.find(
        (item) => item.idleCount > 0 && (!wantSet.size || wantSet.has(item.gpuName.toLowerCase())),
      );
      return { selected: match || null, all: summary };
    },

    async createDeployment({
      name = "oral-video-heygem",
      dcList = ["westDC2", "westDC3"],
      imageUuid,
      gpuNameSet = ["RTX 4090"],
      cudaFrom = 117,
      cudaTo = 128,
      gpuNum = 1,
      maxPricePerHour = 3.5,
      reuseContainer = true,
      cmd = "python /app/autodl_heygem_worker.py --port 8383",
    }) {
      if (!imageUuid) throw new Error("缺少 AutoDL 私有镜像 UUID（autodl.imageUuid）");
      const priceTo = Math.round(Math.max(0.5, Number(maxPricePerHour) || 3.5) * 1000);
      const data = await api("POST", "/api/v1/dev/deployment", {
        name: String(name || "oral-video-heygem").slice(0, 64),
        deployment_type: "ReplicaSet",
        replica_num: 1,
        reuse_container: reuseContainer !== false,
        dc_list: dcList,
        container_template: {
          dc_list: dcList,
          gpu_name_set: gpuNameSet,
          cuda_v_from: Number(cudaFrom) || 117,
          cuda_v_to: Number(cudaTo) || 128,
          gpu_num: Number(gpuNum) || 1,
          price_from: 100,
          price_to: priceTo,
          image_uuid: imageUuid,
          cmd,
        },
      });
      const deploymentUuid = String(data?.deployment_uuid || data?.uuid || data || "").trim();
      if (!deploymentUuid) throw new Error("AutoDL 创建部署未返回 deployment_uuid");
      return { deploymentUuid, raw: data };
    },

    async listDeployments() {
      return api("POST", "/api/v1/dev/deployment/list", { page_index: 1, page_size: 20 });
    },

    async listDeploymentContainers(deploymentUuid) {
      const data = await api("POST", "/api/v1/dev/deployment/container/list", {
        deployment_uuid: deploymentUuid,
        page_index: 1,
        page_size: 10,
      });
      return Array.isArray(data?.list) ? data.list : Array.isArray(data) ? data : [];
    },

    async stopDeployment(deploymentUuid) {
      if (!deploymentUuid) return null;
      return api("PUT", "/api/v1/dev/deployment/operate", {
        deployment_uuid: deploymentUuid,
        operate: "stop",
      });
    },

    async deleteDeployment(deploymentUuid) {
      if (!deploymentUuid) return null;
      return api("DELETE", "/api/v1/dev/deployment", {
        deployment_uuid: deploymentUuid,
      });
    },
  };
}

function extractWorkerUrl(container, workerPort = 8383) {
  if (!container || typeof container !== "object") return "";
  const direct = String(
    container.service_url || container.worker_url || container.public_url || container.endpoint || "",
  ).trim();
  if (direct) return direct.replace(/\/+$/, "");
  const host = String(container.ssh_host || container.host || container.ip || "").trim();
  const port = Number(container.service_port || container.port || workerPort || 8383);
  if (host) return `http://${host}:${port}`;
  return "";
}

export function createAutoDlLeaseManager({
  leaseFile,
  client,
  fetchImpl = globalThis.fetch,
  log = console.log,
  pollMs = 3000,
  readyTimeoutMs = 300000,
} = {}) {
  let idleTimer = null;

  const clearIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  async function probeWorker(workerUrl) {
    if (!workerUrl) return false;
    try {
      const res = await fetchImpl(`${workerUrl.replace(/\/+$/, "")}/health`, {
        method: "GET",
        signal: AbortSignal.timeout(5000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  return {
    getStatus() {
      const lease = readJsonSafe(leaseFile, null);
      return lease && typeof lease === "object" ? lease : null;
    },

    async acquire(cfg = {}) {
      clearIdleTimer();
      const workerBaseUrl = String(cfg.workerBaseUrl || "").trim().replace(/\/+$/, "");
      if (workerBaseUrl) {
        const healthy = await probeWorker(workerBaseUrl);
        if (!healthy) throw new Error(`AutoDL Worker 不可达：${workerBaseUrl}/health`);
        const lease = {
          mode: "external-worker",
          workerUrl: workerBaseUrl,
          external: true,
          reused: true,
          acquiredAt: new Date().toISOString(),
        };
        if (leaseFile) writeJsonAtomic(leaseFile, lease);
        log(`[AutoDL] 复用已配置 Worker：${workerBaseUrl}`);
        return lease;
      }

      const existing = leaseFile ? readJsonSafe(leaseFile, null) : null;
      if (existing?.deploymentUuid && existing?.workerUrl) {
        const healthy = await probeWorker(existing.workerUrl);
        if (healthy) {
          const refreshed = { ...existing, reused: true, lastUsedAt: new Date().toISOString() };
          writeJsonAtomic(leaseFile, refreshed);
          log(`[AutoDL] 复用运行中弹性容器：${existing.deploymentUuid}`);
          return refreshed;
        }
      }

      if (!client) throw new Error("缺少 AutoDL Client");
      const minBalance = Number(cfg.minBalance ?? 5);
      const wallet = await client.getWalletBalance();
      log(`[AutoDL] 余额校验：¥${wallet.yuan.toFixed(2)}（要求 >= ¥${minBalance.toFixed(2)}）`);
      if (wallet.yuan < minBalance) {
        throw new Error(`AutoDL 账户余额不足（当前 ¥${wallet.yuan.toFixed(2)}，低于最低阈值 ¥${minBalance.toFixed(2)}）`);
      }

      const stock = await client.queryGpuStock(cfg.dcList, {
        gpuNameSet: cfg.gpuNameSet,
        cudaFrom: cfg.cudaFrom,
        cudaTo: cfg.cudaTo,
      });
      if (!stock.selected) {
        throw new Error(`AutoDL 所选可用区暂无空闲 GPU（${(cfg.gpuNameSet || []).join(", ")}）`);
      }
      log(`[AutoDL] GPU 库存匹配：${stock.selected.dc} · ${stock.selected.gpuName}（空闲 ${stock.selected.idleCount}）`);

      const created = await client.createDeployment({
        name: cfg.deploymentName || "oral-video-heygem",
        dcList: [stock.selected.dc, ...(cfg.dcList || []).filter((d) => d !== stock.selected.dc)],
        imageUuid: cfg.imageUuid,
        gpuNameSet: cfg.gpuNameSet,
        cudaFrom: cfg.cudaFrom,
        cudaTo: cfg.cudaTo,
        gpuNum: cfg.gpuNum,
        maxPricePerHour: cfg.maxPricePerHour,
        reuseContainer: cfg.reuseContainer,
        cmd: cfg.workerCmd,
      });
      log(`[AutoDL] 已拉起弹性容器部署：${created.deploymentUuid}`);

      const deadline = Date.now() + readyTimeoutMs;
      let workerUrl = "";
      while (Date.now() < deadline) {
        const containers = await client.listDeploymentContainers(created.deploymentUuid);
        const running = containers.find(
          (c) => String(c.status || "").toLowerCase() === "running" || extractWorkerUrl(c, cfg.workerPort),
        );
        const candidateUrl = extractWorkerUrl(running, cfg.workerPort);
        if (candidateUrl && (await probeWorker(candidateUrl))) {
          workerUrl = candidateUrl;
          break;
        }
        await sleep(pollMs);
      }
      if (!workerUrl) {
        await client.stopDeployment(created.deploymentUuid).catch(() => {});
        throw new Error(`AutoDL 弹性容器就绪超时（${created.deploymentUuid}），已自动执行 dep-stop 止损`);
      }

      const lease = {
        mode: "autodl-elastic",
        deploymentUuid: created.deploymentUuid,
        workerUrl,
        dc: stock.selected.dc,
        gpuName: stock.selected.gpuName,
        external: false,
        reused: false,
        acquiredAt: new Date().toISOString(),
        lastUsedAt: new Date().toISOString(),
      };
      if (leaseFile) writeJsonAtomic(leaseFile, lease);
      log(`[AutoDL] HeyGem Worker 就绪：${workerUrl}`);
      return lease;
    },

    async release({ keepWarm = false, idleTimeoutSec = 180 } = {}) {
      clearIdleTimer();
      const lease = leaseFile ? readJsonSafe(leaseFile, null) : null;
      if (!lease || lease.external || !lease.deploymentUuid) return { stopped: false };

      if (keepWarm && idleTimeoutSec > 0) {
        const next = { ...lease, lastUsedAt: new Date().toISOString(), status: "idle-warm" };
        writeJsonAtomic(leaseFile, next);
        idleTimer = setTimeout(() => {
          void this.stopNow().catch(() => {});
        }, idleTimeoutSec * 1000);
        if (typeof idleTimer.unref === "function") idleTimer.unref();
        log(`[AutoDL] 保留弹性容器热租约（${idleTimeoutSec}s 无新任务自动停费）`);
        return { stopped: false, keptWarm: true };
      }

      return this.stopNow();
    },

    async stopNow() {
      clearIdleTimer();
      const lease = leaseFile ? readJsonSafe(leaseFile, null) : null;
      if (!lease) return { stopped: false };
      if (!lease.external && lease.deploymentUuid && client) {
        await client.stopDeployment(lease.deploymentUuid);
        log(`[AutoDL] 已停止弹性部署（dep-stop）止损：${lease.deploymentUuid}`);
      }
      if (leaseFile && fs.existsSync(leaseFile)) {
        fs.rmSync(leaseFile, { force: true });
      }
      return { stopped: true, deploymentUuid: lease.deploymentUuid || "" };
    },
  };
}

export async function runHeyGemWorkerJob({
  workerUrl,
  referencePath,
  audioPath,
  variant = "closeup",
  maxSide = 1440,
  cropPct = "",
  sampleStrategy = "fingerprint-upload",
  referenceUrl = "",
  outVideoPath,
  fetchImpl = globalThis.fetch,
  pollIntervalMs = 2000,
  timeoutMs = 1800000,
  log = console.log,
}) {
  const base = String(workerUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("缺少 HeyGem Worker 地址");

  const refSha256 = computeFileSha256(referencePath);
  const audioSha256 = computeFileSha256(audioPath);
  let referenceReused = false;

  if (sampleStrategy !== "remote-url") {
    const headRes = await fetchImpl(`${base}/v1/assets/${refSha256}`, {
      method: "HEAD",
      signal: AbortSignal.timeout(15000),
    });
    if (headRes.ok) {
      referenceReused = true;
      log(`[AutoDL] 样片指纹命中缓存，跳过上传：${refSha256.slice(0, 12)}`);
    } else {
      log(`[AutoDL] 上传参考底片（${refSha256.slice(0, 12)}）…`);
      const buf = fs.readFileSync(referencePath);
      const putRes = await fetchImpl(`${base}/v1/assets/${refSha256}`, {
        method: "PUT",
        headers: { "Content-Type": "video/mp4" },
        body: buf,
        signal: AbortSignal.timeout(300000),
      });
      if (!putRes.ok) {
        throw new Error(`上传参考底片失败：HTTP ${putRes.status}`);
      }
    }
  }

  const audioHead = await fetchImpl(`${base}/v1/assets/${audioSha256}`, {
    method: "HEAD",
    signal: AbortSignal.timeout(15000),
  });
  if (!audioHead.ok) {
    const audioBuf = fs.readFileSync(audioPath);
    const putAudio = await fetchImpl(`${base}/v1/assets/${audioSha256}`, {
      method: "PUT",
      headers: { "Content-Type": "audio/wav" },
      body: audioBuf,
      signal: AbortSignal.timeout(120000),
    });
    if (!putAudio.ok) {
      throw new Error(`上传音频切片失败：HTTP ${putAudio.status}`);
    }
  }

  const submitRes = await fetchImpl(`${base}/v1/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      referenceSha256: refSha256,
      ...(sampleStrategy === "remote-url" && referenceUrl ? { referenceUrl } : {}),
      audioSha256,
      variant,
      maxSide: Number(maxSide) || 1440,
      ...(cropPct ? { cropPct } : {}),
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!submitRes.ok) {
    throw new Error(`提交 HeyGem 推理失败：HTTP ${submitRes.status}`);
  }
  const submitted = await submitRes.json();
  const jobId = String(submitted?.jobId || "").trim();
  if (!jobId) throw new Error("Worker 未返回 jobId");

  const deadline = Date.now() + timeoutMs;
  let lastProgress = -1;
  while (Date.now() < deadline) {
    const statusRes = await fetchImpl(`${base}/v1/jobs/${encodeURIComponent(jobId)}`, {
      method: "GET",
      signal: AbortSignal.timeout(15000),
    });
    if (!statusRes.ok) {
      throw new Error(`查询 HeyGem 进度失败：HTTP ${statusRes.status}`);
    }
    const st = await statusRes.json();
    const pct = Math.round((Number(st?.progress) || 0) * 100);
    if (pct !== lastProgress) {
      lastProgress = pct;
      log(`[AutoDL] HeyGem 推理进度 ${pct}% (${st.status})`);
    }
    if (st.status === "done") break;
    if (st.status === "error") {
      throw new Error(`HeyGem 推理失败：${st.error || "未知错误"}`);
    }
    await sleep(pollIntervalMs);
  }

  const dlRes = await fetchImpl(`${base}/v1/jobs/${encodeURIComponent(jobId)}/result`, {
    method: "GET",
    signal: AbortSignal.timeout(300000),
  });
  if (!dlRes.ok) {
    throw new Error(`下载 HeyGem 成片失败：HTTP ${dlRes.status}`);
  }
  const outBuf = Buffer.from(await dlRes.arrayBuffer());
  fs.mkdirSync(path.dirname(outVideoPath), { recursive: true });
  fs.writeFileSync(outVideoPath, outBuf);
  return { jobId, referenceSha256: refSha256, referenceReused, bytes: outBuf.length };
}

export async function runAutoDlProDigitalHuman({
  outRoot,
  reference,
  voice,
  variant = "closeup",
  maxSide = 1440,
  cropPct = "",
  timeoutMin = 120,
  segmentMode = "full",
  keepLease = false,
  autodl = {},
  ffmpegBin = "ffmpeg",
  ffprobeBin = "ffprobe",
  leaseFile = "",
  fetchImpl = globalThis.fetch,
  log = console.log,
}) {
  const tokenEnv = String(autodl.tokenEnv || "AUTODL_DEV_TOKEN").trim();
  const devToken = String(autodl.devToken || process.env[tokenEnv] || "").trim();
  const resolvedLeaseFile = leaseFile || path.join(path.dirname(outRoot), ".autodl-lease.json");
  const client = createAutoDlClient({ apiBase: autodl.apiBase, devToken, fetchImpl });
  const leaseManager = createAutoDlLeaseManager({
    leaseFile: resolvedLeaseFile,
    client,
    fetchImpl,
    log,
  });

  const timeline = readJsonSafe(path.join(outRoot, "timeline.json"), { total: 0, items: [] });
  const slidesPayload = readJsonSafe(path.join(outRoot, "slides.json"), { scenes: [] });
  const segPlan = planActiveAvatarSegments(slidesPayload.scenes, timeline, { segmentMode });

  const dest = path.join(outRoot, "avatar.mp4");
  const manifestFile = path.join(outRoot, "digital-human.json");
  const workDir = path.join(outRoot, "digital-human", "autodl-pro");
  fs.mkdirSync(workDir, { recursive: true });

  if (!segPlan.segments.length) {
    log("[AutoDL] 所有幕均为 hidden 纯动画，跳过推理并生成占位底片");
    stitchAvatarSegments(ffmpegBin, ffprobeBin, [], [], segPlan.totalSeconds, dest, { workDir });
    const size = probeVideoMeta(ffprobeBin, dest);
    const manifest = {
      version: 1,
      provider: "autodl-pro",
      engine: "heygem",
      reference,
      voice,
      variant,
      segmentMode: segPlan.mode,
      segments: [],
      savedRatio: segPlan.savedRatio,
      video: dest,
      width: size.width,
      height: size.height,
      aspect: size.aspect,
      duration: size.duration,
      createdAt: new Date().toISOString(),
    };
    writeJsonAtomic(manifestFile, manifest);
    return manifest;
  }

  const lease = await leaseManager.acquire(autodl);
  let lastMeta = null;
  try {
    const sliced = segPlan.mode === "active-scenes"
      ? sliceAudioForSegments(ffmpegBin, voice, segPlan.segments, workDir)
      : [{ ...segPlan.segments[0], audioPath: voice }];

    const segmentClips = [];
    for (const seg of sliced) {
      const clipOut = segPlan.mode === "active-scenes" ? path.join(workDir, `${seg.id}.mp4`) : dest;
      lastMeta = await runHeyGemWorkerJob({
        workerUrl: lease.workerUrl,
        referencePath: reference,
        audioPath: seg.audioPath,
        variant,
        maxSide,
        cropPct,
        sampleStrategy: autodl.sampleStrategy || "fingerprint-upload",
        referenceUrl: autodl.referenceUrl || "",
        outVideoPath: clipOut,
        fetchImpl,
        timeoutMs: Math.max(10, Number(timeoutMin) || 120) * 60 * 1000,
        log,
      });
      segmentClips.push(clipOut);
    }

    if (segPlan.mode === "active-scenes") {
      log(`[AutoDL] 重点幕按需推理完成，节省算力 ${(segPlan.savedRatio * 100).toFixed(0)}%，正在拼接等长轨…`);
      stitchAvatarSegments(ffmpegBin, ffprobeBin, segmentClips, segPlan.segments, segPlan.totalSeconds, dest, { workDir });
    }
  } finally {
    await leaseManager.release({
      keepWarm: keepLease,
      idleTimeoutSec: Number(autodl.idleTimeoutSec ?? 180),
    });
  }

  const size = probeVideoMeta(ffprobeBin, dest);
  const manifest = {
    version: 1,
    provider: "autodl-pro",
    engine: "heygem",
    reference,
    referenceSha256: lastMeta?.referenceSha256 || "",
    referenceReused: Boolean(lastMeta?.referenceReused),
    voice,
    variant,
    segmentMode: segPlan.mode,
    segments: segPlan.segments,
    savedRatio: segPlan.savedRatio,
    deploymentUuid: lease.deploymentUuid || "",
    dc: lease.dc || "",
    gpuName: lease.gpuName || "",
    video: dest,
    width: size.width,
    height: size.height,
    aspect: size.aspect,
    duration: size.duration,
    createdAt: new Date().toISOString(),
  };
  writeJsonAtomic(manifestFile, manifest);
  log(`数字人完成：autodl-pro (HeyGem) · ${variant} · ${size.width}x${size.height} · ${size.duration}s`);
  log(`数字人成片：${dest}`);
  return manifest;
}
