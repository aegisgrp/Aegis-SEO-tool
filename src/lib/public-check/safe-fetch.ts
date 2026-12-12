// Lấy trang cho cổng công khai mà không thể bị lợi dụng để gọi vào mạng nội bộ của máy chủ.
// Mọi yêu cầu (trang đích, từng bước chuyển hướng, robots.txt, sitemap, link lấy mẫu) đều đi qua đây.
import { promises as dnsPromises, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { Readable } from "node:stream";
import type { FetchResult } from "../connectors/http";
import { env } from "../env";

export type SafeFetchError = "invalid_url" | "forbidden_target" | "timeout" | "dns" | "connect" | "too_many_redirects";

export type SafeDeps = {
  /** Phân giải tên miền. Mặc định dns.promises.lookup(host, { all: true }). Test thay bằng bảng tên giả. */
  resolve?: (host: string) => Promise<LookupAddress[]>;
  /** Chỉ dùng trong test: đổi địa chỉ đã kiểm sang địa chỉ máy chủ thử, sau khi đã qua bộ lọc. */
  dial?: (address: string) => string;
  /** Chỉ dùng trong test: cho thêm cổng ngoài 80 và 443. */
  extraPorts?: number[];
};

export type SafeFetchOpts = SafeDeps & {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  userAgent?: string;
};

export type SafeFetchFn = (url: string, opts?: SafeFetchOpts) => Promise<FetchResult>;

const BLOCKED_SUFFIX = /\.(local|localhost|internal|lan|home\.arpa)$/i;

class TargetError extends Error {
  constructor(public code: "invalid_url" | "forbidden_target" | "dns") {
    super(code);
  }
}

// ---------- địa chỉ IP ----------

function ipv4Bytes(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const out = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return out.every((n) => n >= 0 && n <= 255) ? out : null;
}

function ipv6Bytes(ip: string): number[] | null {
  let s = ip.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  // Đuôi dạng IPv4 (::ffff:1.2.3.4) đổi về hai nhóm hex
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const b = ipv4Bytes(v4[1]);
    if (!b) return null;
    s = s.slice(0, -v4[1].length) + ((b[0] << 8) | b[1]).toString(16) + ":" + ((b[2] << 8) | b[3]).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const groups = [...head, ...Array(fill).fill("0"), ...tail];
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.flatMap((g) => {
    const n = parseInt(g, 16);
    return [n >> 8, n & 255];
  });
}

const inV4 = (b: number[], net: number[], bits: number) => {
  for (let i = 0; i < 4; i++) {
    const take = Math.max(0, Math.min(8, bits - i * 8));
    const mask = take === 0 ? 0 : (0xff << (8 - take)) & 0xff;
    if ((b[i] & mask) !== (net[i] & mask)) return false;
  }
  return true;
};

const V4_BLOCKED: [number[], number][] = [
  [[0, 0, 0, 0], 8],
  [[10, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10],
  [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16],
  [[172, 16, 0, 0], 12],
  [[192, 0, 0, 0], 24],
  [[192, 168, 0, 0], 16],
  [[198, 18, 0, 0], 15],
  [[224, 0, 0, 0], 4],
  [[240, 0, 0, 0], 4],
];

function blockedV4(b: number[]): boolean {
  return V4_BLOCKED.some(([net, bits]) => inV4(b, net, bits));
}

/** true nếu địa chỉ thuộc mạng nội bộ, loopback, link-local, multicast hay dải dành riêng. Địa chỉ không đọc được cũng coi là chặn. */
export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip.replace(/^\[|\]$/g, "").split("%")[0]);
  if (kind === 4) {
    const b = ipv4Bytes(ip);
    return !b || blockedV4(b);
  }
  if (kind !== 6) return true;
  const b = ipv6Bytes(ip);
  if (!b) return true;
  const zeros = (n: number) => b.slice(0, n).every((x) => x === 0);
  // IPv4 bọc trong IPv6 (::ffff:a.b.c.d): xét theo phần IPv4
  if (zeros(10) && b[10] === 0xff && b[11] === 0xff) return blockedV4(b.slice(12));
  // ::/96: gồm ::, ::1 và dạng IPv4 cũ (::a.b.c.d)
  if (zeros(12)) return true;
  // 64:ff9b::/96 (NAT64)
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b.slice(4, 12).every((x) => x === 0)) return true;
  if ((b[0] & 0xfe) === 0xfc) return true; // fc00::/7
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true; // fe80::/10
  if (b[0] === 0xff) return true; // ff00::/8
  return false;
}

