// Xử lý POST /api/public/check: kiểm khóa, đọc thân, giới hạn số lượt cùng lúc, chạy kiểm một trang.
// Tách khỏi route.ts để test được mà không cần Next.
import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "../env";
import { PublicCheckError, runPublicCheck, type PublicCheckResult } from "./run";

const MAX_BODY = 4096;
// Lượt có PageSpeed phần lớn là chờ Google (20 đến 50 giây), ít tốn CPU của VPS
const MAX_RUNNING = 3;
let running = 0;

export type HandlerDeps = {
  run?: (url: unknown) => Promise<PublicCheckResult>;
  token?: string;
};

const HEADERS = { "cache-control": "no-store" };
const fail = (error: string, status: number, extra: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...HEADERS, ...extra } });

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** So khóa trên bản băm để hai bên luôn cùng độ dài, không lộ thời gian. */
function tokenOk(given: string, expected: string): boolean {
  return timingSafeEqual(digest(given), digest(expected));
}

async function readBody(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function hostOf(url: unknown): string {
  try {
    const t = String(url ?? "").trim();
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`).hostname || "?";
  } catch {
    return "?";
  }
}

export async function handlePublicCheck(req: Request, deps: HandlerDeps = {}): Promise<Response> {
  const expected = deps.token ?? env.publicCheckToken;
  if (expected.length < 32) return fail("disabled", 503);

  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!m || !tokenOk(m[1].trim(), expected)) return fail("unauthorized", 401);

  const raw = await readBody(req).catch(() => null);
  if (raw === null) return fail("invalid_url", 400);
  let url: unknown;
  try {
    url = (JSON.parse(raw) as { url?: unknown })?.url;
  } catch {
    return fail("invalid_url", 400);
  }
  if (typeof url !== "string" || !url.trim() || url.length > 2000) return fail("invalid_url", 400);

  if (running >= MAX_RUNNING) return fail("busy", 429, { "retry-after": "10" });
  running++;
  const started = Date.now();
  const host = hostOf(url);
  try {
    const result = await (deps.run ?? runPublicCheck)(url);
    // Chỉ ghi tên máy đích, không ghi cả URL (có thể chứa tham số riêng của khách) và không ghi khóa
    console.log(`[public-check] host=${host} status=${result.status} ${Date.now() - started}ms`);
    return Response.json(result, { status: 200, headers: HEADERS });
  } catch (e) {
    if (e instanceof PublicCheckError) {
      console.log(`[public-check] host=${host} rejected=${e.code} ${Date.now() - started}ms`);
      return fail(e.code, e.code === "forbidden_target" ? 403 : 400);
    }
    console.error(`[public-check] host=${host} lỗi nội bộ ${Date.now() - started}ms: ${(e as Error)?.name ?? "Error"}`);
    return fail("internal", 500);
  } finally {
    running--;
  }
}
