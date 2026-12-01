import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { OUTPUT_DIR } from "../context.mjs";

export const LOCK_FILE_DEFAULT = path.join(OUTPUT_DIR, ".server.lock");
const QUEUE_FILE_DEFAULT = path.join(OUTPUT_DIR, "queue.json");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function resolveLockFile(lockFile = "") {
  if (lockFile) return path.resolve(lockFile);
  const envLock = String(process.env.OD_SERVER_LOCK || "").trim();
  return envLock ? path.resolve(envLock) : LOCK_FILE_DEFAULT;
}

export function resolveQueueFile(queueFile = "") {
  if (queueFile) return path.resolve(queueFile);
  const envQueue = String(process.env.OD_QUEUE_FILE || "").trim();
  return envQueue ? path.resolve(envQueue) : QUEUE_FILE_DEFAULT;
}

export function isPidAlive(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0) return false;
  try {
    process.kill(num, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

export function readLock(lockFile = "") {
  const file = resolveLockFile(lockFile);
  try {
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

export function writeLock(lockFile = "", data = {}) {
  const file = resolveLockFile(lockFile);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
  return data;
}

export function releaseLock(lockFile = "", pid = process.pid) {
  const file = resolveLockFile(lockFile);
  try {
    const existing = readLock(file);
    if (!existing || Number(existing.pid) === Number(pid)) {
      fs.rmSync(file, { force: true });
      return true;
    }
  } catch {}
  return false;
}

export function hasActiveQueueOnDisk(queueFile = "") {
  const file = resolveQueueFile(queueFile);
  try {
    if (!fs.existsSync(file)) return false;
    const data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.some((it) => it && (it.status === "running" || it.status === "queued"));
  } catch {
    return false;
  }
}

async function probeInstance(baseUrl, fetchImpl) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchImpl(`${baseUrl}/api/instance/status`, {
        method: "GET",
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && typeof data === "object") return { ok: true, data };
      }
    } catch {}
    if (attempt === 0) await sleep(300);
  }
  return { ok: false, data: null };
}

export async function acquireInstanceLock({
  lockFile = "",
  queueFile = "",
  host = "127.0.0.1",
  port = 4310,
  mode = "agent",
  pipelineRoot = "",
  fetchImpl = globalThis.fetch,
  isAlive = isPidAlive,
  killPid = (pid, sig) => process.kill(pid, sig),
  waitMs = 5000,
} = {}) {
  const targetLock = resolveLockFile(lockFile);
  const newLock = {
    pid: process.pid,
    host,
    port: Number(port) || 4310,
    mode,
    pipelineRoot,
    token: crypto.randomBytes(16).toString("hex"),
    startedAt: Date.now(),
  };

  const existing = readLock(targetLock);
  if (!existing || Number(existing.pid) === process.pid) {
    writeLock(targetLock, newLock);
    return { ok: true, action: "acquired", lock: newLock };
  }

  const prevPid = Number(existing.pid);
  if (!isAlive(prevPid)) {
    fs.rmSync(targetLock, { force: true });
    writeLock(targetLock, newLock);
    return { ok: true, action: "recovered-stale", previousPid: prevPid, lock: newLock };
  }

  const rawHost = String(existing.host || "127.0.0.1");
  const probeHost = rawHost === "0.0.0.0" || rawHost === "::" ? "127.0.0.1" : rawHost;
  const probePort = Number(existing.port) || 4310;
  const baseUrl = `http://${probeHost}:${probePort}`;

  const probe = await probeInstance(baseUrl, fetchImpl);
  if (probe.ok && Number(probe.data?.pid) === prevPid) {
    const status = probe.data;
    if (status.busy) {
      return {
        ok: false,
        reason: "busy",
        existing: { ...existing, ...status },
        message: `已有实例正在运行或排队任务（PID ${prevPid}，模式 ${status.mode || existing.mode || "unknown"}，地址 ${baseUrl}），禁止启动新实例`,
      };
    }

    let shutdownRes;
    try {
      shutdownRes = await fetchImpl(`${baseUrl}/api/instance/shutdown`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: existing.token || "", requesterPid: process.pid }),
        signal: AbortSignal.timeout(3000),
      });
    } catch (err) {
      return {
        ok: false,
        reason: "shutdown-error",
        existing,
        message: `无法通知旧空闲实例（PID ${prevPid}）退出：${err?.message || err}`,
      };
    }

    if (shutdownRes.status === 409) {
      return {
        ok: false,
        reason: "busy",
        existing,
        message: `已有实例（PID ${prevPid}）刚刚开始执行任务，拒绝启动新实例`,
      };
    }

    if (!shutdownRes.ok) {
      const errData = await shutdownRes.json().catch(() => ({}));
      return {
        ok: false,
        reason: "shutdown-rejected",
        existing,
        message: errData.error || `旧实例（PID ${prevPid}）拒绝退出（HTTP ${shutdownRes.status}）`,
      };
    }

    const deadline = Date.now() + waitMs;
    let termSent = false;
    const startPoll = Date.now();
    while (Date.now() < deadline) {
      if (!isAlive(prevPid)) {
        writeLock(targetLock, newLock);
        return { ok: true, action: "replaced-idle", previousPid: prevPid, lock: newLock };
      }
      if (!termSent && Date.now() - startPoll >= 2000) {
        termSent = true;
        try {
          killPid(prevPid, "SIGTERM");
        } catch {}
      }
      await sleep(100);
    }

    if (!isAlive(prevPid)) {
      writeLock(targetLock, newLock);
      return { ok: true, action: "replaced-idle", previousPid: prevPid, lock: newLock };
    }

    return {
      ok: false,
      reason: "shutdown-timeout",
      existing,
      message: `等待旧空闲实例（PID ${prevPid}）退出超时，请手动结束该进程后重试`,
    };
  }

  const diskBusy = hasActiveQueueOnDisk(queueFile);
  return {
    ok: false,
    reason: diskBusy ? "busy" : "unreachable-alive",
    existing,
    message: diskBusy
      ? `检测到同目录队列存在未完成任务且旧实例（PID ${prevPid}）仍在运行，拒绝启动新实例`
      : `已有同目录实例（PID ${prevPid}，地址 ${baseUrl}）仍在运行但状态不可达，拒绝强制覆盖启动`,
  };
}
