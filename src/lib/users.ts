import { sql } from "./db";
import { authConfig } from "./auth";
import { currentUser } from "./session";

export type Role = "admin" | "member";
export type Access = { allowed: boolean; role: Role | null; source: "env" | "db" | "domain" | "password" | "dev" | null };

const DENY: Access = { allowed: false, role: null, source: null };
const norm = (e: string) => e.trim().toLowerCase();

/**
 * Ai được vào app:
 * - Email trong AUTH_ALLOWED_EMAILS (.env): quản trị viên cố định, không sửa được trong app.
 * - Email trong bảng app_users: theo vai trò đã gán; bị chặn thì không vào được.
 * - Email thuộc AUTH_ALLOWED_DOMAINS: thành viên.
 * - Phiên đăng nhập bằng mật khẩu chung: thành viên, khi APP_PASSWORD còn bật.
 */
export async function accessFor(email: string): Promise<Access> {
  const e = norm(email);
  if (e.endsWith("@password")) return authConfig.password ? { allowed: true, role: "member", source: "password" } : DENY;
  if (authConfig.allowedEmails.includes(e)) return { allowed: true, role: "admin", source: "env" };
  const [u] = await sql`select role, disabled from app_users where email = ${e}`;
  if (u) return u.disabled ? DENY : { allowed: true, role: u.role as Role, source: "db" };
  if (authConfig.allowedDomains.includes(e.split("@")[1] ?? "")) return { allowed: true, role: "member", source: "domain" };
  return DENY;
}

const cache = new Map<string, { a: Access; t: number }>();
/** Bản có cache 30 giây, dùng trong proxy cho mỗi request. */
export async function accessCached(email: string): Promise<Access> {
  const hit = cache.get(email);
  if (hit && Date.now() - hit.t < 30_000) return hit.a;
  const a = await accessFor(email);
  cache.set(email, { a, t: Date.now() });
  return a;
}
export function clearAccessCache() {
  cache.clear();
}

export async function recordLogin(email: string, name: string) {
  await sql`
    insert into app_users (email, name, role, last_login_at)
    values (${norm(email)}, ${name}, 'member', now())
    on conflict (email) do update set last_login_at = now(), name = coalesce(app_users.name, excluded.name)`;
}

/** Người đang dùng và quyền của họ. Chạy trên máy (chưa bật đăng nhập) coi như quản trị viên. */
export async function me(): Promise<{ email: string; name: string; access: Access } | null> {
  if (!authConfig.enabled) return { email: "dev@local", name: "Dev", access: { allowed: true, role: "admin", source: "dev" } };
  const s = await currentUser();
  if (!s) return null;
  return { email: s.email, name: s.name, access: await accessFor(s.email) };
}

export async function requireAdmin() {
  const u = await me();
  if (!u?.access.allowed || u.access.role !== "admin") throw new Error("Chỉ quản trị viên mới làm được việc này.");
  return u;
}
