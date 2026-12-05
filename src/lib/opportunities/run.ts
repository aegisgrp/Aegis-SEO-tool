// Chạy các bộ dò cơ hội trên dữ liệu đã đồng bộ, ghi thành đề xuất và đo lại kết quả của việc đã xong.
import { sql, num } from "../db";
import { features } from "../env";
import { rankedKeywords, type Market } from "../connectors/dataforseo";
import { upsertRecommendation } from "../recommendations";
import { assignPhases } from "../roadmap";
import { syncGscPages } from "./sync";
import { striking, decay, cannibal, lowCtr, gap, brandTokens, impactOf, resolveStale, canMeasure, coolingDown, PREFIX, type Opp, type PQ, type PageRow, type GapInput } from "./detect";

const SOURCE = "opportunity";
const KEEP = { striking: 8, decay: 6, cannibal: 5, lowctr: 5 };
const ALL = 1000;

type Progress = (msg: string) => Promise<void>;

export async function detectOpportunities(projectId: number, opts: { gap?: boolean; refresh?: boolean }, progress: Progress) {
  const [p] = await sql`select name, brand_name, domain, gsc_property, location_code, language_code, device from projects where id = ${projectId}`;
  if (!p) throw new Error("Không tìm thấy project");

  let ends = await sql`select distinct period_end::text as d from gsc_pages where project_id = ${projectId} order by d desc limit 2`;
  const stale = !ends.length || Date.now() - new Date(`${ends[0].d}T00:00:00Z`).getTime() > 4 * 86400000;
  if (opts.refresh && stale && features.google && p.gsc_property) {
    await progress("Lấy số liệu Search Console theo trang");
    await syncGscPages(projectId, p.gsc_property);
    ends = await sql`select distinct period_end::text as d from gsc_pages where project_id = ${projectId} order by d desc limit 2`;
  }

  const found: Opp[] = [];
  const active = new Set<string>();
  const evaluated: string[] = [];
  let siteClicks = 0;
  const existing = await sql`select source_ref as ref, status, done_at from tasks where project_id = ${projectId} and source = ${SOURCE} and source_ref is not null`;
  const state = new Map(existing.map((t) => [t.ref as string, t]));
  const isOpen = (ref: string) => ["proposed", "approved", "in_progress"].includes(state.get(ref)?.status);
  // Giữ N cơ hội lớn nhất và những cơ hội đang mở; phần còn lại vẫn tính là "còn đúng" để không bị đóng nhầm
  const take = (list: Opp[], keep: number) => {
    for (const o of list) active.add(o.ref);
    found.push(...list.filter((o, i) => i < keep || isOpen(o.ref)));
  };

  if (ends.length) {
    await progress("Phân tích số liệu Search Console");
    const cur = ends[0].d as string;
    const pq: PQ[] = (await sql`select page, query, clicks, impressions, position from gsc_page_queries where project_id = ${projectId} and period_end = ${cur}`).map((r) => ({ page: r.page, query: r.query, clicks: r.clicks, impressions: r.impressions, position: num(r.position) }));
    const pages = async (d: string): Promise<PageRow[]> => (await sql`select page, clicks, impressions, position from gsc_pages where project_id = ${projectId} and period_end = ${d}`).map((r) => ({ page: r.page, clicks: r.clicks, impressions: r.impressions, position: num(r.position) }));
    const curPages = await pages(cur);
    siteClicks = curPages.reduce((a, r) => a + r.clicks, 0);
    const tokens = brandTokens(p.brand_name ?? p.name, p.domain);
    const decayed = ends[1] ? decay(curPages, await pages(ends[1].d), cur, { minPrevClicks: 10, drop: 0.3, max: ALL }) : [];
    if (ends[1]) {
      take(decayed, KEEP.decay);
      evaluated.push(PREFIX.decay);
    }
    // Trang đang tụt đã có đề xuất "làm mới", không đề xuất thêm "đẩy lên top" cho cùng trang đó
    const refreshing = new Set(decayed.map((o) => o.ref.slice(PREFIX.decay.length)));
    take(striking(pq, curPages, tokens, cur, { minImpressions: 20, max: ALL }).filter((o) => !refreshing.has(o.ref.slice(PREFIX.striking.length))), KEEP.striking);
    take(lowCtr(pq, curPages, tokens, cur, { minImpressions: 80, max: ALL }), KEEP.lowctr);
    take(cannibal(pq, tokens, { minImpressions: 30, share: 0.2, max: ALL }), KEEP.cannibal);
    evaluated.push(PREFIX.striking, PREFIX.lowctr, PREFIX.cannibal);
  }

  if (opts.gap && features.dataforseo) {
    const comps = await sql`select domain from competitors where project_id = ${projectId} order by id limit 3`;
    if (comps.length) {
      try {
        await progress("So từ khóa với đối thủ");
        const m: Market = { location_code: p.location_code, language_code: p.language_code, device: p.device };
        const ours = new Set((await rankedKeywords(p.domain, m, projectId, 300)).map((k) => k.keyword.toLowerCase()));
        for (const r of await sql`select distinct query from gsc_page_queries where project_id = ${projectId} and position <= 20`) ours.add(String(r.query).toLowerCase());
        const items: GapInput[] = [];
        for (const c of comps) {
          for (const k of await rankedKeywords(c.domain, m, projectId, 200)) {
            if (k.rankPosition != null && k.volume != null) items.push({ keyword: k.keyword, volume: k.volume, competitor: c.domain, position: k.rankPosition });
          }
        }
        take(gap(items, ours), 1);
        evaluated.push(PREFIX.gap);
      } catch (e: any) {
        await progress(`Không so được với đối thủ: ${String(e.message).slice(0, 120)}`);
      }
    }
  }

  let written = 0;
  for (const o of found) {
    const cur = state.get(o.ref);
    // Việc vừa xong thì chờ đo kết quả; việc người dùng đã bỏ thì không đề xuất lại
    if (cur && (cur.status === "rejected" || coolingDown(cur.status, cur.done_at))) continue;
    await upsertRecommendation({
      projectId,
      source: SOURCE,
      ref: o.ref,
      title: o.title,
      description: o.details.why,
      pillar: "content",
      kind: "opportunity",
      impact: impactOf(o, siteClicks),
      effort: o.effort,
      owner: o.owner,
      estGain: o.estGain,
      // Cơ hội mở lại thì xóa kết quả đo của lần trước
      details: { ...o.details, result: null },
    });
    written++;
  }

  const today = new Date().toLocaleDateString("vi-VN");
  let closed = 0;
  for (const s of resolveStale(existing.map((t) => ({ ref: t.ref as string, status: t.status as string })), active, evaluated)) {
    const note = `\n\nTự đóng ngày ${today}: số liệu Search Console không còn cho thấy cơ hội này.`;
    if (s.to === "remove") {
      await sql`delete from tasks where project_id = ${projectId} and source = ${SOURCE} and source_ref = ${s.ref} and status = 'proposed'`;
    } else {
      await sql`update tasks set status = 'done', done_at = now(), description = coalesce(description, '') || ${note}, updated_at = now()
        where project_id = ${projectId} and source = ${SOURCE} and source_ref = ${s.ref}`;
    }
    closed++;
  }

  const measured = ends.length ? await measureResults(projectId, ends[0].d as string) : 0;
  if (written || closed) await assignPhases(projectId);
  return { written, closed, measured, hasData: ends.length > 0 };
}

/** Việc đã xong đủ 28 ngày: ghi lại số liệu của trang ở kỳ mới nhất để so với mốc trước khi làm. */
export async function measureResults(projectId: number, periodEnd: string): Promise<number> {
  const rows = await sql`select id, done_at, details from tasks where project_id = ${projectId} and source = ${SOURCE} and status = 'done' and done_at is not null`;
  let n = 0;
  for (const t of rows) {
    const d = (t.details ?? {}) as any;
    if (d.result || !d.baseline?.page || !canMeasure(new Date(t.done_at), periodEnd)) continue;
    const [r] = await sql`select clicks, impressions, position from gsc_pages where project_id = ${projectId} and period_end = ${periodEnd} and page = ${d.baseline.page}`;
    const result = r ? { clicks: r.clicks, impressions: r.impressions, position: Math.round(num(r.position) * 10) / 10, period_end: periodEnd } : { clicks: 0, impressions: 0, position: null, period_end: periodEnd };
    await sql`update tasks set details = details || ${sql.json({ result } as any)} where id = ${t.id}`;
    n++;
  }
  return n;
}
