import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { updateEpisode } from "../../pipeline/episodes.mjs";
import { OUTPUT_DIR, broadcast } from "../context.mjs";

const QUEUE_FILE_DEFAULT = path.join(OUTPUT_DIR, "queue.json");
const MAX_HISTORY_ITEMS = 100;

function readQueueFile(file) {
  try {
    if (!fs.existsSync(file)) return { version: 1, items: [] };
    const parsed = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.items)) {
      return { version: 1, items: [] };
    }
    return { version: 1, items: parsed.items };
  } catch {
    return { version: 1, items: [] };
  }
}

function writeQueueAtomic(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
}

function makeQueueId() {
  return `q-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
}

export function createQueueManager({
  queueFile = QUEUE_FILE_DEFAULT,
  executor = null,
  onCancelRunning = null,
  onUpdate = null,
  onRecovery = null,
  autoRecover = true,
} = {}) {
  let items = [];
  let activeId = null;
  let pumping = false;
  let runner = executor;
  let cancelHook = onCancelRunning;

  const persist = () => {
    // Keep all queued/running items and latest finished history up to MAX_HISTORY_ITEMS
    const active = items.filter((it) => it.status === "queued" || it.status === "running");
    const finished = items.filter((it) => it.status !== "queued" && it.status !== "running").slice(-MAX_HISTORY_ITEMS);
    items = [...finished, ...active].sort((a, b) => (a.seq || 0) - (b.seq || 0));
    writeQueueAtomic(queueFile, { version: 1, updatedAt: new Date().toISOString(), items });
  };

  let seqCounter = 0;

  const loadOnly = () => {
    const data = readQueueFile(queueFile);
    items = data.items
      .filter((it) => it && typeof it === "object" && it.id)
      .map((it, idx) => {
        const next = { ...it, seq: Number(it.seq) || idx + 1 };
        seqCounter = Math.max(seqCounter, next.seq);
        return next;
      });
  };

  const recoverStaleRunning = () => {
    loadOnly();
    const recoveredItems = [];
    for (const next of items) {
      if (next.status === "running") {
        next.status = "error";
        next.error = "服务意外重启中断";
        next.finishedAt = Date.now();
        recoveredItems.push(next);
      }
    }
    if (recoveredItems.length > 0) {
      persist();
      if (typeof onRecovery === "function") {
        for (const item of recoveredItems) {
          try {
            onRecovery(item);
          } catch {}
        }
      }
    }
    return recoveredItems.length;
  };

  if (autoRecover) recoverStaleRunning();
  else loadOnly();

  const positionOf = (itemId) => {
    const queued = items.filter((it) => it.status === "queued");
    const idx = queued.findIndex((it) => it.id === itemId);
    return idx >= 0 ? idx + 1 : 0;
  };

  const snapshot = () => {
    const counts = { queued: 0, running: 0, done: 0, error: 0, canceled: 0 };
    for (const it of items) {
      if (counts[it.status] !== undefined) counts[it.status] += 1;
    }
    const list = items.map((it) => ({
      ...it,
      position: it.status === "queued" ? positionOf(it.id) : 0,
    }));
    return {
      running: Boolean(activeId),
      activeItemId: activeId,
      counts,
      items: list,
    };
  };

  const emitUpdate = () => {
    const snap = snapshot();
    if (typeof onUpdate === "function") {
      try {
        onUpdate(snap);
      } catch {}
    }
    return snap;
  };

  const pump = () => {
    if (pumping || activeId) return;
    const next = items.find((it) => it.status === "queued");
    if (!next) return;
    if (typeof runner !== "function") return;

    pumping = true;
    activeId = next.id;
    next.status = "running";
    next.startedAt = Date.now();
    next.error = "";
    persist();
    emitUpdate();

    let runPromise;
    try {
      runPromise = Promise.resolve(runner(next, {
        onJobCreated: (job) => {
          if (job?.id) next.runId = job.id;
          persist();
          emitUpdate();
        },
      }));
    } catch (err) {
      next.status = "error";
      next.error = err?.message || String(err);
      next.finishedAt = Date.now();
      activeId = null;
      pumping = false;
      persist();
      emitUpdate();
      queueMicrotask(() => pump());
      return;
    }

    pumping = false;
    runPromise.then(
      (res) => {
        if (next.status === "running") {
          const finalStatus = res?.status === "canceled" ? "canceled" : res?.status === "error" ? "error" : "done";
          next.status = finalStatus;
          if (finalStatus === "error" && res?.error) next.error = String(res.error);
          if (res?.runId) next.runId = res.runId;
          next.finishedAt = Date.now();
        }
      },
      (err) => {
        if (next.status === "running") {
          next.status = "error";
          next.error = err?.message || String(err);
          next.finishedAt = Date.now();
        }
      },
    ).finally(() => {
      activeId = null;
      persist();
      emitUpdate();
      queueMicrotask(() => pump());
    });
  };

  const normalizeEntry = (raw) => {
    const entry = raw && typeof raw === "object" ? raw : {};
    seqCounter += 1;
    return {
      id: makeQueueId(),
      seq: seqCounter,
      kind: entry.episodeId ? "episode" : "legacy",
      episodeId: entry.episodeId ? String(entry.episodeId).trim().toLowerCase() : "",
      channelId: entry.channelId ? String(entry.channelId).trim().toLowerCase() : "",
      title: String(entry.title || "").trim().slice(0, 80),
      stopAt: entry.stopAt === "preview" ? "preview" : "",
      options: entry.options && typeof entry.options === "object" ? entry.options : {},
      payload: entry.payload && typeof entry.payload === "object" ? entry.payload : null,
      status: "queued",
      runId: "",
      error: "",
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
    };
  };

  const enqueue = (input, { start = true } = {}) => {
    const list = Array.isArray(input) ? input : [input];
    if (!list.length) throw new Error("入队任务不能为空");
    const created = list.map((raw) => normalizeEntry(raw));
    items.push(...created);
    persist();
    emitUpdate();
    if (start) pump();
    return created.map((it) => ({
      ...it,
      position: it.status === "queued" ? positionOf(it.id) : 0,
    }));
  };

  const cancel = (itemId) => {
    const item = items.find((it) => it.id === itemId);
    if (!item) throw new Error(`队列任务不存在：${itemId}`);
    if (item.status === "queued") {
      item.status = "canceled";
      item.finishedAt = Date.now();
      persist();
      emitUpdate();
      return { ...item, position: 0 };
    }
    if (item.status === "running") {
      if (typeof cancelHook === "function") cancelHook(item);
      return { ...item, position: 0 };
    }
    throw new Error(`任务当前状态为 ${item.status}，无法取消`);
  };

  const retry = (itemId, { start = true } = {}) => {
    const item = items.find((it) => it.id === itemId);
    if (!item) throw new Error(`队列任务不存在：${itemId}`);
    if (item.status !== "error" && item.status !== "canceled") {
      throw new Error(`仅失败或已取消的任务支持重试（当前：${item.status}）`);
    }
    seqCounter += 1;
    item.seq = seqCounter;
    item.status = "queued";
    item.error = "";
    item.startedAt = null;
    item.finishedAt = null;
    item.runId = "";
    persist();
    emitUpdate();
    if (start) pump();
    return { ...item, position: positionOf(item.id) };
  };

  const getItem = (itemId) => {
    const item = items.find((it) => it.id === itemId);
    return item ? { ...item, position: item.status === "queued" ? positionOf(item.id) : 0 } : null;
  };

  const setExecutor = (fn, onCancelFn = null) => {
    runner = fn;
    if (onCancelFn) cancelHook = onCancelFn;
  };

  return {
    enqueue,
    cancel,
    retry,
    pump,
    snapshot,
    getItem,
    setExecutor,
    isRunning: () => Boolean(activeId),
    getActiveId: () => activeId,
    reload: recoverStaleRunning,
    recoverStaleRunning,
  };
}

export const defaultQueue = createQueueManager({
  queueFile: process.env.OD_QUEUE_FILE ? path.resolve(process.env.OD_QUEUE_FILE) : QUEUE_FILE_DEFAULT,
  autoRecover: false,
  onUpdate: (snap) => broadcast("queue", snap),
  onRecovery: (item) => {
    if (item.episodeId) {
      try {
        updateEpisode(
          item.episodeId,
          { status: "error", activeRunId: null, error: item.error || "服务意外重启中断" },
          { channelId: item.channelId || "" },
        );
      } catch {}
    }
  },
});
