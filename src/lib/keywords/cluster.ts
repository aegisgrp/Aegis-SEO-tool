import { sql, num } from "../db";
import { assignPhases } from "../roadmap";
import { upsertRecommendation } from "../recommendations";
import { suggestPageType, type Intent, type Stage } from "./classify";
import { containment, fold, jaccard, tokens } from "./text";

export type KwForCluster = { id: number; keyword: string; volume: number | null; intent: string | null; stage: string | null };

function byVolume(a: KwForCluster, b: KwForCluster) {
  return (b.volume ?? -1) - (a.volume ?? -1) || a.keyword.length - b.keyword.length;
}

/** Gom theo độ trùng top 10 SERP: chung từ `minShared` URL trở lên thì về cùng cụm. Tham lam theo volume. */
export function clusterBySerp(kws: KwForCluster[], serps: Map<string, string[]>, minShared = 4): KwForCluster[][] {
  const withSerp = kws.filter((k) => (serps.get(k.keyword)?.length ?? 0) > 0).sort(byVolume);
  const assigned = new Set<number>();
  const groups: KwForCluster[][] = [];
  for (const head of withSerp) {
    if (assigned.has(head.id)) continue;
    assigned.add(head.id);
    const headUrls = new Set(serps.get(head.keyword)!);
    const g = [head];
    for (const k of withSerp) {
      if (assigned.has(k.id)) continue;
      const shared = serps.get(k.keyword)!.filter((u) => headUrls.has(u)).length;
      if (shared >= minShared) {
        g.push(k);
        assigned.add(k.id);
      }
    }
    groups.push(g);
  }
  return groups;
}

/** Gom theo từ ngữ khi chưa có SERP: cùng intent và chung phần lớn token với từ đầu cụm. */
export function clusterLexical(kws: KwForCluster[]): KwForCluster[][] {
  const sorted = [...kws].sort(byVolume);
  const toks = new Map(sorted.map((k) => [k.id, tokens(k.keyword)]));
  const assigned = new Set<number>();
  const groups: KwForCluster[][] = [];
  for (const head of sorted) {
    if (assigned.has(head.id)) continue;
    assigned.add(head.id);
    const ht = toks.get(head.id)!;
    const g = [head];
    for (const k of sorted) {
      if (assigned.has(k.id)) continue;
      if ((k.intent ?? "") !== (head.intent ?? "")) continue;
      const kt = toks.get(k.id)!;
      const sim = jaccard(ht, kt);
      const cont = ht.length >= 2 ? containment(ht, kt) : 0;
      if (sim >= 0.5 || (cont === 1 && kt.length - ht.length <= 2)) {
        g.push(k);
        assigned.add(k.id);
      }
    }
    groups.push(g);
  }
  return groups;
}

