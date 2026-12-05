"use server";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { me } from "@/lib/users";
import { classifySocialUrl } from "@/lib/social/urls";
import { PLATFORMS, type Manual, type Platform } from "@/lib/social/types";

const back = (pid: number) => revalidatePath(`/p/${pid}/brand`);

export async function setProfileStatus(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const status = String(fd.get("status"));
  if (!["confirmed", "rejected", "suggested"].includes(status)) return;
  await sql`update social_profiles set status = ${status}, updated_at = now() where id = ${Number(fd.get("profileId"))} and project_id = ${pid}`;
  back(pid);
}

export async function removeProfile(fd: FormData) {
  const pid = Number(fd.get("pid"));
  await sql`delete from social_profiles where id = ${Number(fd.get("profileId"))} and project_id = ${pid}`;
  back(pid);
}

export async function addProfile(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const raw = String(fd.get("url") ?? "").trim();
  const chosen = String(fd.get("platform") ?? "");
  if (!raw) return;
  const link = classifySocialUrl(raw);
  const platform = (chosen && chosen in PLATFORMS ? chosen : link?.platform) as Platform | undefined;
  if (!platform) throw new Error("Chưa nhận ra đây là kênh nào. Chọn nền tảng ở ô bên cạnh rồi thêm lại.");
  const url = link && link.platform === platform ? link.url : raw.startsWith("http") ? raw : `https://${raw}`;
  await sql`
    insert into social_profiles (project_id, platform, url, handle, status, found_via)
    values (${pid}, ${platform}, ${url.slice(0, 500)}, ${link?.platform === platform ? link.handle : null}, 'confirmed', 'manual')
    on conflict (project_id, platform, url) do update set status = 'confirmed', updated_at = now()`;
  back(pid);
}

const number = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(/\s/g, "");
  if (!s) return undefined;
  // "12.500" và "12,500" là nghìn; "0,15" và "4.6" là số thập phân
  const norm = /^\d{1,3}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, "") : s.replace(",", ".");
  const n = Number(norm);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

export async function saveManual(fd: FormData) {
  const pid = Number(fd.get("pid"));
  const manual: Manual = {
    followers: number(fd.get("followers")),
    posts_per_month: number(fd.get("posts_per_month")),
    engagement_rate: number(fd.get("engagement_rate")),
    rating: number(fd.get("rating")),
    reviews: number(fd.get("reviews")),
  };
  for (const k of Object.keys(manual) as (keyof Manual)[]) if (manual[k] === undefined) delete manual[k];
  if (manual.rating != null && manual.rating > 5) throw new Error("Số sao tối đa là 5.");
  await sql`update social_profiles set manual = ${sql.json(manual as any)}, updated_at = now() where id = ${Number(fd.get("profileId"))} and project_id = ${pid}`;
  back(pid);
}

export async function startDiscover(fd: FormData) {
  const pid = Number(fd.get("pid"));
  if (!(await hasActiveJob("brand.discover", pid))) await enqueue("brand.discover", pid);
  back(pid);
}

export async function startScan(fd: FormData) {
  const pid = Number(fd.get("pid"));
  if (await hasActiveJob("brand.scan", pid)) return back(pid);
  const user = await me();
  const [s] = await sql`insert into brand_scans (project_id, created_by) values (${pid}, ${user?.name ?? null}) returning id`;
  await enqueue("brand.scan", pid, { scanId: s.id });
  back(pid);
}
