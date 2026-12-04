import { sql } from "../db";
import { fetchUrl } from "../connectors/http";
import { parsePage, normalizeUrl } from "../crawler/parse";
import { backlinkSummary, backlinkNewLost, referringDomains } from "../connectors/dataforseo";

const strip = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").toLowerCase();

/** Kiểm một link đã đặt: trang nguồn còn link tới target không, có nofollow không. */
export async function verifyPlacedLink(id: number) {
  const [l] = await sql`select * from placed_links where id = ${id}`;
  if (!l) return null;
  const r = await fetchUrl(l.source_url, { timeoutMs: 25000 });
  let status = "error";
  let details: Record<string, unknown> = { http: r.status, checked_url: r.finalUrl };
  if (r.status === 200 && r.body) {
    const d = parsePage(r.body, r.finalUrl);
    const target = strip(normalizeUrl(l.target_url, l.target_url) ?? l.target_url);
    const targetHost = target.split("/")[0];
    const exact = d.links.filter((x) => strip(x.href) === target);
    const sameHost = d.links.filter((x) => strip(x.href).split("/")[0] === targetHost);
    const found = exact.length ? exact : sameHost;
    if (!found.length) status = "missing";
    else {
      const follow = found.find((x) => !x.nofollow);
      status = follow ? "live" : "nofollow";
      details = { ...details, matches: found.slice(0, 5).map((x) => ({ href: x.href, anchor: x.anchor, nofollow: x.nofollow })), exact: exact.length > 0 };
    }
    const robots = (d.metaRobots ?? "") + (r.headers["x-robots-tag"] ?? "");
    if (/noindex/i.test(robots)) details.source_noindex = true;
  } else {
    details.error = r.error ?? `HTTP ${r.status}`;
  }
  await sql`update placed_links set status = ${status}, last_checked = now(), details = ${sql.json(details as any)} where id = ${id}`;
  return status;
}

export async function refreshBacklinks(projectId: number, progress?: (m: string) => Promise<void>) {
  const [p] = await sql`select domain from projects where id = ${projectId}`;
  await progress?.("Lấy tổng quan backlink");
  const summary: Record<string, unknown> = await backlinkSummary(p.domain, projectId);
  await progress?.("Lấy tên miền trỏ về");
  try {
    summary.top_domains = await referringDomains(p.domain, projectId, 50);
  } catch (e: any) {
    summary.top_domains_error = e.message;
  }
  await progress?.("Lấy backlink mới và mất theo tuần");
  let newLost: unknown = null;
  try {
    const from = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    newLost = await backlinkNewLost(p.domain, projectId, from);
  } catch (e: any) {
    summary.new_lost_error = e.message;
  }
  await sql`insert into backlink_snapshots (project_id, summary, new_lost) values (${projectId}, ${sql.json(summary as any)}, ${newLost ? sql.json(newLost as any) : null})`;
}