function mode<T>(xs: (T | null)[]): T | null {
  const m = new Map<T, number>();
  for (const x of xs) if (x != null) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Ghi kết quả gom cụm vào DB: dùng lại cụm cũ khi phần lớn từ khóa trùng, giữ trang đích nhập tay. */
export async function saveClusters(projectId: number, groups: KwForCluster[][]) {
  // Từ đã bị loại không thuộc cụm nào nữa, để cụm chỉ còn từ bị loại được xóa ở cuối
  await sql`update keywords set cluster_id = null where project_id = ${projectId} and status = 'rejected' and cluster_id is not null`;
  const existing = await sql`select id, name from clusters where project_id = ${projectId}`;
  const current = await sql`select id, cluster_id from keywords where project_id = ${projectId} and cluster_id is not null`;
  const clusterOf = new Map(current.map((r) => [r.id as number, r.cluster_id as number]));
  const used = new Set<number>();
  for (const g of groups) {
    const counts = new Map<number, number>();
    for (const k of g) {
      const c = clusterOf.get(k.id);
      if (c && !used.has(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    let cid = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!cid) cid = existing.find((e) => e.name === g[0].keyword && !used.has(e.id))?.id;
    const stage = mode(g.map((k) => k.stage)) as Stage | null;
    const intent = mode(g.map((k) => k.intent)) as Intent | null;
    const pageType = suggestPageType(g.map((k) => k.keyword), stage, intent);
    if (cid) {
      await sql`update clusters set name = ${g[0].keyword}, stage = ${stage}, page_type = coalesce(page_type, ${pageType}) where id = ${cid}`;
    } else {
      const [c] = await sql`insert into clusters (project_id, name, page_type, stage) values (${projectId}, ${g[0].keyword}, ${pageType}, ${stage}) returning id`;
      cid = c.id as number;
    }
    used.add(cid!);
    await sql`update keywords set cluster_id = ${cid!} where id = any(${g.map((k) => k.id)}::int[])`;
  }
  // Cụm không còn từ khóa nào: xóa (trừ cụm có trang đích nhập tay)
  await sql`
    delete from clusters c where c.project_id = ${projectId} and not c.landing_manual
      and not exists (select 1 from keywords k where k.cluster_id = c.id)`;
}

/**
 * Dò trang đích: so từ khóa trong cụm với URL slug, title, H1 của lần audit gần nhất (không dấu).
 * Cụm có trang đích nhập tay chỉ được kiểm lại xem URL còn trong lần crawl không.
 */
export async function detectLandings(projectId: number) {
  const [run] = await sql`select id from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  if (!run) return { checked: 0, found: 0 };
  const pages = await sql`
    select url, final_url, title, h1 from pages
    where run_id = ${run.id} and status = 200 and coalesce((data->>'indexable')::boolean, true)`;
  const docs = pages.map((p) => {
    let slug = "";
    try {
      slug = fold(decodeURIComponent(new URL(p.final_url ?? p.url).pathname).replace(/[-_/]+/g, " "));
    } catch {}
    return { url: (p.final_url ?? p.url) as string, slug, title: fold(p.title ?? ""), h1: fold((p.h1 ?? []).join(" ")) };
  });
  const urls = new Set(docs.map((d) => d.url.replace(/\/$/, "")));
  const clusters = await sql`select id, name, landing_url, landing_manual from clusters where project_id = ${projectId}`;
  const kws = await sql`select cluster_id, keyword, volume from keywords where project_id = ${projectId} and cluster_id is not null and status <> 'rejected'`;
  let found = 0;
  for (const c of clusters) {
    if (c.landing_manual) {
      const exists = !!c.landing_url && urls.has(String(c.landing_url).replace(/\/$/, ""));
      await sql`update clusters set landing_exists = ${exists} where id = ${c.id}`;
      if (exists) found++;
      continue;
    }
    const list = kws.filter((k) => k.cluster_id === c.id).sort((a, b) => num(b.volume) - num(a.volume)).slice(0, 15).map((k) => fold(k.keyword));
    if (!list.length) list.push(fold(c.name));
    let best: { url: string; score: number } | null = null;
    for (const d of docs) {
      let score = 0;
      for (const [i, k] of list.entries()) {
        const w = i === 0 ? 2 : 1;
        if (d.title.includes(k)) score += 2 * w;
        if (d.h1.includes(k)) score += 2 * w;
        if (d.slug.includes(k)) score += 1.5 * w;
      }
      // khớp gần: phần lớn token của từ đầu cụm có trong title/H1
      if (!score) {
        const ht = tokens(list[0]);
        const dt = tokens(`${d.title} ${d.h1}`);
        if (ht.length >= 2 && containment(ht, dt) >= 0.85) score = 1.5;
      }
      if (score > 0 && (!best || score > best.score)) best = { url: d.url, score };
    }
    if (best && best.score >= 1.5) {
      found++;
      await sql`update clusters set landing_url = ${best.url}, landing_exists = true where id = ${c.id}`;
    } else {
      await sql`update clusters set landing_url = null, landing_exists = false where id = ${c.id}`;
    }
  }
  return { checked: clusters.length, found };
}

/** Đầu việc "tạo trang" cho cụm chưa có trang đích; cụm đã có trang thì đóng việc. */
export async function syncClusterTasks(projectId: number) {
  const clusters = await sql`
    select c.id, c.name, c.page_type, c.stage, c.landing_exists,
      count(k.id)::int as n, coalesce(sum(k.volume),0)::int as vol,
      count(k.id) filter (where k.status = 'approved')::int as approved, coalesce(max(k.priority_score),0) as best
    from clusters c join keywords k on k.cluster_id = c.id and k.status <> 'rejected'
    where c.project_id = ${projectId}
    group by c.id`;
  const anyApproved = clusters.some((c) => c.approved > 0);
  for (const c of clusters) {
    const ref = `cluster:${c.id}`;
    const relevant = anyApproved ? c.approved > 0 : true;
    if (c.landing_exists) {
      await sql`update tasks set status = 'done', updated_at = now() where project_id = ${projectId} and source = 'keyword' and source_ref = ${ref} and status not in ('done','rejected')`;
      continue;
    }
    if (!relevant) {
      // Cụm không còn từ nào được duyệt: bỏ đề xuất tạo trang chưa ai duyệt; việc đã duyệt hoặc đang làm thì giữ để người làm tự quyết
      await sql`delete from tasks where project_id = ${projectId} and source = 'keyword' and source_ref = ${ref} and status = 'proposed'`;
      continue;
    }
    const effort = c.page_type === "service" || c.page_type === "industry" ? "L" : "M";
    const impact = Math.round((num(c.best) / 10) * (1 + Math.log10(num(c.vol) + 10)) * 10) / 10;
    await upsertRecommendation({
      projectId,
      source: "keyword",
      ref,
      title: `Tạo trang cho cụm "${c.name}"`,
      description: `Cụm có ${c.n} từ khóa, tổng volume ${c.vol}. Loại trang đề xuất: ${c.page_type ?? "chưa xác định"}. Tạo brief ở trang Nội dung.`,
      pillar: "content",
      kind: "opportunity",
      impact,
      effort,
      affected: c.n,
      owner: "content",
      details: {
        why: "Cụm từ khóa này có người tìm nhưng website chưa có trang nào trả lời, nên không thể có thứ hạng.",
        evidence: [{ label: "Số từ khóa trong cụm", value: String(c.n) }, { label: "Tổng lượt tìm mỗi tháng", value: String(c.vol) }],
        steps: ["Mở Nội dung, tạo brief cho cụm này.", "Viết trang theo brief, chuyên gia duyệt nội dung chuyên môn.", "Đăng trang, thêm link từ các trang liên quan, rồi gắn URL vào cụm từ khóa."],
        verify: "Cụm từ khóa đã có URL trang đích và trang trả về 200.",
      },
    });
  }
  // cụm đã bị xóa
  await sql`
    update tasks set status = 'done', updated_at = now()
    where project_id = ${projectId} and source = 'keyword' and source_ref like 'cluster:%' and status not in ('done','rejected')
      and substring(source_ref from 9)::int not in (select id from clusters where project_id = ${projectId})`;
  await assignPhases(projectId);
}

/** Top 10 URL của SERP gần nhất (30 ngày) cho từng từ khóa. */
export async function latestSerpUrls(projectId: number): Promise<Map<string, string[]>> {
  const rows = await sql`
    select distinct on (keyword) keyword, items from serp_snapshots
    where project_id = ${projectId} and fetched_at > now() - interval '30 days'
    order by keyword, fetched_at desc`;
  const m = new Map<string, string[]>();
  for (const r of rows) m.set(r.keyword, ((r.items ?? []) as { url: string; rank: number }[]).filter((i) => i.rank <= 10).map((i) => i.url));
  return m;
}
