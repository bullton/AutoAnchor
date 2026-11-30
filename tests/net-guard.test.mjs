import test from "node:test";
import assert from "node:assert/strict";
import { assertPublicHost, isBlockedIp, isFakeIpProxyRange, parseSafeHttpsUrl, readLimitedBuffer } from "../pipeline/net-guard.mjs";

test("isBlockedIp blocks loopback, private, link-local, CGNAT, and reserved ranges", () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::",
    "::1",
    "[::1]",
    "fe80::1%eth0",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
    "not-an-ip",
  ]) {
    assert.equal(isBlockedIp(ip), true, `expected blocked IP: ${ip}`);
  }
});

test("isBlockedIp allows public IPv4 and IPv6 addresses", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
    assert.equal(isBlockedIp(ip), false, `expected public IP: ${ip}`);
  }
});

test("parseSafeHttpsUrl enforces https, no credentials, and blocks local hosts", () => {
  assert.ok(parseSafeHttpsUrl("https://upload.wikimedia.org/a.jpg"));
  assert.equal(parseSafeHttpsUrl("http://upload.wikimedia.org/a.jpg"), null);
  assert.equal(parseSafeHttpsUrl("https://user:pass@example.com/a.jpg"), null);
  assert.equal(parseSafeHttpsUrl("https://localhost/a.jpg"), null);
  assert.equal(parseSafeHttpsUrl("https://sub.localhost./a.jpg"), null);
  assert.equal(parseSafeHttpsUrl("https://printer.local/a.jpg"), null);
  assert.equal(parseSafeHttpsUrl("https://127.0.0.1/a.jpg"), null);
  assert.equal(parseSafeHttpsUrl("https://[::1]/a.jpg"), null);
  assert.equal(parseSafeHttpsUrl("https://169.254.169.254/latest/meta-data"), null);
});

test("assertPublicHost validates DNS resolution against blocked IP ranges", async () => {
  await assert.doesNotReject(() =>
    assertPublicHost("https://example.com/img.png", async () => [{ address: "93.184.216.34", family: 4 }]),
  );

  await assert.rejects(
    () => assertPublicHost("https://evil.example/img.png", async () => [{ address: "127.0.0.1", family: 4 }]),
    /受限网络/,
  );

  await assert.rejects(
    () =>
      assertPublicHost("https://dual.example/img.png", async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "::ffff:169.254.169.254", family: 6 },
      ]),
    /受限网络/,
  );
});

test("assertPublicHost allows Fake-IP 198.18.0.0/15 only for FQDNs while blocking literal IPs and private ranges", async () => {
  assert.equal(isBlockedIp("198.18.0.48"), true);
  assert.equal(isFakeIpProxyRange("198.18.0.48"), true);
  assert.equal(isFakeIpProxyRange("::ffff:198.19.12.34"), true);
  assert.equal(isFakeIpProxyRange("127.0.0.1"), false);
  assert.equal(parseSafeHttpsUrl("https://198.18.0.48/a.jpg"), null);

  await assert.doesNotReject(() =>
    assertPublicHost("https://img1.baidu.com/a.jpg", async () => [{ address: "198.18.0.48", family: 4 }]),
  );

  await assert.rejects(
    () => assertPublicHost("https://intranet/a.jpg", async () => [{ address: "198.18.0.48", family: 4 }]),
    /受限网络/,
  );

  await assert.rejects(
    () =>
      assertPublicHost("https://img1.baidu.com/a.jpg", async () => [{ address: "198.18.0.48", family: 4 }], {
        allowFakeIp: false,
      }),
    /受限网络/,
  );

  await assert.rejects(
    () => assertPublicHost("https://img1.baidu.com/a.jpg", async () => [{ address: "192.168.1.1", family: 4 }]),
    /受限网络/,
  );
});

test("readLimitedBuffer accepts small responses and rejects oversized ones", async () => {
  const okRes = new Response(new Uint8Array([1, 2, 3, 4]), {
    headers: { "content-length": "4" },
  });
  const buf = await readLimitedBuffer(okRes, 10);
  assert.deepEqual([...buf], [1, 2, 3, 4]);

  const headerTooBig = new Response(new Uint8Array([1, 2]), {
    headers: { "content-length": "100" },
  });
  await assert.rejects(() => readLimitedBuffer(headerTooBig, 10), /超过上限/);

  const streamTooBig = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(6));
        controller.enqueue(new Uint8Array(6));
        controller.close();
      },
    }),
  );
  await assert.rejects(() => readLimitedBuffer(streamTooBig, 10), /超过上限/);
});
