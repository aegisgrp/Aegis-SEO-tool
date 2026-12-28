// Một nơi duy nhất ghi và đọc "đề xuất" (bảng tasks): audit, từ khóa, thứ hạng, mạng xã hội, cơ hội SEO.
import { z } from "zod";
import { sql, num } from "./db";
import { askAI } from "./ai";
import { fetchUrl } from "./connectors/http";
import { CHECK_MAP } from "./checks/registry";
import { CHECK_GUIDE, type OwnerRole } from "./checks/guide";
import { EFFORT_VALUE, type Effort, type Severity } from "./checks/types";
import { detectSiteKind, SITE_KINDS, type SiteKind } from "./ga4-setup";

export type RecDetails = {
  why?: string;
  evidence?: { label: string; value: string }[];
  steps?: string[];
  verify?: string;
  examples?: { url: string; note?: string }[];
  gain_basis?: string;
  baseline?: Record<string, unknown>;
  result?: Record<string, unknown> | null;
};

export type RecInput = {
  projectId: number;
  source: string;
  ref: string;
  title: string;
  description?: string | null;
  pillar: string;
  kind?: "fix" | "opportunity" | "insight";
  impact: number;
  effort: Effort;
  affected?: number;
  owner?: OwnerRole;
  estGain?: number | null;
  details?: RecDetails;
};

export { PILLAR_LABEL, KIND_LABEL } from "./checks/guide";
const DEFAULT_OWNER: Record<string, OwnerRole> = { technical: "dev", content: "content", authority: "seo", measurement: "dev", social: "social", brand: "seo" };

const prio = (impact: number, effort: Effort) => Math.round((impact / EFFORT_VALUE[effort]) * 10) / 10;

/** Ghi một đề xuất. Việc đã đóng mà vấn đề quay lại thì mở lại ở trạng thái chờ duyệt. */
export async function upsertRecommendation(r: RecInput) {
  await sql`
    insert into tasks (project_id, source, source_ref, title, description, pillar, kind, impact, effort, priority, affected, owner_role, est_gain, details)
    values (${r.projectId}, ${r.source}, ${r.ref}, ${r.title}, ${r.description ?? null}, ${r.pillar}, ${r.kind ?? "fix"}, ${r.impact}, ${r.effort},
      ${prio(r.impact, r.effort)}, ${r.affected ?? 0}, ${r.owner ?? null}, ${r.estGain ?? null}, ${sql.json((r.details ?? {}) as any)})
    on conflict (project_id, source, source_ref) where source_ref is not null do update set
      title = excluded.title, description = excluded.description, pillar = excluded.pillar, kind = excluded.kind,
      impact = excluded.impact, effort = excluded.effort, priority = excluded.priority, affected = excluded.affected,
      owner_role = excluded.owner_role, est_gain = excluded.est_gain, details = tasks.details || excluded.details,
      status = case when tasks.status = 'done' then 'proposed' else tasks.status end,
      done_at = case when tasks.status = 'done' then null else tasks.done_at end,
      updated_at = now()`;
}

/**
 * Đóng các đề xuất không còn đúng. Chỉ đóng những mục đã được kiểm lại (evaluated):
 * nguồn dữ liệu không chạy được thì không đóng gì.
 */
export async function closeResolved(projectId: number, source: string, active: Set<string>, opts: { evaluated?: Set<string>; prefix?: string; note?: string } = {}) {
  const open = await sql`select id, source_ref from tasks where project_id = ${projectId} and source = ${source} and source_ref is not null and status not in ('done','rejected')`;
  let closed = 0;
  for (const t of open) {
    const ref = t.source_ref as string;
    if (opts.prefix && !ref.startsWith(opts.prefix)) continue;
    if (active.has(ref) || (opts.evaluated && !opts.evaluated.has(ref))) continue;
    await sql`update tasks set status = 'done', done_at = now(), description = coalesce(description,'') || ${opts.note ? `\n\n${opts.note}` : ""}, updated_at = now() where id = ${t.id}`;
    closed++;
  }
  return closed;
}

// ---------- Đọc đề xuất kèm đầy đủ chi tiết ----------