// ---------- kiểm URL ----------

/** Luật 1: giao thức, tên đăng nhập, cổng. Ném TargetError("invalid_url") nếu sai. */
export function checkUrlShape(raw: string, extraPorts: number[] = []): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new TargetError("invalid_url");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new TargetError("invalid_url");
  if (u.username || u.password) throw new TargetError("invalid_url");
  if (u.port && u.port !== "80" && u.port !== "443" && !extraPorts.includes(Number(u.port))) throw new TargetError("invalid_url");
  if (!u.hostname) throw new TargetError("invalid_url");
  return u;
}

const bareHost = (u: URL) => u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");

/** Luật 2 và 3: tên máy và mọi địa chỉ nó phân giải ra. Trả về danh sách địa chỉ đã kiểm. */
async function checkHost(u: URL, deps: SafeDeps): Promise<LookupAddress[]> {
  const host = bareHost(u);
  const literal = isIP(host);
  if (literal) {
    if (isBlockedAddress(host)) throw new TargetError("forbidden_target");
    return [{ address: host, family: literal }];
  }
  const lower = host.toLowerCase();
  if (lower === "localhost" || !lower.includes(".") || BLOCKED_SUFFIX.test(lower)) throw new TargetError("forbidden_target");
  let addrs: LookupAddress[];
  try {
    addrs = await (deps.resolve ?? ((h: string) => dnsPromises.lookup(h, { all: true, verbatim: true })))(lower);
  } catch {
    throw new TargetError("dns");
  }
  if (!addrs.length) throw new TargetError("dns");
  if (addrs.some((a) => isBlockedAddress(a.address))) throw new TargetError("forbidden_target");
  return addrs;
}

/**
 * Kiểm URL do khách nhập trước khi làm gì khác.
 * Trả về "invalid_url" (luật 1), "forbidden_target" (luật 2, 3), "dns" (không phân giải được), hoặc null nếu được phép.
 * Tên máy và địa chỉ được xét trước cổng và tên đăng nhập: URL trỏ vào máy nội bộ luôn là forbidden_target
 * (ví dụ http://127.0.0.1:3100, http://db:5432), còn tên miền công khai sai cổng (example.com:8443) là invalid_url.
 */
export async function checkTarget(raw: string, deps: SafeDeps = {}): Promise<"invalid_url" | "forbidden_target" | "dns" | null> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "invalid_url";
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname) return "invalid_url";
  let hostErr: TargetError["code"] | null = null;
  try {
    await checkHost(u, deps);
  } catch (e) {
    if (!(e instanceof TargetError)) throw e;
    hostErr = e.code;
  }
  if (hostErr === "forbidden_target") return hostErr;
  try {
    checkUrlShape(raw, deps.extraPorts);
  } catch (e) {
    if (e instanceof TargetError) return e.code;
    throw e;
  }
  return hostErr;
}

// ---------- gọi một bước ----------

type StepResult = { status: number; headers: Record<string, string>; body: string; bytes: number };

function connectError(e: any): SafeFetchError {
  const code = String(e?.code ?? "");
  if (e instanceof TargetError) return e.code === "invalid_url" ? "connect" : e.code;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") return "dns";
  return "connect";
}

