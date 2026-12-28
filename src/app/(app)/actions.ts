"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { enqueue, hasActiveJob } from "@/lib/jobs";
import { MARKETS } from "@/lib/connectors/dataforseo";

function normDomain(d: string) {
  let s = d.trim();
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  const u = new URL(s);
  return `${u.protocol}//${u.host}`;
}

function marketFields(fd: FormData) {
  const m = MARKETS[Number(fd.get("market") ?? 0)] ?? MARKETS[0];
  return { country: m.country, location_code: m.location_code, language_code: m.language_code };
}

export async function createProject(fd: FormData) {
  const m = marketFields(fd);
  const [p] = await sql`
    insert into projects (name, domain, country, location_code, language_code, device, start_date, brand_name, industry)
    values (${String(fd.get("name"))}, ${normDomain(String(fd.get("domain")))}, ${m.country}, ${m.location_code}, ${m.language_code},
      ${String(fd.get("device") ?? "mobile")}, ${String(fd.get("start_date") || new Date().toISOString().slice(0, 10))}, ${String(fd.get("brand_name") || "") || null}, ${String(fd.get("industry") || "").trim().slice(0, 120) || null})
    returning id`;
  const comps = String(fd.get("competitors") ?? "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  for (const c of comps) await sql`insert into competitors (project_id, domain) values (${p.id}, ${normDomain(c)}) on conflict do nothing`;
  if (fd.get("stage") === "prospect") await sql`update projects set ${sql(PROSPECT_DEFAULTS)} where id = ${p.id}`;
  else await defaultKpis(p.id);
  if (fd.get("run_audit")) await enqueue("audit.run", p.id);
  revalidatePath("/", "layout");
  redirect(`/p/${p.id}`);
}

// Khách tiềm năng: không chạy định kỳ, quét gọn, hạn mức nhỏ
const PROSPECT_DEFAULTS = { stage: "prospect", audit_schedule: "off", rank_schedule: "off", max_pages: 150, monthly_budget_usd: 5 };

// KPI mặc định theo proposal mẫu: tháng 4, 6, 8
async function defaultKpis(pid: number) {
  for (const [mi, t5, t10] of [[4, 5, 20], [6, 15, 40], [8, 30, 60]]) {
    await sql`insert into kpi_targets (project_id, month_index, top5_pct, top10_pct) values (${pid}, ${mi}, ${t5}, ${t10}) on conflict do nothing`;
  }
}

/** Khách tiềm năng đã ký: bật các việc định kỳ và KPI. */
export async function convertToClient(fd: FormData) {
  const id = Number(fd.get("id"));
  await sql`update projects set stage = 'client', audit_schedule = 'weekly', rank_schedule = 'weekly', max_pages = greatest(max_pages, 500),
    monthly_budget_usd = greatest(monthly_budget_usd, 20), start_date = current_date where id = ${id} and stage = 'prospect'`;
  await defaultKpis(id);
  revalidatePath("/", "layout");
  redirect(`/p/${id}`);
}

export async function updateProject(fd: FormData) {
  const id = Number(fd.get("id"));
  const marketIdx = fd.get("market");
  const m = marketIdx !== null && marketIdx !== "" ? marketFields(fd) : null;
  await sql`
    update projects set
      name = ${String(fd.get("name"))},
      domain = ${normDomain(String(fd.get("domain")))},
      device = ${String(fd.get("device"))},
      start_date = ${String(fd.get("start_date"))},
      gsc_property = ${String(fd.get("gsc_property") || "").trim() || null},
      ga4_property = ${String(fd.get("ga4_property") || "").trim() || null},
      monthly_budget_usd = ${Number(fd.get("monthly_budget_usd") || 20)},
      max_pages = ${Number(fd.get("max_pages") || 500)},
      crawl_rps = ${Number(fd.get("crawl_rps") || 2)},
      render_js = ${String(fd.get("render_js") || "auto")},
      audit_schedule = ${String(fd.get("audit_schedule") || "weekly")},
      rank_schedule = ${String(fd.get("rank_schedule") || "weekly")},
      brand_name = ${String(fd.get("brand_name") || "") || null},
      industry = ${String(fd.get("industry") || "").trim().slice(0, 120) || null},
      logo_url = ${String(fd.get("logo_url") || "") || null},
      notes = ${String(fd.get("notes") || "") || null}
    where id = ${id}`;
  if (m) await sql`update projects set country = ${m.country}, location_code = ${m.location_code}, language_code = ${m.language_code} where id = ${id}`;
  await sql`delete from competitors where project_id = ${id}`;
  for (const c of String(fd.get("competitors") ?? "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean)) {
    await sql`insert into competitors (project_id, domain) values (${id}, ${normDomain(c)}) on conflict do nothing`;
  }
  // Đối thủ bị gỡ thì gỡ luôn các kênh mạng xã hội của họ khỏi nhóm so sánh
  await sql`
    delete from social_profiles sp where sp.project_id = ${id} and sp.is_competitor and sp.owner is not null and not exists (
      select 1 from competitors c where c.project_id = ${id} and regexp_replace(regexp_replace(lower(c.domain), '^https?://', ''), '^www[.]', '') = sp.owner)`;
  await sql`delete from kpi_targets where project_id = ${id}`;
  for (const line of String(fd.get("kpi") ?? "").split("\n")) {
    const nums = line.match(/\d+(\.\d+)?/g)?.map(Number);
    if (nums && nums.length >= 3) {
      await sql`insert into kpi_targets (project_id, month_index, top5_pct, top10_pct) values (${id}, ${nums[0]}, ${nums[1]}, ${nums[2]}) on conflict do nothing`;
    }
  }
  revalidatePath(`/p/${id}`, "layout");
  redirect(`/p/${id}/settings?saved=1`);
}

export async function deleteProject(fd: FormData) {
  await sql`delete from projects where id = ${Number(fd.get("id"))}`;
  revalidatePath("/", "layout");
  redirect("/");
}

export async function runAudit(fd: FormData) {
  const id = Number(fd.get("projectId"));
  // Đang có audit chờ hoặc đang chạy thì không xếp thêm (tránh bấm nhiều lần)
  if (await hasActiveJob("audit.run", id)) redirect(`/p/${id}/audit`);
  const [r] = await sql`insert into crawl_runs (project_id, status) values (${id}, 'queued') returning id`;
  await enqueue("audit.run", id, { runId: r.id, ...(fd.get("maxPages") ? { maxPages: Number(fd.get("maxPages")) } : {}) });
  revalidatePath(`/p/${id}/audit`);
  redirect(`/p/${id}/audit`);
}

export async function retryJob(fd: FormData) {
  const id = Number(fd.get("jobId"));
  await sql`update jobs set status = 'queued', error = null, progress = 'Chạy lại', run_after = now() where id = ${id} and status = 'failed'`;
  revalidatePath("/jobs");
  revalidatePath("/p/[id]/log", "page");
}
