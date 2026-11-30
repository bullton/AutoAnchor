import fs from "node:fs";
import path from "node:path";
import { privateAi, readPrivate, setupState, writePrivate } from "../../pipeline/private.mjs";
import { deleteStylePack, listStylePacks, saveStylePack } from "../../pipeline/style-packs.mjs";
import {
  AI_CONFIG,
  PIPELINE_ROOT,
  SCRIPT_FILE,
  SERIES_FILE,
  currentScriptHash,
  hashScript,
  loadScript,
  loadSeries,
  normalizeLayoutConfig,
  planLib,
  promptLib,
  readBody,
  readJson,
  saveSeries,
  sendJson,
  writeJson,
} from "../context.mjs";
import {
  applyWorkbuddyModel,
  currentConfigs,
  launchVoiceStudio,
  maskAi,
  probeVoiceStudio,
  readPresets,
  sanitizeAi,
  saveConfig,
  saveSetup,
  setupDetect,
  workbuddyPublic,
  writePresets,
} from "../services/config-env.mjs";
import { promptDebugBundle } from "../services/plan-motion.mjs";
import { bootstrap } from "../services/runner.mjs";

export async function handleSetupAdminRoutes(req, res, { pathname }) {
  if (pathname === "/api/bootstrap" && req.method === "GET") {
    sendJson(res, 200, bootstrap());
    return true;
  }

  if (pathname === "/api/setup" && req.method === "GET") {
    sendJson(res, 200, { ...setupState(), workbuddy: workbuddyPublic() });
    return true;
  }

  if (pathname === "/api/setup" && req.method === "POST") {
    const body = await readBody(req);
    try {
      sendJson(res, 200, saveSetup(body));
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/setup/detect" && (req.method === "GET" || req.method === "POST")) {
    sendJson(res, 200, setupDetect());
    return true;
  }

  if (pathname === "/api/setup/workbuddy" && req.method === "GET") {
    sendJson(res, 200, workbuddyPublic());
    return true;
  }

  if (pathname === "/api/setup/workbuddy/import" && req.method === "POST") {
    const body = await readBody(req);
    try {
      sendJson(res, 200, applyWorkbuddyModel(body.id));
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/config" && req.method === "GET") {
    sendJson(res, 200, currentConfigs());
    return true;
  }

  if (pathname === "/api/config" && req.method === "POST") {
    const body = await readBody(req);
    const saved = saveConfig(body);
    sendJson(res, 200, saved);
    return true;
  }

  if (pathname === "/api/ai" && req.method === "GET") {
    sendJson(res, 200, maskAi(privateAi() || readJson(AI_CONFIG, {})));
    return true;
  }

  if (pathname === "/api/ai" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const prev = privateAi() || readJson(AI_CONFIG, {});
      const nextKey = String(body?.apiKey || "").trim();
      const ai = sanitizeAi({ ...prev, ...body, apiKey: nextKey || prev.apiKey || "" });
      writePrivate({ ai, source: readPrivate().source || "manual" });
      writeJson(AI_CONFIG, { ...ai, apiKey: "" });
      sendJson(res, 200, maskAi(ai));
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/prompts" && req.method === "GET") {
    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    sendJson(res, 200, promptDebugBundle(url.searchParams.get("scene")));
    return true;
  }

  if (pathname === "/api/prompts/rules" && req.method === "GET") {
    sendJson(res, 200, promptLib.readPromptRules());
    return true;
  }

  if (pathname === "/api/prompts/rules" && req.method === "POST") {
    const body = await readBody(req);
    try {
      sendJson(res, 200, promptLib.writePromptRules(body));
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  if (pathname === "/api/prompts/templates" && req.method === "GET") {
    const readTemplate = (name, fallback) => {
      try {
        return fs.readFileSync(path.join(PIPELINE_ROOT, "pipeline", "prompts", name), "utf8");
      } catch {
        return fallback;
      }
    };
    sendJson(res, 200, {
      director: readTemplate("director.v1.md", planLib.directorPrompt(planLib.buildDirectorInput([]))),
      styleExtract: readTemplate("style-extract.v1.md", planLib.styleExtractPrompt()),
      version: planLib.PLAN_VERSION,
    });
    return true;
  }

  if (pathname === "/api/voicestudio/status" && req.method === "GET") {
    sendJson(res, 200, await probeVoiceStudio());
    return true;
  }

  if (pathname === "/api/voicestudio/start" && req.method === "POST") {
    const current = await probeVoiceStudio();
    if (current.ok) {
      sendJson(res, 200, current);
      return true;
    }
    const launch = launchVoiceStudio();
    if (!launch.ok) {
      sendJson(res, 500, { ok: false, text: launch.error });
      return true;
    }
    let status = await probeVoiceStudio();
    for (let i = 0; i < 40 && !status.ok; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 750));
      status = await probeVoiceStudio();
    }
    sendJson(res, 200, status);
    return true;
  }

  if (pathname === "/api/script" && req.method === "GET") {
    sendJson(res, 200, { script: loadScript() });
    return true;
  }

  if (pathname === "/api/script" && req.method === "POST") {
    const body = await readBody(req);
    const prevHash = currentScriptHash();
    const text = String(body.script ?? "").trimEnd();
    const nextHash = hashScript(text);
    fs.mkdirSync(path.dirname(SCRIPT_FILE), { recursive: true });
    fs.writeFileSync(SCRIPT_FILE, text + "\n", "utf8");
    let seriesCleared = false;
    if (prevHash !== nextHash) {
      const savedSeries = readJson(SERIES_FILE, null);
      if (savedSeries && savedSeries.scriptHash !== nextHash) {
        saveSeries("", "", { scriptHash: nextHash, autoTitle: true, autoTagline: true });
        seriesCleared = true;
      }
    }
    sendJson(res, 200, { ok: true, chars: text.length, scriptHash: nextHash, seriesCleared });
    return true;
  }

  if (pathname === "/api/series" && req.method === "GET") {
    sendJson(res, 200, loadSeries());
    return true;
  }

  if (pathname === "/api/series" && req.method === "POST") {
    const body = await readBody(req);
    sendJson(
      res,
      200,
      {
        ok: true,
        ...saveSeries(body.title, body.tagline, {
          autoTitle: typeof body.autoTitle === "boolean" ? body.autoTitle : undefined,
          autoTagline: typeof body.autoTagline === "boolean" ? body.autoTagline : undefined,
          auto: typeof body.auto === "boolean" ? body.auto : undefined,
        }),
      },
    );
    return true;
  }

  if (pathname === "/api/layout-presets" && req.method === "GET") {
    sendJson(res, 200, { presets: readPresets() });
    return true;
  }

  if (pathname === "/api/layout-presets" && req.method === "POST") {
    const body = await readBody(req);
    const name = String(body.name || "").trim().slice(0, 40) || "未命名预设";
    const config = normalizeLayoutConfig(body.config || {});
    const list = readPresets();
    const id = typeof body.id === "string" && body.id ? body.id : `p-${Date.now().toString(36)}`;
    const next = {
      id,
      name,
      createdAt: Date.now(),
      config,
    };
    const index = list.findIndex((item) => item.id === id);
    if (index >= 0) list[index] = next;
    else list.unshift(next);
    writePresets(list);
    sendJson(res, 200, { presets: readPresets(), saved: next });
    return true;
  }

  const presetMatch = pathname.match(/^\/api\/layout-presets\/([A-Za-z0-9-]+)$/);
  if (presetMatch && req.method === "DELETE") {
    const list = readPresets().filter((item) => item.id !== presetMatch[1]);
    writePresets(list);
    sendJson(res, 200, { presets: readPresets() });
    return true;
  }

  if (pathname === "/api/style-packs" && req.method === "GET") {
    sendJson(res, 200, { packs: listStylePacks() });
    return true;
  }

  if (pathname === "/api/style-packs/import" && req.method === "POST") {
    const body = await readBody(req);
    try {
      const pack = saveStylePack(body.pack ?? body.json ?? body);
      sendJson(res, 200, { ok: true, pack, packs: listStylePacks() });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  const stylePackMatch = pathname.match(/^\/api\/style-packs\/([A-Za-z0-9-]+)$/);
  if (stylePackMatch && req.method === "DELETE") {
    try {
      deleteStylePack(stylePackMatch[1]);
      sendJson(res, 200, { ok: true, packs: listStylePacks() });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return true;
  }

  return false;
}
