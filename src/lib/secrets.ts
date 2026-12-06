// Mã hóa các khóa lưu trong database (API key, mã đăng nhập gói đăng ký) bằng AES-256-GCM.
// Khóa mã hóa lấy từ SECRETS_KEY, không có thì dùng AUTH_SECRET. Thiếu cả hai thì không cho lưu khóa trong app.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const source = () => process.env.SECRETS_KEY || process.env.AUTH_SECRET || "";
const key = () => createHash("sha256").update(`sw-secrets:${source()}`).digest();

export function canStoreSecrets(): boolean {
  return source().length >= 16;
}

export function seal(plain: string): string {
  if (!canStoreSecrets()) throw new Error("Máy chủ chưa có SECRETS_KEY hoặc AUTH_SECRET nên chưa lưu được khóa trong app.");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** Trả về null khi không giải mã được (đổi khóa mã hóa, dữ liệu hỏng). */
export function unseal(sealed: string | undefined | null): string | null {
  if (!sealed || !canStoreSecrets()) return null;
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Hiện 4 ký tự cuối để nhận ra khóa nào đang lưu, không lộ phần còn lại. */
export function maskSecret(plain: string): string {
  return plain.length > 8 ? `••••${plain.slice(-4)}` : "••••";
}