function oneRequest(u: URL, opts: SafeFetchOpts, deadline: number): Promise<StepResult> {
  return new Promise((resolve, reject) => {
    const host = bareHost(u);
    let timedOut = false;
    const literal = isIP(host) !== 0;
    // Phân giải và kiểm ngay trong lúc mở kết nối: socket nối đúng vào địa chỉ vừa được kiểm
    const lookup = (_h: string, o: any, cb: (...a: any[]) => void) => {
      checkHost(u, opts)
        .then((addrs) => {
          const list = addrs.map((a) => ({ address: opts.dial ? opts.dial(a.address) : a.address, family: a.family }));
          if (o?.all) cb(null, list);
          else cb(null, list[0].address, list[0].family);
        })
        .catch((err) => cb(err));
    };
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(
      {
        protocol: u.protocol,
        hostname: host,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        method: "GET",
        agent: false,
        ...(literal ? {} : { lookup: lookup as any, servername: host }),
        headers: {
          host: u.host,
          "user-agent": opts.userAgent ?? env.publicCheckUserAgent,
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-language": "vi,en;q=0.8",
          "accept-encoding": "gzip, deflate, br",
          connection: "close",
        },
      },
      (res) => {
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : String(v);
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          req.destroy();
          return resolve({ status, headers, body: "", bytes: 0 });
        }
        const enc = (headers["content-encoding"] ?? "").toLowerCase();
        let stream: Readable = res;
        if (enc.includes("br")) stream = res.pipe(createBrotliDecompress());
        else if (enc.includes("gzip")) stream = res.pipe(createGunzip());
        else if (enc.includes("deflate")) stream = res.pipe(createInflate());
        const max = opts.maxBytes ?? 1_500_000;
        const chunks: Buffer[] = [];
        let bytes = 0;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          req.destroy();
          // Hết giờ khi chưa đọc xong thân trang: báo hết giờ, không trả về trang cụt
          if (timedOut && bytes < max) return reject(Object.assign(new Error("timeout"), { code: "ETIMEDOUT_SW" }));
          resolve({ status, headers, body: new TextDecoder("utf-8").decode(Buffer.concat(chunks)), bytes });
        };
        stream.on("data", (c: Buffer) => {
          if (done) return;
          const room = max - bytes;
          if (c.length >= room) {
            chunks.push(c.subarray(0, room));
            bytes = max;
            // Đọc đủ giới hạn thì dừng, không tải phần còn lại
            return finish();
          }
          chunks.push(c);
          bytes += c.length;
        });
        stream.on("end", finish);
        // Lỗi giải nén hay mất kết nối giữa chừng: giữ phần đã đọc được
        stream.on("error", finish);
        res.on("aborted", finish);
      },
    );
    const left = deadline - Date.now();
    const timer = setTimeout(() => {
      timedOut = true;
      req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT_SW" }));
    }, Math.max(1, left));
    req.on("close", () => clearTimeout(timer));
    req.on("error", (e) => reject(e));
    req.end();
  });
}

/**
 * GET an toàn: chỉ http/https, chặn địa chỉ nội bộ ở mọi bước, tự đi theo tối đa 3 chuyển hướng,
 * hết giờ thì dừng, đọc tối đa maxBytes. Không bao giờ ném lỗi: lỗi nằm ở trường error.
 */
export async function safeFetch(url: string, opts: SafeFetchOpts = {}): Promise<FetchResult> {
  const started = Date.now();
  const deadline = started + (opts.timeoutMs ?? 5000);
  const redirects: { url: string; status: number }[] = [];
  const maxRedirects = opts.maxRedirects ?? 3;
  let current = url;
  const fail = (error: SafeFetchError): FetchResult => ({ url, finalUrl: current, status: 0, headers: {}, body: "", redirects, ms: Date.now() - started, bytes: 0, error });
  for (let i = 0; ; i++) {
    let u: URL;
    try {
      u = checkUrlShape(current, opts.extraPorts);
    } catch {
      // URL đầu tiên sai là lỗi của người gọi; URL ở bước chuyển hướng sai thì coi như không vào được
      return fail(i === 0 ? "invalid_url" : "forbidden_target");
    }
    try {
      // Kiểm trước khi gửi để báo đúng lý do; bước mở kết nối kiểm lại một lần nữa
      await checkHost(u, opts);
    } catch (e) {
      return fail(e instanceof TargetError ? (e.code === "invalid_url" ? "forbidden_target" : e.code) : "dns");
    }
    if (Date.now() >= deadline) return fail("timeout");
    let r: StepResult;
    try {
      r = await oneRequest(u, opts, deadline);
    } catch (e: any) {
      if (e?.code === "ETIMEDOUT_SW" || Date.now() >= deadline) return fail("timeout");
      return fail(connectError(e));
    }
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      redirects.push({ url: current, status: r.status });
      if (redirects.length > maxRedirects) return fail("too_many_redirects");
      try {
        current = new URL(r.headers.location, current).toString();
      } catch {
        return fail("connect");
      }
      continue;
    }
    return { url, finalUrl: current, status: r.status, headers: r.headers, body: r.body, redirects, ms: Date.now() - started, bytes: r.bytes };
  }
}
