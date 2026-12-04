// Đăng nhập nội bộ: cookie phiên ký HMAC. Dùng được trong proxy.ts và route handler.
// Bật khi có AUTH_SECRET. Đăng nhập bằng Google (giới hạn email/tên miền) hoặc mật khẩu chung.

export const SESSION_COOKIE = "sw_session";
export const OAUTH_COOKIE = "sw_oauth";
const SESSION_DAYS = 14;

export type Session = { email: string; name: string; exp: number };

const list = (v: string | undefined) =>
  (v ?? "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export const authConfig = {
  get secret() {
    return process.env.AUTH_SECRET || "";
  },
  get enabled() {
    return this.secret.length >= 16;
  },
  get googleClientId() {
    return process.env.GOOGLE_OAUTH_CLIENT_ID || "";
  },
  get googleClientSecret() {
    return process.env.GOOGLE_OAUTH_CLIENT_SECRET || "";
  },
  get google() {
    return Boolean(this.googleClientId && this.googleClientSecret);
  },
  get password() {
    return process.env.APP_PASSWORD || "";
  },
  get allowedEmails() {
    return list(process.env.AUTH_ALLOWED_EMAILS);
  },
  get allowedDomains() {
    return list(process.env.AUTH_ALLOWED_DOMAINS).map((d) => d.replace(/^@/, ""));
  },
  get appUrl() {
    return (process.env.APP_URL || "http://localhost:3100").replace(/\/$/, "");
  },
  get secureCookies() {
    return this.appUrl.startsWith("https://");
  },
};

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array | string) => Buffer.from(typeof buf === "string" ? buf : new Uint8Array(buf)).toString("base64url");

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(authConfig.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

/** So sánh không lộ thời gian. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sha256(s: string): Promise<string> {
  return b64url(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

export async function signSession(email: string, name: string): Promise<string> {
  const payload = b64url(JSON.stringify({ email, name, exp: Date.now() + SESSION_DAYS * 86400000 } satisfies Session));
  return `${payload}.${await hmac(payload)}`;
}

export async function readSession(value: string | undefined | null): Promise<Session | null> {
  if (!value || !authConfig.enabled) return null;
  const [payload, sig] = value.split(".");
  if (!payload || !sig || !safeEqual(sig, await hmac(payload))) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Session;
    return s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions(maxAgeSec = SESSION_DAYS * 86400) {
  return { httpOnly: true, sameSite: "lax" as const, secure: authConfig.secureCookies, path: "/", maxAge: maxAgeSec };
}

/** Chỉ cho chuyển hướng nội bộ sau đăng nhập. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/login") ? next : "/";
}
