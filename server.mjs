import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAppServer } from "./server/app.mjs";
import { HOST, PIPELINE_ROOT, PORT, RUNS_DIR, pruneUploads } from "./server/context.mjs";
import { probeVoiceStudio } from "./server/services/config-env.mjs";

export { createAppServer };

function isMainEntry() {
  if (!process.argv[1]) return false;
  const self = path.resolve(fileURLToPath(import.meta.url));
  const entry = path.resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === entry.toLowerCase() : self === entry;
}

if (isMainEntry()) {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  pruneUploads();

  const server = createAppServer();
  let listenPort = PORT;
  let portTries = 0;

  server.on("listening", () => {
    console.log(`口播工坊控制台: http://${HOST}:${listenPort}`);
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
    throw err;
  });

  server.listen(listenPort, HOST);
}
