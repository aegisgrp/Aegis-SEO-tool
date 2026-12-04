"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import {
  siteHost,
  requestVerificationToken,
  verifyAndCreateProperty,
  explainGoogleError,
  dnsInfo,
  type VerifyMethod,
} from "@/lib/google-connect";
import { checkGa4Tag, MEASUREMENT_ID } from "@/lib/ga4-setup";

function back(pid: number, q: Record<string, string>): never {
  revalidatePath(`/p/${pid}`, "layout");
  redirect(`/p/${pid}/google?${new URLSearchParams(q)}`);
}

async function syncSoon(pid: number) {
  if (!(await hasActiveJob("google.sync", pid))) await enqueue("google.sync", pid);
}

/** Lưu property Search Console app vừa tìm thấy. */
export async function useGscProperty(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const property = String(fd.get("property") ?? "").trim();
  if (!property) back(pid, { err: "Thiếu property." });
  await sql`update projects set gsc_property = ${property}, google_verify = null, google_checked_at = now() where id = ${pid}`;
  await syncSoon(pid);
  back(pid, { ok: `Đã kết nối Search Console (${property}). Đang tải dữ liệu 90 ngày gần nhất.` });
}

/** Lưu property GA4 app vừa tìm thấy. */
export async function useGa4Property(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const id = String(fd.get("property") ?? "").replace(/\D/g, "");
  if (!id) back(pid, { err: "Thiếu GA4 property ID." });
  await sql`update projects set ga4_property = ${id}, google_checked_at = now() where id = ${pid}`;
  await syncSoon(pid);
  back(pid, { ok: `Đã kết nối GA4 (property ${id}).` });
}

export async function disconnectGoogle(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const which = String(fd.get("which"));
  if (which === "gsc") await sql`update projects set gsc_property = null where id = ${pid}`;
  if (which === "ga4") await sql`update projects set ga4_property = null where id = ${pid}`;
  back(pid, { ok: "Đã bỏ kết nối." });
}

/** Bước 1 cách B: xin mã xác minh từ Google. */
export async function startVerification(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const method = (String(fd.get("method")) === "META" ? "META" : "DNS_TXT") as VerifyMethod;
  const [p] = await sql`select domain from projects where id = ${pid}`;
  try {
    const token = await requestVerificationToken(siteHost(p.domain), method, p.domain);
    await sql`update projects set google_verify = ${sql.json({ method, token, at: new Date().toISOString() })} where id = ${pid}`;
  } catch (e) {
    const x = explainGoogleError(e);
    back(pid, { err: x.message, ...(x.enableUrl ? { enable: x.enableUrl } : {}), tab: "create" });
  }
  back(pid, { tab: "create" });
}

export async function cancelVerification(fd: FormData) {
  const pid = Number(fd.get("pid"));
  await sql`update projects set google_verify = null where id = ${pid}`;
  back(pid, { tab: "create" });
}

/** Bước 3 cách B: xác minh và tạo property. */
export async function finishVerification(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const owners = String(fd.get("owners") ?? "").split(/[\s,;]+/).filter(Boolean);
  const [p] = await sql`select domain, google_verify from projects where id = ${pid}`;
  const v = p.google_verify as { method: VerifyMethod; token: string } | null;
  if (!v) back(pid, { err: "Chưa lấy mã xác minh.", tab: "create" });
  const host = siteHost(p.domain);

  if (v.method === "DNS_TXT") {
    const d = await dnsInfo(host);
    if (!d.googleTxt.includes(v.token)) {
      back(pid, { err: "Chưa thấy bản ghi TXT trên DNS. Nếu vừa thêm, chờ 5 đến 30 phút rồi bấm lại.", tab: "create" });
    }
  }
  let result: Awaited<ReturnType<typeof verifyAndCreateProperty>>;
  try {
    result = await verifyAndCreateProperty(host, v.method, p.domain, owners);
  } catch (e) {
    const x = explainGoogleError(e);
    back(pid, {
      err: /verif|token/i.test(x.message) ? `Google chưa xác minh được: ${x.message}` : x.message,
      ...(x.enableUrl ? { enable: x.enableUrl } : {}),
      tab: "create",
    });
  }
  await sql`update projects set gsc_property = ${result.property}, google_verify = null, google_checked_at = now() where id = ${pid}`;
  await syncSoon(pid);
  const ownerNote = result.ownersAdded.length
    ? ` Đã thêm ${result.ownersAdded.join(", ")} làm chủ sở hữu.`
    : result.ownerError
      ? ` Chưa thêm được chủ sở hữu: ${result.ownerError}`
      : "";
  back(pid, { ok: `Đã tạo và kết nối Search Console (${result.property}).${ownerNote} Dữ liệu có thể cần 1 đến 2 ngày mới hiện đủ.` });
}

function backGa4(pid: number, q: Record<string, string>): never {
  revalidatePath(`/p/${pid}`, "layout");
  redirect(`/p/${pid}/google?${new URLSearchParams({ ga: "new", ...q })}#ga4`);
}

/** Lưu Measurement ID và/hoặc kiểm tra mã trên website. */
export async function ga4Tag(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const id = String(fd.get("measurement_id") ?? "").trim().toUpperCase();
  const site = String(fd.get("site") ?? "");
  const keep: Record<string, string> = site ? { site } : {};
  if (id && !MEASUREMENT_ID.test(id)) backGa4(pid, { ...keep, err: "Measurement ID phải có dạng G-XXXXXXXXXX (lấy ở GA4 → Quản trị → Luồng dữ liệu)." });
  const [p] = await sql`select domain, ga4_measurement_id from projects where id = ${pid}`;
  if (id !== (p.ga4_measurement_id ?? "")) await sql`update projects set ga4_measurement_id = ${id || null}, ga4_tag_check = null where id = ${pid}`;
  if (fd.get("intent") === "check") {
    const result = await checkGa4Tag(p.domain, id || null);
    await sql`update projects set ga4_tag_check = ${sql.json(result)} where id = ${pid}`;
    backGa4(pid, keep);
  }
  backGa4(pid, { ...keep, ok: id ? `Đã lưu mã ${id}.` : "Đã xóa mã." });
}
