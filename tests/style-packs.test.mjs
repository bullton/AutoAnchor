import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import {
  deleteStylePack,
  extractStylePackJson,
  listStylePacks,
  normalizeStylePack,
  resolvePropsStyle,
  saveStylePack,
} from "../pipeline/style-packs.mjs";
import { createAppServer } from "../server.mjs";

function dispatch(server, method, urlPath, { body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = new Readable({ read() {} });
    req.url = urlPath;
    req.method = method;
    req.headers = { host: "127.0.0.1:4310", ...headers };

    const resHeaders = {};
    const chunks = [];
    let statusCode = 200;
    let headersSent = false;

    const res = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        callback();
      },
    });
    Object.defineProperty(res, "headersSent", { get: () => headersSent });
    res.setHeader = (name, value) => {
      resHeaders[String(name).toLowerCase()] = value;
    };
    res.getHeader = (name) => resHeaders[String(name).toLowerCase()];
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      headersSent = true;
      for (const [k, v] of Object.entries(hdrs)) resHeaders[String(k).toLowerCase()] = v;
      return res;
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk, encoding, cb) => {
      headersSent = true;
      return origEnd(chunk, encoding, cb);
    };
    res.on("finish", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      resolve({ status: statusCode, headers: resHeaders, text, json: () => JSON.parse(text) });
    });
    res.on("error", reject);

    server.emit("request", req, res);
    if (body !== null) req.push(typeof body === "string" ? body : JSON.stringify(body));
    req.push(null);
  });
}

test("listStylePacks loads bundled styles/packs/*.json and resolves props.style", () => {
  const packs = listStylePacks();
  const ids = packs.map((p) => p.id);
  assert.ok(ids.includes("pack-editorial-jade"));
  assert.ok(ids.includes("pack-crimson-brief"));

  const resolvedPack = resolvePropsStyle("pack-editorial-jade", { aspectRatio: "3:4" });
  assert.equal(resolvedPack.id, "pack-editorial-jade");
  assert.equal(resolvedPack.aspectRatio, "3:4");
  assert.equal(resolvedPack.pack?.palette?.accent, "#34D399");
  assert.match(resolvedPack.pack?.look?.displayFont || "", /Serif|Songti/i);

  const resolvedBuiltin = resolvePropsStyle("tech");
  assert.equal(resolvedBuiltin.id, "tech");
  assert.equal(resolvedBuiltin.pack, undefined);

  const resolvedUnknown = resolvePropsStyle("nonexistent-style-id");
  assert.equal(resolvedUnknown.id, "amber");
});

test("extractStylePackJson and normalizeStylePack handle LLM fences, validation, and temp persistence", (t) => {
  const rawLlm = `<think>thinking about colors</think>
\`\`\`json
{
  "id": "Cobalt_Brief",
  "name": "钴蓝简报",
  "palette": { "bg": "#081226", "ink": "#F8FAFC", "accent": "#38BDF8" },
  "look": { "displayFont": "grotesk", "titleWeight": 950, "marker": "square", "pattern": "grid", "cta": "block" }
}
\`\`\``;
  const parsed = extractStylePackJson(rawLlm);
  assert.equal(parsed?.id, "Cobalt_Brief");

  const norm = normalizeStylePack(rawLlm);
  assert.equal(norm.ok, true);
  assert.equal(norm.pack.id, "cobalt-brief");
  assert.equal(norm.pack.look.titleWeight, 900);
  assert.match(norm.pack.look.displayFont, /Helvetica Neue/);

  const builtinConflict = normalizeStylePack({ id: "amber", name: "冲突", palette: { bg: "#000", ink: "#fff", accent: "#fff" } });
  assert.equal(builtinConflict.ok, false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-packs-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const saved = saveStylePack(rawLlm, tmpDir);
  assert.equal(saved.id, "cobalt-brief");
  assert.equal(listStylePacks(tmpDir).length, 1);
  assert.equal(deleteStylePack("cobalt-brief", tmpDir), true);
  assert.equal(listStylePacks(tmpDir).length, 0);
});

test("server style-packs routes list, import, and delete custom packs safely", async (t) => {
  const server = createAppServer();
  const tempId = `test-pack-${Date.now().toString(36)}`;
  t.after(() => {
    try {
      deleteStylePack(tempId);
    } catch {}
  });

  const listRes = await dispatch(server, "GET", "/api/style-packs");
  assert.equal(listRes.status, 200);
  assert.ok(Array.isArray(listRes.json().packs));

  const importRes = await dispatch(server, "POST", "/api/style-packs/import", {
    body: {
      json: JSON.stringify({
        id: tempId,
        name: "测试风格",
        palette: { bg: "#101010", ink: "#FFFFFF", accent: "#F59E0B" },
        look: { displayFont: "sans", marker: "bar", pattern: "none", cta: "pill" },
      }),
    },
  });
  assert.equal(importRes.status, 200);
  assert.equal(importRes.json().pack.id, tempId);

  const delRes = await dispatch(server, "DELETE", `/api/style-packs/${tempId}`);
  assert.equal(delRes.status, 200);
  assert.equal(delRes.json().packs.some((p) => p.id === tempId), false);
});
