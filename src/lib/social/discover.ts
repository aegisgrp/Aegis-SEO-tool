// Tìm kênh mạng xã hội của thương hiệu từ chính website của họ (miễn phí). Người dùng xác nhận trước khi quét.
import { sql } from "../db";
import { fetchUrl } from "../connectors/http";
import { classifySocialUrl, findSocialLinks, type SocialLink } from "./urls";

/** Gom link mạng xã hội từ các trang đã crawl: link ở chân trang xuất hiện trên nhiều trang nên đáng tin hơn. */
export function collectSocialLinks(pages: Iterable<{ url: string; data?: { links?: { href: string; internal: boolean }[] } | null }>): { url: string; platform: string; pages: number }[] {
  const seen = new Map<string, { link: SocialLink; pages: Set<string> }>();
  for (const p of pages) {
    for (const l of p.data?.links ?? []) {
      if (l.internal) continue;
      const link = classifySocialUrl(l.href);
      if (!link) continue;
      const key = `${link.platform}:${link.url.toLowerCase()}`;
      (seen.get(key) ?? seen.set(key, { link, pages: new Set() }).get(key)!).pages.add(p.url);
    }
  }
  return [...seen.values()].map((s) => ({ url: s.link.url, platform: s.link.platform, pages: s.pages.size })).sort((a, b) => b.pages - a.pages).slice(0, 40);
}

export async function discoverProfiles(projectId: number): Promise<{ found: number; added: number }> {
  const [p] = await sql`select domain from projects where id = ${projectId}`;
  const [run] = await sql`select summary->'social_links' as links from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  const found = new Map<string, { link: SocialLink; pages: number }>();
  for (const l of (run?.links ?? []) as { url: string; pages: number }[]) {
    const link = classifySocialUrl(l.url);
    if (link) found.set(`${link.platform}:${link.url.toLowerCase()}`, { link, pages: l.pages });
  }
  // Đọc thêm trang chủ: bắt cả link trong dữ liệu có cấu trúc (sameAs) mà crawler không lưu
  const home = await fetchUrl(p.domain.startsWith("http") ? p.domain : `https://${p.domain}`).catch(() => null);
  for (const link of home?.body ? findSocialLinks(home.body) : []) {
    const key = `${link.platform}:${link.url.toLowerCase()}`;
    if (!found.has(key)) found.set(key, { link, pages: 1 });
  }
  let added = 0;
  for (const { link, pages } of found.values()) {
    const r = await sql`
      insert into social_profiles (project_id, platform, url, handle, status, found_via, seen_pages)
      values (${projectId}, ${link.platform}, ${link.url}, ${link.handle}, 'suggested', 'website', ${pages})
      on conflict (project_id, platform, url) do update set seen_pages = excluded.seen_pages, updated_at = now()
      returning (xmax = 0) as inserted`;
    if (r[0]?.inserted) added++;
  }
  return { found: found.size, added };
}

/** Tên hiển thị của một đối thủ: tên miền không có giao thức và www. */
export const peerName = (domain: string) => domain.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/.*$/, "").toLowerCase();

/**
 * Tìm kênh mạng xã hội của một đối thủ từ trang chủ của họ (miễn phí). Kênh tìm thấy được tính vào nhóm so sánh ngay,
 * người dùng gỡ kênh sai nếu có.
 */
export async function discoverPeer(projectId: number, domain: string): Promise<{ found: number; added: number; error?: string }> {
  const owner = peerName(domain);
  const home = await fetchUrl(domain.startsWith("http") ? domain : `https://${domain}`, { timeoutMs: 15000 }).catch((e) => ({ body: "", error: String(e?.message ?? e) }) as { body: string; error?: string });
  if (!home.body) return { found: 0, added: 0, error: home.error ?? "Không đọc được trang chủ" };
  const links = findSocialLinks(home.body).filter((l) => l.platform !== "gmaps" && l.platform !== "zalo");
  let added = 0;
  for (const link of links) {
    const r = await sql`
      insert into social_profiles (project_id, platform, url, handle, status, found_via, is_competitor, owner)
      values (${projectId}, ${link.platform}, ${link.url}, ${link.handle}, 'confirmed', 'website', true, ${owner})
      on conflict (project_id, platform, url) do nothing returning id`;
    if (r.length) added++;
  }
  return { found: links.length, added };
}
