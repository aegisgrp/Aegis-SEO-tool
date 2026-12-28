import { z } from "zod";
import { sql } from "@/lib/db";
import { features } from "@/lib/env";
import { crawlSite } from "@/lib/crawler/crawl";
import { closeBrowser } from "@/lib/crawler/render";
import { runPageSpeed, type PsiResult } from "@/lib/connectors/pagespeed";
import { gscInspectUrl, ga4KeyEventNames } from "@/lib/connectors/google";
import { askAI } from "@/lib/ai";
import { runChecks, computeScores } from "@/lib/checks/engine";
import { isIndexable, CHECK_MAP } from "@/lib/checks/registry";
import { GROUPS, type AuditContext, type Need } from "@/lib/checks/types";
import { pickTitlePages, type TitleSerp } from "@/lib/checks/title-query";
import { loadTitleSerps, TITLE_SERP_PAGES } from "@/lib/title-serp";
import { syncAuditTasks } from "@/lib/roadmap";
import { detectProjectSiteKind, ensureSteps } from "@/lib/recommendations";
import { collectSocialLinks } from "@/lib/social/discover";
import { enqueue } from "@/lib/jobs";
import type { Handler } from "../types";

export const auditRun: Handler = async (job, ctx) => {
  const projectId = job.project_id!;
  const [project] = await sql`select * from projects where id = ${projectId}`;
  if (!project) throw new Error("Project không tồn tại");

  let runId: number = job.payload.runId;
  if (!runId) {
    const [r] = await sql`insert into crawl_runs (project_id, status) values (${projectId}, 'queued') returning id`;
    runId = r.id;
  }
  await sql`update crawl_runs set status = 'running', started_at = now() where id = ${runId}`;

  try {
    const crawl = await crawlSite({
      domain: project.domain,
      maxPages: job.payload.maxPages ?? project.max_pages,
      rps: Number(project.crawl_rps),
      renderJs: project.render_js,
      device: project.device,
      onProgress: ctx.progress,
    });
    await closeBrowser();

    const pages = [...crawl.pages.values()];
    const available = new Set<Need>();

    // PageSpeed cho trang mẫu: trang chủ, 2 trang dịch vụ, 2 bài viết
    await ctx.progress("Đo Core Web Vitals (PageSpeed Insights)");
    const idx = pages.filter(isIndexable);
    const sample = [
      ...idx.filter((p) => p.pageType === "home").slice(0, 1),
      ...idx.filter((p) => p.pageType === "service").slice(0, 2),
      ...idx.filter((p) => p.pageType === "article").slice(0, 2),
    ];
    if (!sample.length && idx[0]) sample.push(idx[0]);
    const psi: PsiResult[] = [];
    const psiErrors: string[] = [];
    for (const p of sample) {
      const r = await runPageSpeed(p.finalUrl, project.device === "desktop" ? "desktop" : "mobile", projectId);
      if (!r.error) psi.push(r);
      else {
        psiErrors.push(r.error);
        if (/quota|429/i.test(r.error)) break;
      }
    }
    if (psi.length) available.add("psi");

    // Search Console: kiểm tra index cho tối đa 30 trang giá trị cao
    const gscInspections = new Map<string, { verdict?: string; coverageState?: string }>();
    if (features.google && project.gsc_property) {
      await ctx.progress("Đối chiếu trạng thái index với Search Console");
      const top = [...idx].sort((a, b) => b.value - a.value || b.inlinks - a.inlinks).slice(0, 30);
      try {
        for (const p of top) gscInspections.set(p.url, await gscInspectUrl(project.gsc_property, p.finalUrl, projectId));
        available.add("gsc");
      } catch (e: any) {
        await ctx.progress(`Search Console lỗi: ${e.message}`);
      }
    }
    let ga4KeyEvents: string[] | null = null;
    if (features.google && project.ga4_property) {
      try {
        ga4KeyEvents = await ga4KeyEventNames(project.ga4_property, projectId);
        available.add("ga4");
      } catch (e: any) {
        await ctx.progress(`GA4 lỗi: ${e.message}`);
      }
    }

    // Title so với cách người dùng tìm: lấy truy vấn và title các kết quả đang đứng đầu cho những trang giá trị cao nhất
    let titleSerp = new Map<string, TitleSerp>();
    let titleNotes: string[] = [];
    try {
      const picked = pickTitlePages(
        idx.map((p) => ({ url: p.url, pageType: p.pageType, value: p.value, inlinks: p.inlinks, lang: p.data!.lang, title: p.data!.title, h1: p.data!.h1, sample: p.data!.textSample })),
        project.language_code,
        TITLE_SERP_PAGES,
      );
      if (picked.length) {
        await ctx.progress(`So title của ${picked.length} trang với kết quả tìm kiếm`);
        const r = await loadTitleSerps(projectId, picked, { progress: ctx.progress });
        titleSerp = r.map;
        titleNotes = r.notes;
        if (titleSerp.size) available.add("serp");
      }
    } catch (e: any) {
      titleNotes = [`Chưa so được title với kết quả tìm kiếm: ${e.message}`];
    }

    const [bl] = await sql`select summary from backlink_snapshots where project_id = ${projectId} order by fetched_at desc limit 1`;
    if (bl) available.add("backlinks");
    // Chỉ chấm cụm có từ đã duyệt (giống việc trong lộ trình); cụm toàn từ ứng viên chưa phải mục tiêu của site
    const clusters = await sql`
      select c.name, c.landing_exists from clusters c where c.project_id = ${projectId}
        and exists (select 1 from keywords k where k.cluster_id = c.id and k.status = 'approved')`;
    if (clusters.length) available.add("keywords");
    const [pl] = await sql`select count(*)::int as total, count(*) filter (where status in ('missing','nofollow'))::int as missing from placed_links where project_id = ${projectId}`;
    const pri = await sql`
      select target_url as u from keywords where project_id = ${projectId} and status = 'approved' and target_url is not null
      union select landing_url from clusters where project_id = ${projectId} and landing_url is not null`;

    const actx: AuditContext = {
      crawl,
      project: { id: projectId, domain: project.domain, language_code: project.language_code, gsc_property: project.gsc_property, ga4_property: project.ga4_property },
      psi,
      gscInspections,
      ga4KeyEvents,
      backlinks: bl?.summary ?? null,
      clusters: clusters.map((c) => ({ name: c.name, landing_exists: c.landing_exists })),
      placedLinks: { total: pl.total, missing: pl.missing },
      priorityUrls: new Set(pri.map((r) => r.u)),
      titleSerp,
      available,
    };

    await ctx.progress("Chạy bộ check và chấm điểm");
    const { issues, results } = runChecks(actx);
    const scores = computeScores(results);

    // Lưu trang
    await ctx.progress("Lưu kết quả");
    const pageRows = pages.map((p) => ({
      run_id: runId,
      url: p.url,
      final_url: p.finalUrl,
      status: p.status,
      content_type: p.contentType.slice(0, 100),
      depth: p.depth,
      page_type: p.pageType,
      value_weight: p.value,
      title: p.data?.title ?? null,
      meta_description: p.data?.metaDescription ?? null,
      h1: p.data?.h1 ?? null,
      word_count: p.data?.wordCount ?? null,
      canonical: p.data?.canonicals[0] ?? null,
      robots_meta: [p.data?.metaRobots, p.xRobots].filter(Boolean).join(", ") || null,
      lang: p.data?.lang ?? null,
      inlinks: p.inlinks,
      load_ms: p.ms,
      size_bytes: p.bytes,
      text_hash: p.data?.textHash ?? null,
      data: sql.json({
        headings: p.data?.headings.slice(0, 60) ?? [],
        schema: p.data?.schemaTypes ?? [],
        hreflang: p.data?.hreflang ?? [],
        images: p.data?.images.length ?? 0,
        images_no_alt: p.data?.images.filter((i) => i.alt === null).length ?? 0,
        internal_links: p.data?.links.filter((l) => l.internal).length ?? 0,
        external_links: p.data?.links.filter((l) => !l.internal).length ?? 0,
        redirects: p.redirects,
        in_sitemap: p.inSitemap,
        blocked: p.blockedByRobots,
        indexable: isIndexable(p),
        analytics: p.data?.analytics ?? null,
        contact: p.data?.contactLinks ?? [],
        form: p.data?.hasForm ?? false,
        author: p.data?.author ?? false,
        date_modified: p.data?.dateModified ?? p.data?.datePublished ?? null,
        text_sample: p.data?.textSample.slice(0, 3000) ?? "",
      } as any),
    }));
    for (let i = 0; i < pageRows.length; i += 200) {
      await sql`insert into pages ${sql(pageRows.slice(i, i + 200) as any)} on conflict (run_id, url) do nothing`;
    }
    const issueRows = issues.map((x) => ({ run_id: runId, check_id: x.check_id, page_url: x.page_url, details: sql.json(x.details as any) }));
    for (let i = 0; i < issueRows.length; i += 500) {
      await sql`insert into issues ${sql(issueRows.slice(i, i + 500) as any)}`;
    }
    for (const r of psi) {
      await sql`insert into psi_results (run_id, project_id, url, strategy, perf_score, lcp_ms, inp_ms, cls, field_data)
        values (${runId}, ${projectId}, ${r.url}, ${r.strategy}, ${r.perfScore}, ${r.lcpMs}, ${r.inpMs}, ${r.cls}, ${r.fieldData})`;
    }

    const summary: Record<string, unknown> = {
      counts: scores.counts,
      origin: crawl.origin,
      https: crawl.https,
      robots: { found: crawl.robots.found, sitemaps: crawl.robots.sitemaps },
      sitemap: { found: crawl.sitemap.found, urls: crawl.sitemap.urls.length, sources: crawl.sitemap.sources },
      js_shell: crawl.jsShellDetected,
      truncated: crawl.truncated,
      indexable: idx.length,
      checks: results,
      available: [...available],
      psi_errors: [...new Set(psiErrors)].slice(0, 3),
      social_links: collectSocialLinks(crawl.pages.values()),
      title_serp: { checked: titleSerp.size, notes: titleNotes.slice(0, 3) },
    };

    // AI tóm tắt cho khách (nếu có key)
    try {
      const top = results
        .filter((r) => r.triggered && CHECK_MAP.get(r.id)!.severity !== "notice")
        .sort((a, b) => b.affectedValue - a.affectedValue)
        .slice(0, 12)
        .map((r) => `- ${CHECK_MAP.get(r.id)!.title}: ${r.affected} trang (${CHECK_MAP.get(r.id)!.severity})`);
      const ai = await askAI({
        projectId,
        operation: "audit.summary",
        system: "Bạn là chuyên gia SEO viết báo cáo cho chủ doanh nghiệp Việt Nam. Viết ngắn, rõ, không thuật ngữ khó, không phóng đại. Chỉ dùng số liệu được cung cấp.",
        prompt: `Website: ${crawl.origin}\nĐiểm sức khỏe: ${scores.score} / 100\nĐiểm từng nhóm: ${Object.entries(scores.groups)
          .map(([g, v]) => `${GROUPS[g as keyof typeof GROUPS].label}: ${v.score ?? "chưa chấm"}`)
          .join("; ")}\nLỗi chặn: ${scores.blockers.join(", ") || "không"}\nVấn đề chính:\n${top.join("\n")}\n\nViết: (1) tóm tắt 3 câu tình trạng site, (2) 3 việc nên làm trước, mỗi việc một câu nêu lợi ích.`,
        schema: z.object({ summary: z.string(), priorities: z.array(z.string()) }),
        effort: "low",
        maxTokens: 4000,
      });
      if (ai) summary.ai = ai;
    } catch (e: any) {
      summary.ai_error = e.message;
    }

    await sql`
      update crawl_runs set status = 'done', finished_at = now(), pages_crawled = ${pages.length}, rendered = ${crawl.rendered},
        score = ${scores.score}, group_scores = ${sql.json(scores.groups as any)}, coverage = ${scores.coverage},
        blockers = ${sql.json(scores.blockers)}, summary = ${sql.json(summary as any)}
      where id = ${runId}`;

    await syncAuditTasks(projectId, results);
    // Viết sẵn các bước làm theo loại website cho những lỗi vừa tìm thấy (không chặn audit nếu lỗi)
    try {
      const kind = await detectProjectSiteKind(projectId);
      await ensureSteps(projectId, kind, results.filter((r) => r.triggered && CHECK_MAP.get(r.id)?.severity !== "notice").map((r) => r.id));
    } catch { /* bỏ qua */ }
    // Lần quét đầu: tự tìm kênh mạng xã hội từ website (miễn phí) để người dùng xác nhận
    const [known] = await sql`select count(*)::int as n from social_profiles where project_id = ${projectId}`.catch(() => [{ n: 1 }]);
    if (!known.n) await enqueue("brand.discover", projectId);
    await ctx.progress(`Xong: ${pages.length} trang, điểm ${scores.score ?? "chưa chấm"}`);
  } catch (e: any) {
    await sql`update crawl_runs set status = 'failed', finished_at = now(), error = ${String(e.message ?? e)} where id = ${runId}`;
    await closeBrowser();
    throw e;
  }
};
