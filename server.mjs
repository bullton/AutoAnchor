import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runtimeState } from "./pipeline/private.mjs";
import { createAppServer } from "./server/app.mjs";
import { HOST, PIPELINE_ROOT, PORT, RUNS_DIR, pruneUploads, state } from "./server/context.mjs";
import { probeVoiceStudio } from "./server/services/config-env.mjs";
import { acquireInstanceLock, releaseLock, writeLock } from "./server/services/instance-lock.mjs";
import { defaultQueue } from "./server/services/queue.mjs";

export { createAppServer };

function isMainEntry() {
  if (!process.argv[1]) return false;
  const self = path.resolve(fileURLToPath(import.meta.url));
  const entry = path.resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === entry.toLowerCase() : self === entry;
}

if (isMainEntry()) {
  (async () => {
    fs.mkdirSync(RUNS_DIR, { recursive: true });
    pruneUploads();

    const rt = runtimeState();
    const lockRes = await acquireInstanceLock({
      host: HOST,
      port: PORT,
      mode: rt.mode,
      pipelineRoot: PIPELINE_ROOT,
    });
    if (!lockRes.ok) {
      console.error(`[server] ${lockRes.message}`);
      process.exit(2);
    }

    state.instanceToken = lockRes.lock.token;
    if (lockRes.action === "replaced-idle") {
      console.log(`[server] 已关闭旧空闲实例 (PID ${lockRes.previousPid})，由当前实例接管`);
    } else if (lockRes.action === "recovered-stale") {
      console.log(`[server] 已清理失效实例锁 (PID ${lockRes.previousPid})`);
    }
    defaultQueue.recoverStaleRunning();

    const server = createAppServer();
    let listenPort = PORT;
    let portTries = 0;

    const cleanupLock = () => releaseLock("", process.pid);
    state.onGracefulShutdown = () => {
      for (const client of state.clients) {
        try {
          client.end();
        } catch {}
      }
      state.clients.clear();
      cleanupLock();
      try {
        server.closeAllConnections?.();
      } catch {}
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 500).unref();
    };
    process.on("exit", cleanupLock);
    for (const sig of ["SIGINT", "SIGTERM"]) {
      process.on(sig, () => {
        cleanupLock();
        process.exit(0);
      });
    }

    server.on("listening", () => {
      writeLock("", { ...lockRes.lock, port: listenPort, mode: runtimeState().mode });
      const modeLabel = rt.mode === "agent" ? "Agent 驱动模式" : "独立模式";
      console.log(`口播工坊控制台 [${modeLabel}]: http://${HOST}:${listenPort}`);
      console.log(`流水线目录: ${PIPELINE_ROOT}`);
      probeVoiceStudio();
    });

    server.on("error", (err) => {
      if (err.code === "EADDRINUSE" && !process.env.OD_UI_PORT && portTries < 20) {
        portTries += 1;
        const next = listenPort + 1;
        console.warn(`端口 ${listenPort} 已被占用，放弃固定端口，改用 ${next}`);
        listenPort = next;
        server.listen(listenPort, HOST);
        return;
      }
      cleanupLock();
      throw err;
    });

    server.listen(listenPort, HOST);
  })();
}
