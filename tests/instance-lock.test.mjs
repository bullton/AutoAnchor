import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { createAppServer } from "../server.mjs";
import { state } from "../server/context.mjs";
import {
  acquireInstanceLock,
  readLock,
  releaseLock,
  writeLock,
} from "../server/services/instance-lock.mjs";
import { createQueueManager } from "../server/services/queue.mjs";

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
      const text = Buffer.concat(chunks).toString("utf8");
      resolve({
        status: statusCode,
        headers: resHeaders,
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

test("acquireInstanceLock handles fresh lock, PID-checked release, and dead zombie recovery", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-lock-"));
  const lockFile = path.join(tmp, ".server.lock");
  const queueFile = path.join(tmp, "queue.json");
  try {
    const res1 = await acquireInstanceLock({ lockFile, queueFile, port: 4310, mode: "agent" });
    assert.equal(res1.ok, true);
    assert.equal(res1.action, "acquired");
    assert.equal(readLock(lockFile).pid, process.pid);

    // Other PID cannot release our lock
    assert.equal(releaseLock(lockFile, process.pid + 1), false);
    assert.ok(readLock(lockFile));
    assert.equal(releaseLock(lockFile, process.pid), true);
    assert.equal(readLock(lockFile), null);

    // Stale zombie lock from dead PID gets recovered
    writeLock(lockFile, { pid: 999999, host: "127.0.0.1", port: 4310, mode: "standalone", token: "old" });
    const res2 = await acquireInstanceLock({
      lockFile,
      queueFile,
      port: 4310,
      mode: "agent",
      isAlive: (pid) => pid === process.pid,
    });
    assert.equal(res2.ok, true);
    assert.equal(res2.action, "recovered-stale");
    assert.equal(res2.previousPid, 999999);
    assert.equal(readLock(lockFile).pid, process.pid);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("acquireInstanceLock blocks new startup when existing instance is busy and leaves queue untouched", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-lock-busy-"));
  const lockFile = path.join(tmp, ".server.lock");
  const queueFile = path.join(tmp, "queue.json");
  try {
    const initialQueue = { version: 1, items: [{ id: "q-1", status: "running" }] };
    fs.writeFileSync(queueFile, JSON.stringify(initialQueue), "utf8");
    writeLock(lockFile, { pid: 42424, host: "127.0.0.1", port: 4310, mode: "standalone", token: "tok-busy" });

    let shutdownCalled = false;
    const res = await acquireInstanceLock({
      lockFile,
      queueFile,
      port: 4310,
      mode: "agent",
      isAlive: () => true,
      fetchImpl: async (url) => {
        if (url.endsWith("/api/instance/status")) {
          return {
            ok: true,
            status: 200,
            async json() {
              return { ok: true, pid: 42424, mode: "standalone", busy: true, queuedCount: 1 };
            },
          };
        }
        shutdownCalled = true;
        return { ok: true, status: 200, async json() { return { ok: true }; } };
      },
    });

    assert.equal(res.ok, false);
    assert.equal(res.reason, "busy");
    assert.equal(shutdownCalled, false);
    assert.equal(readLock(lockFile).pid, 42424);
    assert.deepEqual(JSON.parse(fs.readFileSync(queueFile, "utf8")), initialQueue);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("acquireInstanceLock gracefully shuts down idle existing instance and takes over", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-lock-idle-"));
  const lockFile = path.join(tmp, ".server.lock");
  const queueFile = path.join(tmp, "queue.json");
  try {
    writeLock(lockFile, { pid: 51515, host: "127.0.0.1", port: 4310, mode: "standalone", token: "tok-idle" });
    let oldAlive = true;
    let receivedToken = "";

    const res = await acquireInstanceLock({
      lockFile,
      queueFile,
      port: 4310,
      mode: "agent",
      isAlive: (pid) => (pid === 51515 ? oldAlive : true),
      fetchImpl: async (url, opts) => {
        if (url.endsWith("/api/instance/status")) {
          return {
            ok: true,
            status: 200,
            async json() {
              return { ok: true, pid: 51515, mode: "standalone", busy: false, queuedCount: 0 };
            },
          };
        }
        if (url.endsWith("/api/instance/shutdown")) {
          const body = JSON.parse(opts.body);
          receivedToken = body.token;
          setTimeout(() => { oldAlive = false; }, 30);
          return { ok: true, status: 200, async json() { return { ok: true }; } };
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    assert.equal(res.ok, true);
    assert.equal(res.action, "replaced-idle");
    assert.equal(res.previousPid, 51515);
    assert.equal(receivedToken, "tok-idle");
    assert.equal(readLock(lockFile).pid, process.pid);
    assert.equal(readLock(lockFile).mode, "agent");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("createQueueManager with autoRecover:false loads without mutating running items until recoverStaleRunning()", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-q-norecov-"));
  const queueFile = path.join(tmp, "queue.json");
  try {
    fs.writeFileSync(
      queueFile,
      JSON.stringify({ version: 1, items: [{ id: "q-run", seq: 1, status: "running" }] }),
      "utf8",
    );
    const mgr = createQueueManager({ queueFile, autoRecover: false });
    const rawDiskBefore = JSON.parse(fs.readFileSync(queueFile, "utf8"));
    assert.equal(rawDiskBefore.items[0].status, "running");

    const count = mgr.recoverStaleRunning();
    assert.equal(count, 1);
    const rawDiskAfter = JSON.parse(fs.readFileSync(queueFile, "utf8"));
    assert.equal(rawDiskAfter.items[0].status, "error");
    assert.match(rawDiskAfter.items[0].error, /重启中断/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("HTTP /api/instance/status and /api/instance/shutdown enforce token and busy check", async () => {
  const server = createAppServer();
  const prevToken = state.instanceToken;
  const prevJob = state.activeJob;
  const prevShutdown = state.onGracefulShutdown;
  let shutdownInvoked = false;

  state.instanceToken = "secret-inst-token";
  state.onGracefulShutdown = () => {
    shutdownInvoked = true;
  };

  try {
    const idleStatus = await dispatch(server, "GET", "/api/instance/status");
    assert.equal(idleStatus.status, 200);
    assert.equal(idleStatus.json().pid, process.pid);
    assert.equal(idleStatus.json().busy, false);

    // Wrong token -> 403
    const badTok = await dispatch(server, "POST", "/api/instance/shutdown", {
      body: { token: "wrong" },
    });
    assert.equal(badTok.status, 403);
    assert.equal(shutdownInvoked, false);

    // Busy -> 409
    state.activeJob = { id: "job-busy", running: true };
    const busyStatus = await dispatch(server, "GET", "/api/instance/status");
    assert.equal(busyStatus.json().busy, true);

    const busyShutdown = await dispatch(server, "POST", "/api/instance/shutdown", {
      body: { token: "secret-inst-token" },
    });
    assert.equal(busyShutdown.status, 409);
    assert.equal(shutdownInvoked, false);

    // Idle + valid token -> 200 and triggers graceful shutdown hook
    state.activeJob = null;
    const okShutdown = await dispatch(server, "POST", "/api/instance/shutdown", {
      body: { token: "secret-inst-token" },
    });
    assert.equal(okShutdown.status, 200);
    await new Promise((r) => setImmediate(r));
    assert.equal(shutdownInvoked, true);
  } finally {
    state.instanceToken = prevToken;
    state.activeJob = prevJob;
    state.onGracefulShutdown = prevShutdown;
  }
});
