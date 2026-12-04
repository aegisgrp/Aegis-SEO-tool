"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { authConfig } from "@/lib/auth";
import { requireAdmin, clearAccessCache } from "@/lib/users";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function back(q: Record<string, string>): never {
  clearAccessCache();
  revalidatePath("/users");
  redirect(`/users?${new URLSearchParams(q)}`);
}

export async function addUser(fd: FormData) {
  const admin = await requireAdmin();
  const emails = String(fd.get("emails") ?? "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const role = fd.get("role") === "admin" ? "admin" : "member";
  const bad = emails.filter((e) => !EMAIL.test(e));
  if (!emails.length || bad.length) back({ err: bad.length ? `Email không hợp lệ: ${bad.join(", ")}` : "Nhập ít nhất một email." });
  for (const e of emails) {
    await sql`insert into app_users (email, role, added_by) values (${e}, ${role}, ${admin.email})
      on conflict (email) do update set role = excluded.role, disabled = false`;
  }
  back({ ok: `Đã thêm ${emails.join(", ")}.` });
}

async function guardTarget(id: number, selfEmail: string) {
  const [u] = await sql`select email from app_users where id = ${id}`;
  if (!u) back({ err: "Không tìm thấy người dùng." });
  if (authConfig.allowedEmails.includes(u.email)) back({ err: "Quản trị viên cố định trong cấu hình máy chủ, không sửa được ở đây." });
  if (u.email === selfEmail) back({ err: "Không tự đổi quyền hay chặn chính mình." });
  return u.email as string;
}

export async function setRole(fd: FormData) {
  const admin = await requireAdmin();
  const id = Number(fd.get("id"));
  const role = fd.get("role") === "admin" ? "admin" : "member";
  const email = await guardTarget(id, admin.email);
  await sql`update app_users set role = ${role} where id = ${id}`;
  back({ ok: `${email}: ${role === "admin" ? "quản trị viên" : "thành viên"}.` });
}

export async function toggleDisabled(fd: FormData) {
  const admin = await requireAdmin();
  const id = Number(fd.get("id"));
  const email = await guardTarget(id, admin.email);
  const [u] = await sql`update app_users set disabled = not disabled where id = ${id} returning disabled`;
  back({ ok: `${email}: ${u.disabled ? "đã chặn, bị đăng xuất trong vòng 30 giây" : "đã mở lại"}.` });
}

export async function removeUser(fd: FormData) {
  const admin = await requireAdmin();
  const id = Number(fd.get("id"));
  const email = await guardTarget(id, admin.email);
  await sql`delete from app_users where id = ${id}`;
  back({ ok: `Đã xóa ${email} khỏi danh sách.` });
}
