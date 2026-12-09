import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function printUsage(stdout = process.stdout) {
  const text = `用法: node agent/cli.mjs <command> [options]

命令:
  inspect-context   [--channel <id>] [--episode <id>]
  create-episode    --channel <id> (--script-file <path> | --script <text>) [--title <str>] [--tagline <str>] [--episode-id <id>] [--workspace <dir>] [--no-workspace-sync]
  apply-contracts   --episode <id> [--review <file>] [--plan <file>] [--motion <file>] [--media-review <file>] [--publish <file>] [--qa-action <file>] [--no-preview]
  inspect-media     --episode <id>
  enqueue           --episode <id> [--wait] [--stop-at preview] [--targets <9:16,3:4>] [--safe-zone <id>] [--no-covers] [--no-bgm] [--force-all] [--force-storyboard] [--no-reuse-voice] [--no-reuse-dh]
  queue-status      [--episode <id>]
  inspect-qa        --episode <id>
  apply-qa-action   --episode <id> (--file <qa.action.json> | --from-report) [--enqueue] [--wait]
  resolve-review    --episode <id> [--note <str>]
  maintenance-cleanup [--retention-days <n>] [--episode <id>] [--dry-run] [--include-tts-cache]

通用参数:
  --server <url>             指定服务地址（默认 OD_UI_URL 或 http://127.0.0.1:4310）
  --no-start-server          不自动拉起本地服务
  --poll <ms>                --wait 轮询间隔毫秒（默认 800）
  --timeout-min <min>        --wait 超时分钟（默认 120）
  --request-timeout-ms <ms>  单次 HTTP 请求超时毫秒（默认 30000；apply-contracts 含预览时默认 270000）
`;
  stdout.write(text);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const unescapeCliNewlines = (val) => String(val ?? "").replace(/\\r\\n|\\n/g, "\n");

export async function runCli(argv = process.argv.slice(2), deps = {}) {
  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  const stdout = deps.stdout || process.stdout;
  const cwd = deps.cwd || process.cwd();

  const command = argv[0] && !argv[0].startsWith("-") ? argv[0] : "";
  const args = command ? argv.slice(1) : argv;

  const arg = (name, fallback = "") => {
    const index = args.indexOf(`--${name}`);
    if (index < 0) return fallback;
    const value = args[index + 1];
    return value !== undefined && !value.startsWith("--") ? value : fallback;
  };
  const hasFlag = (name) => args.includes(`--${name}`);

  const serverUrl = String(arg("server", process.env.OD_UI_URL || "http://127.0.0.1:4310")).replace(/\/+$/, "");
  const startServer = !hasFlag("no-start-server");
  const pollMs = Math.max(50, Number(arg("poll", "800")) || 800);
  const timeoutMs = Math.max(10, Number(arg("timeout-min", "120")) || 120) * 60 * 1000;
  const rawReqTimeout = Number(arg("request-timeout-ms", process.env.OD_CLI_REQUEST_TIMEOUT_MS || ""));
  const configuredRequestTimeoutMs = Number.isFinite(rawReqTimeout) && rawReqTimeout > 0
    ? Math.max(100, Math.round(rawReqTimeout))
    : 0;
  const emit = (payload) => stdout.write(`${JSON.stringify(payload)}\n`);

  async function request(pathname, options = {}) {
    const { timeoutMs: reqTimeoutOverride, ...fetchOptions } = options;
    const reqTimeout = reqTimeoutOverride || configuredRequestTimeoutMs || 30000;
    const method = String(fetchOptions.method || "GET").toUpperCase();
    const startedAt = Date.now();
    let res;
    try {
      res = await fetchImpl(`${serverUrl}${pathname}`, {
        ...fetchOptions,
        headers: { "Content-Type": "application/json", ...(fetchOptions.headers || {}) },
        signal: AbortSignal.timeout(reqTimeout),
      });
    } catch (err) {
      if (err?.name === "TimeoutError" || err?.name === "AbortError") {
        const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
        const limitSec = (reqTimeout / 1000).toFixed(1);
        throw new Error(
          `请求超时（${method} ${pathname}，已等待 ${elapsedSec}s / 上限 ${limitSec}s；服务端可能仍在后台执行，可用 queue-status 核验落盘状态）`,
        );
      }
      throw err;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function ensureServer() {
    try {
      await request("/api/runtime");
      return false;
    } catch {
      if (!startServer) throw new Error(`服务未启动：${serverUrl}`);
    }
    const urlObj = new URL(serverUrl);
    const port = urlObj.port || "4310";
    const child = spawn(process.execPath, ["server.mjs"], {
      cwd: ROOT,
      env: { ...process.env, OD_UI_PORT: port, OD_RUNTIME_MODE: process.env.OD_RUNTIME_MODE || "agent" },
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
    for (let i = 0; i < 40; i += 1) {
      await sleep(500);
      try {
        await request("/api/runtime");
        return true;
      } catch {}
    }
    throw new Error("控制台服务启动超时");
  }

  function readJsonFile(filePath, label) {
    const abs = path.isAbsolute(filePath) ? filePath : path.resolve(cwd, filePath);
    if (!fs.existsSync(abs)) throw new Error(`找不到 ${label} 文件：${filePath}`);
    try {
      return JSON.parse(fs.readFileSync(abs, "utf8").replace(/^\uFEFF/, ""));
    } catch (err) {
      throw new Error(`无法解析 ${label} JSON：${err?.message || err}`);
    }
  }

  if (!command || command === "--help" || command === "-h" || command === "help" || hasFlag("help") || argv.includes("-h")) {
    printUsage(stdout);
    return command === "help" || hasFlag("help") || argv.includes("-h") ? 0 : 1;
  }

  try {
    await ensureServer();

    if (command === "inspect-context") {
      const [boot, chData, epData, qData] = await Promise.all([
        request("/api/bootstrap"),
        request("/api/channels"),
        request("/api/episodes"),
        request("/api/queue"),
      ]);
      const channels = chData.channels || boot.channels || [];
      const wantCh = arg("channel", boot.runtime?.defaultChannel || "default");
      const channel = channels.find((c) => c.id === wantCh) || channels[0] || null;
      const liveUi = boot.config?.ui || null;
      const effectiveChannel =
        channel?.id === "default" && liveUi
          ? {
              ...channel,
              styleId: liveUi.styleId || channel.styleId,
              mastheadMode: liveUi.mastheadMode || channel.mastheadMode,
              motion: liveUi.motion || channel.motion,
              aspectRatio: liveUi.aspectRatio || channel.aspectRatio,
              photoOrientation: liveUi.photoOrientation || channel.photoOrientation,
              avoidTextPhotos:
                liveUi.avoidTextPhotos !== undefined ? Boolean(liveUi.avoidTextPhotos) : channel.avoidTextPhotos,
              voiceProfile: {
                ...(channel.voiceProfile || {}),
                ...(boot.config?.provider ? { provider: boot.config.provider } : {}),
                ...(liveUi.gap !== undefined ? { gapSeconds: liveUi.gap } : {}),
                ...(liveUi.leadIn !== undefined ? { leadIn: liveUi.leadIn } : {}),
                ...(liveUi.tighten !== undefined ? { tighten: liveUi.tighten } : {}),
              },
              digitalHuman: liveUi.digitalHuman
                ? {
                    enabled: liveUi.digitalHuman.enabled === true,
                    reference: liveUi.digitalHuman.reference || liveUi.layout?.avatar?.src || "",
                    variant: liveUi.digitalHuman.variant || "closeup",
                  }
                : channel.digitalHuman,
              layout: liveUi.layout || null,
            }
          : channel;
      const episodes = epData.episodes || boot.episodes || [];
      const wantEp = arg("episode");
      const episode = wantEp ? await request(`/api/episodes/${encodeURIComponent(wantEp)}`).catch(() => null) : null;
      const pendingReviews = episodes
        .filter((ep) => ep.reviewPending)
        .map((ep) => ({ id: ep.id, channelId: ep.channelId, title: ep.title, status: ep.status, updatedAt: ep.updatedAt }));

      emit({
        ok: true,
        runtime: boot.runtime || { mode: "agent" },
        channel: effectiveChannel,
        ...(liveUi ? { effectiveConfig: { provider: boot.config?.provider || "", ui: liveUi } } : {}),
        ...(boot.promptRules ? { promptRules: boot.promptRules } : {}),
        channels: channels.map((c) => ({
          id: c.id,
          name: c.name,
          aspectRatio: c.aspectRatio,
          targets: c.targets || [c.aspectRatio || "9:16"],
          safeZone: c.safeZone || "tri-platform",
          bgm: c.bgm || { enabled: true, mood: "auto" },
          digitalHuman: c.digitalHuman || { enabled: false, provider: "auto", segmentMode: "full" },
          styleId: c.styleId,
        })),
        autodlConfigured: Boolean(boot.setup?.autodl?.hasDevToken || boot.setup?.autodl?.workerBaseUrl),
        bgmLibraryCount: Number(boot.bgmLibraryCount) || 0,
        voices: (boot.voices || []).map((v) => v.name),
        avatars: (boot.avatars || []).map((a) => ({ name: a.name, kind: a.kind, src: a.src })),
        stylePacks: (boot.stylePacks || []).map((p) => ({ id: p.id, name: p.name })),
        queue: { running: qData.running, activeItemId: qData.activeItemId, counts: qData.counts },
        pendingReviews,
        ...(episode ? { episode } : {}),
      });
      return 0;
    }

    if (command === "create-episode") {
      const channelId = arg("channel", "default");
      const episodeId = arg("episode-id");
      const scriptFile = arg("script-file");
      const explicitWorkspace = arg("workspace");
      let workspaceDir = "";
      if (!hasFlag("no-workspace-sync") && explicitWorkspace) {
        workspaceDir = path.isAbsolute(explicitWorkspace) ? explicitWorkspace : path.resolve(cwd, explicitWorkspace);
      }
      let script = scriptFile ? "" : unescapeCliNewlines(arg("script"));
      if (!script && scriptFile) {
        const abs = path.isAbsolute(scriptFile) ? scriptFile : path.resolve(cwd, scriptFile);
        if (!fs.existsSync(abs)) throw new Error(`找不到文案文件：${scriptFile}`);
        script = fs.readFileSync(abs, "utf8");
        if (!hasFlag("no-workspace-sync") && !workspaceDir) {
          const rootCmp = process.platform === "win32" ? ROOT.toLowerCase() : ROOT;
          const absCmp = process.platform === "win32" ? abs.toLowerCase() : abs;
          if (absCmp !== rootCmp && !absCmp.startsWith(`${rootCmp}${path.sep}`)) {
            workspaceDir = path.dirname(abs);
          }
        }
      }
      if (!String(script || "").trim()) throw new Error("请提供 --script-file 或 --script");

      const res = await request("/api/episodes", {
        method: "POST",
        body: JSON.stringify({
          channelId,
          ...(episodeId ? { episodeId } : {}),
          ...(workspaceDir ? { workspaceDir } : {}),
          script,
          title: unescapeCliNewlines(arg("title")),
          tagline: unescapeCliNewlines(arg("tagline")),
        }),
      });
      emit({
        ok: true,
        episodeId: res.episodeId,
        channelId: res.channelId,
        scriptHash: res.scriptHash,
        sentences: res.sentences,
        dir: res.dir,
        ...(res.workspaceDir ? { workspaceDir: res.workspaceDir } : {}),
      });
      return 0;
    }

    if (command === "apply-contracts") {
      const episodeId = arg("episode");
      if (!episodeId) throw new Error("请提供 --episode <id>");
      const body = { refreshPreview: !hasFlag("no-preview") };
      const map = [
        ["review", "scriptReview", "script.review.v1"],
        ["plan", "plan", "storyboard.plan.v1"],
        ["motion", "motion", "motion.plan.v1"],
        ["media-review", "mediaReview", "media.review.v1"],
        ["publish", "publish", "publish.pack.v1"],
        ["qa-action", "qaAction", "qa.action.v1"],
      ];
      let count = 0;
      for (const [flagName, key, label] of map) {
        const file = arg(flagName);
        if (!file) continue;
        body[key] = readJsonFile(file, label);
        count += 1;
      }
      if (!count) throw new Error("请至少传入一个契约文件（如 --plan / --motion / --publish）");

      const reqTimeout = configuredRequestTimeoutMs || (body.refreshPreview ? 270000 : 30000);
      const res = await request(`/api/episodes/${encodeURIComponent(episodeId)}/contracts`, {
        method: "POST",
        body: JSON.stringify(body),
        timeoutMs: reqTimeout,
      });
      emit(res);
      return 0;
    }

    if (command === "inspect-media") {
      const episodeId = arg("episode");
      if (!episodeId) throw new Error("请提供 --episode <id>");
      emit(await request(`/api/episodes/${encodeURIComponent(episodeId)}/media`));
      return 0;
    }

    if (command === "queue-status") {
      const episodeId = arg("episode");
      const queue = await request("/api/queue");
      const episode = episodeId ? await request(`/api/episodes/${encodeURIComponent(episodeId)}`) : null;
      emit({
        ok: true,
        queue,
        ...(episode ? { episode: episode.episode, artifacts: episode.artifacts, deliverables: episode.deliverables } : {}),
      });
      return 0;
    }

    if (command === "inspect-qa") {
      const episodeId = arg("episode");
      if (!episodeId) throw new Error("请提供 --episode <id>");
      emit(await request(`/api/episodes/${encodeURIComponent(episodeId)}/qa`));
      return 0;
    }

    async function waitForQueueItem(itemId, episodeId) {
      const startedAt = Date.now();
      let lastFp = "";
      let item = null;
      let pollErrors = 0;
      while (Date.now() - startedAt < timeoutMs) {
        let qSnap;
        let runSnap;
        try {
          [qSnap, runSnap] = await Promise.all([request("/api/queue"), request("/api/run")]);
          pollErrors = 0;
        } catch (err) {
          pollErrors += 1;
          if (pollErrors >= 3) throw err;
          await sleep(pollMs);
          continue;
        }
        item = (qSnap.items || []).find((it) => it.id === itemId) || null;
        const job = runSnap.job && item?.runId && runSnap.job.id === item.runId ? runSnap.job : null;
        if (item) {
          const fp = `${item.status}|${item.position}|${job?.stage || 0}|${job?.note || ""}|${Math.round((job?.progress || 0) * 100)}`;
          if (fp !== lastFp) {
            lastFp = fp;
            emit({
              event: "status",
              queueItemId: item.id,
              episodeId: item.episodeId,
              status: item.status,
              position: item.position,
              runId: item.runId || "",
              stage: job?.stage || 0,
              note: job?.note || "",
              progress: job?.progress || 0,
            });
          }
          if (item.status === "done") {
            const qa = await request(`/api/episodes/${encodeURIComponent(episodeId)}/qa`);
            emit({
              event: "done",
              queueItemId: item.id,
              episodeId,
              runId: item.runId || "",
              status: qa.status,
              finalVideoPath: qa.finalVideoPath || "",
              contactSheetPath: qa.contactSheetPath || "",
              sceneContactSheetPath: qa.sceneContactSheetPath || "",
              repairHints: qa.repairHints || [],
              masters: qa.masters || [],
              covers: qa.covers || [],
              deliverables: qa.deliverables || [],
              ...(qa.workspaceDir ? { workspaceDir: qa.workspaceDir } : {}),
              ...(qa.workspaceDeliverablesDir ? { workspaceDeliverablesDir: qa.workspaceDeliverablesDir } : {}),
              ...(qa.workspaceDeliverables?.length ? { workspaceDeliverables: qa.workspaceDeliverables } : {}),
            });
            return 0;
          }
          if (item.status === "error") {
            emit({ event: "error", queueItemId: item.id, episodeId, error: item.error || "执行失败" });
            return 2;
          }
          if (item.status === "canceled") {
            emit({ event: "canceled", queueItemId: item.id, episodeId });
            return 130;
          }
        }
        await sleep(pollMs);
      }
      emit({ event: "timeout", queueItemId: itemId, episodeId, timeoutMin: timeoutMs / 60000 });
      return 3;
    }

    if (command === "apply-qa-action") {
      const episodeId = arg("episode");
      if (!episodeId) throw new Error("请提供 --episode <id>");
      const file = arg("file");
      const fromReport = hasFlag("from-report") || !file;
      const shouldEnqueue = hasFlag("enqueue") || hasFlag("wait");
      const body = {
        ...(file ? { qaAction: readJsonFile(file, "qa.action.v1") } : { fromReport }),
        enqueue: shouldEnqueue,
        source: "agent",
      };
      const res = await request(`/api/episodes/${encodeURIComponent(episodeId)}/qa/apply-action`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      emit(res);
      if (hasFlag("wait") && res.queued?.queueItemId) {
        return await waitForQueueItem(res.queued.queueItemId, episodeId);
      }
      return 0;
    }

    if (command === "maintenance-cleanup") {
      const retRaw = arg("retention-days");
      const episodeId = arg("episode");
      const res = await request("/api/maintenance/cleanup", {
        method: "POST",
        body: JSON.stringify({
          ...(retRaw !== "" ? { retentionDays: Number(retRaw) } : {}),
          ...(episodeId ? { episodeId } : {}),
          dryRun: hasFlag("dry-run"),
          includeTtsCache: hasFlag("include-tts-cache"),
        }),
      });
      emit(res);
      return 0;
    }

    if (command === "resolve-review") {
      const episodeId = arg("episode");
      if (!episodeId) throw new Error("请提供 --episode <id>");
      const res = await request(`/api/episodes/${encodeURIComponent(episodeId)}/review/resolve`, {
        method: "POST",
        body: JSON.stringify({ note: arg("note") }),
      });
      emit(res);
      return 0;
    }

    if (command === "enqueue") {
      const episodeId = arg("episode");
      if (!episodeId) throw new Error("请提供 --episode <id>");
      const stopAt = arg("stop-at");
      const targetsRaw = arg("targets");
      const targets = targetsRaw ? targetsRaw.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
      const safeZone = arg("safe-zone");
      const enq = await request("/api/queue/enqueue", {
        method: "POST",
        body: JSON.stringify({
          episodeId,
          stopAt: stopAt === "preview" ? "preview" : "",
          ...(targets?.length ? { targets } : {}),
          ...(safeZone ? { safeZone } : {}),
          ...(hasFlag("no-covers") ? { renderCovers: false } : {}),
          ...(hasFlag("no-bgm") ? { bgm: { enabled: false } } : {}),
          forceAll: hasFlag("force-all"),
          forceStoryboard: hasFlag("force-storyboard"),
          reuseVoice: !hasFlag("no-reuse-voice"),
          reuseDigitalHuman: !hasFlag("no-reuse-dh"),
          source: "agent",
        }),
      });
      const itemId = enq.queueItemId;
      emit({ event: "queued", queueItemId: itemId, episodeId, position: enq.position, stopAt: stopAt || "" });

      if (!hasFlag("wait")) return 0;
      return await waitForQueueItem(itemId, episodeId);
    }

    printUsage(stdout);
    throw new Error(`未知子命令：${command}`);
  } catch (err) {
    emit({ event: "error", error: err?.message || String(err) });
    return 1;
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  runCli().then((code) => {
    if (code) process.exitCode = code;
  });
}
