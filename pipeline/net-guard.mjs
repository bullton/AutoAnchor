import net from "node:net";
import dns from "node:dns/promises";

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

function parseIpv4(ip) {
  const parts = String(ip || "").split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function isBlockedIpv4(ip) {
  const octets = parseIpv4(ip);
  if (!octets) return true;
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function parseIpv6Groups(raw) {
  let ip = String(raw || "").trim().toLowerCase();
  const pct = ip.indexOf("%");
  if (pct >= 0) ip = ip.slice(0, pct);
  if (!ip) return null;

  const lastColon = ip.lastIndexOf(":");
  if (lastColon >= 0 && ip.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4(ip.slice(lastColon + 1));
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    ip = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dbl = ip.indexOf("::");
  if (dbl >= 0) {
    if (ip.indexOf("::", dbl + 2) >= 0) return null;
    const left = ip.slice(0, dbl) ? ip.slice(0, dbl).split(":") : [];
    const right = ip.slice(dbl + 2) ? ip.slice(dbl + 2).split(":") : [];
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    const groups = [...left, ...Array(missing).fill("0"), ...right];
    if (groups.length !== 8) return null;
    return groups.map((g) => Number.parseInt(g, 16));
  }

  const parts = ip.split(":");
  if (parts.length !== 8) return null;
  return parts.map((g) => Number.parseInt(g, 16));
}

function isBlockedIpv6(ip) {
  const g = parseIpv6Groups(ip);
  if (!g || g.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return true;

  // :: or ::1
  const zeroPrefix = g.slice(0, 7).every((n) => n === 0);
  if (zeroPrefix && (g[7] === 0 || g[7] === 1)) return true;

  // ::ffff:0:0/96 (IPv4-mapped)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
    const v4 = `${(g[6] >> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >> 8) & 0xff}.${g[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }

  const first = g[0];
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 deprecated site-local
  if (first === 0x2001 && g[1] === 0x0db8) return true; // 2001:db8::/32 documentation

  return false;
}

function isFakeIpIpv4(octets) {
  return Array.isArray(octets) && octets[0] === 198 && (octets[1] === 18 || octets[1] === 19);
}

export function isFakeIpProxyRange(rawIp) {
  let ip = String(rawIp || "").trim();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const pct = ip.indexOf("%");
  if (pct >= 0) ip = ip.slice(0, pct);
  const kind = net.isIP(ip);
  if (kind === 4) return isFakeIpIpv4(parseIpv4(ip));
  if (kind === 6) {
    const g = parseIpv6Groups(ip);
    if (!g) return false;
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
      return isFakeIpIpv4([(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff]);
    }
  }
  return false;
}

export function isBlockedIp(rawIp) {
  let ip = String(rawIp || "").trim();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const pct = ip.indexOf("%");
  if (pct >= 0) ip = ip.slice(0, pct);
  const kind = net.isIP(ip);
  if (kind === 4) return isBlockedIpv4(ip);
  if (kind === 6) return isBlockedIpv6(ip);
  return true;
}

function bareHostOf(hostname) {
  let host = String(hostname || "").trim().toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  return host;
}

export function parseSafeHttpsUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || ""));
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = bareHostOf(url.hostname);
  if (!host) return null;
  if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return null;
  }
  if (net.isIP(host) !== 0 && isBlockedIp(host)) return null;
  return url;
}

export async function assertPublicHost(url, lookupFn = dns.lookup, options = {}) {
  const safe = parseSafeHttpsUrl(url instanceof URL ? url.href : url);
  if (!safe) throw new Error("不支持的图片地址");
  const host = bareHostOf(safe.hostname);
  if (net.isIP(host) !== 0) {
    if (isBlockedIp(host)) throw new Error("目标地址解析到受限网络");
    return safe;
  }
  const records = await lookupFn(host, { all: true, verbatim: true });
  if (!Array.isArray(records) || !records.length) {
    throw new Error("目标主机无法解析");
  }
  const allowFakeIp = options?.allowFakeIp !== false && host.includes(".");
  for (const record of records) {
    const addr = record?.address;
    if (isBlockedIp(addr) && !(allowFakeIp && isFakeIpProxyRange(addr))) {
      throw new Error("目标地址解析到受限网络");
    }
  }
  return safe;
}

export async function readLimitedBuffer(response, maxBytes = 15 * 1024 * 1024) {
  const lengthHeader = response?.headers?.get?.("content-length");
  if (lengthHeader !== null && lengthHeader !== undefined && lengthHeader !== "") {
    const declared = Number(lengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      try {
        await response.body?.cancel?.();
      } catch {}
      throw new Error("图片体积超过上限");
    }
  }

  if (response?.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {}
          throw new Error("图片体积超过上限");
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      try {
        reader.releaseLock?.();
      } catch {}
    }
    return Buffer.concat(chunks, total);
  }

  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.length > maxBytes) throw new Error("图片体积超过上限");
  return buf;
}
