import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { createAppServer } from "../server.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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
    Object.defineProperty(res, "headersSent", {
      get: () => headersSent,
    });
    res.setHeader = (name, value) => {
      resHeaders[String(name).toLowerCase()] = value;
    };
    res.getHeader = (name) => resHeaders[String(name).toLowerCase()];
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      headersSent = true;
      for (const [k, v] of Object.entries(hdrs)) {
        resHeaders[String(k).toLowerCase()] = v;
      }
      return res;
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk, encoding, cb) => {
      headersSent = true;
      return origEnd(chunk, encoding, cb);
    };
    res.on("finish", () => {
      const buf = Buffer.concat(chunks);
      const text = buf.toString("utf8");
      resolve({
        status: statusCode,
        headers: resHeaders,
        body: buf,
        text,
        json() {
          return JSON.parse(text);
        },
      });
    });
    res.on("error", reject);

    server.emit("request", req, res);
    if (body !== null) {
      req.push(typeof body === "string" ? body : JSON.stringify(body));
    }
    req.push(null);
  });
}

test("server.mjs is modularized into server/ services and routes", () => {
  const entryLines = fs.readFileSync(path.join(ROOT, "server.mjs"), "utf8").split(/\r?\n/).length;
  assert.ok(entryLines < 120, `server.mjs should be thin entrypoint, got ${entryLines} lines`);

  const expectedFiles = [
    "server/app.mjs",
    "server/context.mjs",
    "server/services/config-env.mjs",
    "server/services/media.mjs",
    "server/services/plan-motion.mjs",
    "server/services/runner.mjs",
    "server/routes/setup-admin.mjs",
    "server/routes/media.mjs",
    "server/routes/plan.mjs",
    "server/routes/run.mjs",
    "server/routes/static.mjs",
  ];
  for (const rel of expectedFiles) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing modular server file: ${rel}`);
  }
});

test("modular server routes preserve API contracts, masking, SSRF guard, and static serving", async () => {
  const server = createAppServer();

  // 1. CORS preflight
  const optRes = await dispatch(server, "OPTIONS", "/api/config");
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers["access-control-allow-origin"], "*");

  // 2. Setup/Admin routes
  const bootstrapRes = await dispatch(server, "GET", "/api/bootstrap");
  assert.equal(bootstrapRes.status, 200);
  const bootstrapData = bootstrapRes.json();
  assert.ok(bootstrapData.pipelineRoot);
  assert.ok(bootstrapData.config);
  assert.ok(bootstrapData.runPlan);

  const cfgRes = await dispatch(server, "GET", "/api/config");
  assert.equal(cfgRes.status, 200);
  const cfgData = cfgRes.json();
  assert.equal(cfgData.ai.apiKey, "");

  const aiRes = await dispatch(server, "GET", "/api/ai");
  assert.equal(aiRes.status, 200);
  const aiData = aiRes.json();
  assert.equal(aiData.apiKey, "");

  const rulesRes = await dispatch(server, "GET", "/api/prompts/rules");
  assert.equal(rulesRes.status, 200);

  const tplRes = await dispatch(server, "GET", "/api/prompts/templates");
  assert.equal(tplRes.status, 200);
  const tplData = tplRes.json();
  assert.ok(tplData.director);
  assert.ok(tplData.styleExtract);

  // 3. Plan & Motion routes
  for (const pathname of ["/api/plan", "/api/plan/export", "/api/storyboard", "/api/motion"]) {
    const res = await dispatch(server, "GET", pathname);
    assert.equal(res.status, 200, `${pathname} failed`);
  }

  // 4. Media routes & SSRF guard
  for (const pathname of ["/api/materials", "/api/avatars", "/api/layout/templates"]) {
    const res = await dispatch(server, "GET", pathname);
    assert.equal(res.status, 200, `${pathname} failed`);
  }

  const ssrfRes = await dispatch(server, "GET", `/api/scene/network/thumb?u=${encodeURIComponent("http://127.0.0.1/evil.png")}`);
  assert.equal(ssrfRes.status, 400);

  // 5. Run routes
  const runRes = await dispatch(server, "GET", "/api/run");
  assert.equal(runRes.status, 200);
  const runData = runRes.json();
  assert.equal(typeof runData.running, "boolean");

  const runsRes = await dispatch(server, "GET", "/api/runs");
  assert.equal(runsRes.status, 200);
  const runsData = runsRes.json();
  assert.ok(Array.isArray(runsData.runs));

  const cancelRes = await dispatch(server, "POST", "/api/run/cancel");
  assert.equal(cancelRes.status, 409);

  // 6. Static & 404 fallback
  const favRes = await dispatch(server, "GET", "/favicon.ico");
  assert.equal(favRes.status, 204);

  const cssRes = await dispatch(server, "GET", "/styles.css");
  assert.equal(cssRes.status, 200);
  assert.match(cssRes.headers["content-type"] || "", /text\/css/);

  const missingRes = await dispatch(server, "GET", "/api/no-such-route-p2");
  assert.equal(missingRes.status, 404);
  const missingData = missingRes.json();
  assert.equal(missingData.error, "Not found");
});