export type Rec = {
  id: number;
  source: string;
  ref: string | null;
  title: string;
  pillar: string;
  kind: string;
  status: string;
  phase: string | null;
  impact: number;
  effort: Effort;
  priority: number;
  affected: number;
  severity: Severity | null;
  owner: OwnerRole;
  why: string;
  steps: string[];
  /** Các bước do AI viết riêng cho loại website này (false: đang dùng hướng dẫn chung). */
  tailored: boolean;
  verify: string;
  evidence: { label: string; value: string }[];
  examples: { url: string; note?: string }[];
  estGain: number | null;
  gainBasis: string | null;
  baseline: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  doneAt: Date | null;
  approvedBy: string | null;
  approvedAt: Date | null;
};

const COVERAGE: Record<string, string> = {
  "URL is unknown to Google": "Google chưa biết tới trang này",
  "Discovered - currently not indexed": "Google đã phát hiện nhưng chưa đưa vào chỉ mục",
  "Crawled - currently not indexed": "Google đã đọc nhưng chưa đưa vào chỉ mục",
};

/** Diễn giải chi tiết một lỗi audit thành câu ngắn. */
export function detailText(d: any): string {
  if (!d || !Object.keys(d).length) return "";
  const parts: string[] = [];
  if (d.query && d.top_titles) return `tìm "${d.query}" không thấy website trong 10 kết quả đầu${d.title_missing?.length ? `; title thiếu "${[].concat(d.title_missing).join('", "')}"` : ""}`;
  if (d.coverage) parts.push(COVERAGE[d.coverage] ?? `Google báo: ${d.coverage}`);
  if (d.lcp_ms) parts.push(`tải nội dung chính ${(d.lcp_ms / 1000).toFixed(1)} giây (nên dưới 2,5 giây)`);
  if (d.length) parts.push(`dài ${d.length} ký tự`);
  if (d.reasons) parts.push(`URL ${[].concat(d.reasons).join(", ")}`);
  if (d.count && (d.title || d.description)) parts.push(`trùng ở ${d.count} trang`);
  if (parts.length) return parts.join("; ");
  if (Object.keys(d).every((k) => k === "other_tools" && !d[k]?.length)) return "";
  return Object.entries(d)
    .filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.slice(0, 5).map((x) => (typeof x === "object" ? JSON.stringify(x) : x)).join(", ") : typeof v === "object" ? JSON.stringify(v) : v}`)
    .join("; ")
    .slice(0, 220);
}

export async function loadRecommendations(projectId: number, opts: { statuses?: string[]; examples?: number } = {}): Promise<Rec[]> {
  const statuses = opts.statuses ?? ["proposed", "approved", "in_progress"];
  const rows = await sql`select * from tasks where project_id = ${projectId} and status = any(${statuses}) order by phase nulls last, priority desc, id`;
  const [p] = await sql`select site_kind from projects where id = ${projectId}`;
  const [run] = await sql`select id, pages_crawled from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  const auditRefs = rows.filter((t) => t.source === "audit" && t.source_ref).map((t) => t.source_ref as string);
  const steps = await loadSteps((p?.site_kind as SiteKind) ?? "other", auditRefs);
  const perCheck = new Map<string, { url: string; note?: string }[]>();
  if (run && auditRefs.length) {
    const ex = await sql`
      select check_id, page_url, details from (
        select i.check_id, i.page_url, i.details, row_number() over (partition by i.check_id order by pg.value_weight desc nulls last, i.page_url) as n
        from issues i left join pages pg on pg.run_id = i.run_id and pg.url = i.page_url
        where i.run_id = ${run.id} and i.check_id = any(${auditRefs})
      ) x where n <= ${opts.examples ?? 5}`;
    for (const e of ex) {
      const list = perCheck.get(e.check_id) ?? perCheck.set(e.check_id, []).get(e.check_id)!;
      if (e.page_url) list.push({ url: e.page_url, note: detailText(e.details) || undefined });
      else if (detailText(e.details)) list.push({ url: "", note: detailText(e.details) });
    }
  }
  return rows.map((t) => {
    const d = (t.details ?? {}) as RecDetails;
    const check = t.source === "audit" && t.source_ref ? CHECK_MAP.get(t.source_ref) : undefined;
    const guide = check ? CHECK_GUIDE[check.id] : undefined;
    const own = check ? steps.get(check.id) : undefined;
    const evidence = [...(d.evidence ?? [])];
    if (check && check.scope === "page" && run) evidence.unshift({ label: "Số trang gặp lỗi", value: `${t.affected}/${run.pages_crawled} trang đã quét` });
    else if (check && t.affected > 1) evidence.unshift({ label: "Số mục", value: String(t.affected) });
    return {
      id: t.id,
      source: t.source,
      ref: t.source_ref,
      title: t.title,
      pillar: t.pillar,
      kind: t.kind,
      status: t.status,
      phase: t.phase,
      impact: num(t.impact),
      effort: t.effort as Effort,
      priority: num(t.priority),
      affected: t.affected,
      severity: check?.severity ?? null,
      owner: (t.owner_role as OwnerRole) ?? guide?.owner ?? DEFAULT_OWNER[t.pillar] ?? "seo",
      why: d.why ?? check?.why ?? "",
      steps: d.steps?.length ? d.steps : own ?? (check ? [check.fix] : t.description ? [String(t.description).split("\n\n")[0]] : []),
      tailored: Boolean(d.steps?.length || own),
      verify: d.verify ?? guide?.verify ?? "",
      evidence,
      examples: d.examples ?? (check ? perCheck.get(check.id) ?? [] : []),
      estGain: t.est_gain == null ? null : num(t.est_gain),
      gainBasis: d.gain_basis ?? null,
      baseline: d.baseline ?? null,
      result: d.result ?? null,
      doneAt: t.done_at ?? null,
      approvedBy: t.approved_by,
      approvedAt: t.approved_at,
    } satisfies Rec;
  });
}

// ---------- Các bước chi tiết theo loại website (AI viết một lần, dùng chung mọi project) ----------

const stepKey = (kind: string, id: string) => `steps:v1:${kind}:${id}`;

export async function loadSteps(kind: SiteKind, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const rows = await sql`select key, content from ai_cache where key = any(${ids.map((i) => stepKey(kind, i))})`;
  for (const r of rows) out.set(String(r.key).split(":").pop()!, JSON.parse(r.content));
  return out;
}

/** Đoán loại website (WordPress, Next.js...) và lưu vào project. */
export async function detectProjectSiteKind(projectId: number): Promise<SiteKind> {
  const [p] = await sql`select domain, site_kind from projects where id = ${projectId}`;
  const res = await fetchUrl(p.domain).catch(() => null);
  const kind = res?.body ? detectSiteKind(res.body) : ((p.site_kind as SiteKind) ?? "other");
  await sql`update projects set site_kind = ${kind} where id = ${projectId}`;
  return kind;
}

/** Viết các bước cho những check chưa có trong cache. Không có Claude thì bỏ qua. */
export async function ensureSteps(projectId: number, kind: SiteKind, ids: string[]) {
  const known = await loadSteps(kind, ids);
  const missing = ids.filter((i) => !known.has(i) && CHECK_MAP.has(i));
  const label = SITE_KINDS.find((k) => k.id === kind)?.label ?? "không rõ";
  for (let i = 0; i < missing.length; i += 20) {
    const batch = missing.slice(i, i + 20);
    const res = await askAI({
      projectId,
      operation: "recommend.steps",
      system:
        "Bạn là chuyên gia SEO kỹ thuật viết hướng dẫn thực hiện cho người làm web và người viết nội dung ở Việt Nam. Với mỗi lỗi, viết 3 đến 6 bước cụ thể, làm được ngay, theo đúng nền tảng website được nêu (nêu tên menu, plugin, file hoặc đoạn mã khi cần). Mỗi bước một câu, bắt đầu bằng động từ. Không lặp lại lý do, không hứa kết quả xếp hạng, không bịa tên plugin. Nếu nền tảng là không rõ, viết hướng dẫn chung cho mọi nền tảng.",
      prompt: `Nền tảng website: ${label}\n\nCác lỗi:\n${JSON.stringify(batch.map((id) => ({ id, loi: CHECK_MAP.get(id)!.title, vi_sao: CHECK_MAP.get(id)!.why, huong_sua: CHECK_MAP.get(id)!.fix })))}`,
      schema: z.object({ items: z.array(z.object({ id: z.string(), steps: z.array(z.string()) })) }),
      effort: "low",
      maxTokens: 12000,
    });
    for (const it of res?.items ?? []) {
      if (!batch.includes(it.id) || !it.steps.length) continue;
      await sql`insert into ai_cache (key, content) values (${stepKey(kind, it.id)}, ${JSON.stringify(it.steps.slice(0, 7))})
        on conflict (key) do update set content = excluded.content, created_at = now()`;
    }
  }
}
