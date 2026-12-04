import * as cheerio from "cheerio";
import { gunzipSync } from "node:zlib";
import { fetchUrl } from "../connectors/http";
import { normalizeUrl } from "./parse";

export type SitemapResult = {
  found: boolean;
  sources: { url: string; status: number; urls: number; error?: string }[];
  urls: string[];
  lastmod: Map<string, string>;
};

async function fetchSitemapBody(url: string): Promise<{ status: number; body: string }> {
  if (url.endsWith(".gz")) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (!res) return { status: 0, body: "" };
    const buf = Buffer.from(await res.arrayBuffer());
    try {
      return { status: res.status, body: gunzipSync(buf).toString("utf8") };
    } catch {
      return { status: res.status, body: buf.toString("utf8") };
    }
  }
  const r = await fetchUrl(url, { timeoutMs: 30000, maxBytes: 50_000_000 });
  return { status: r.status, body: r.body };
}

/** Đọc sitemap (kể cả sitemap index lồng nhau), tối đa `limit` URL. */
export async function loadSitemaps(candidates: string[], limit = 50000): Promise<SitemapResult> {
  const result: SitemapResult = { found: false, sources: [], urls: [], lastmod: new Map() };
  const queue = [...new Set(candidates)];
  const seen = new Set<string>();
  while (queue.length && result.urls.length < limit && seen.size < 60) {
    const sm = queue.shift()!;
    if (seen.has(sm)) continue;
    seen.add(sm);
    const { status, body } = await fetchSitemapBody(sm);
    if (status !== 200 || !/<(urlset|sitemapindex)/i.test(body)) {
      result.sources.push({ url: sm, status, urls: 0, error: status === 200 ? "không phải XML sitemap" : undefined });
      continue;
    }
    result.found = true;
    const $ = cheerio.load(body, { xml: true });
    const children = $("sitemapindex > sitemap > loc").map((_, e) => $(e).text().trim()).get();
    queue.push(...children);
    let count = 0;
    $("urlset > url").each((_, e) => {
      const loc = normalizeUrl($(e).find("loc").text().trim(), sm);
      if (!loc || result.urls.length >= limit) return;
      result.urls.push(loc);
      const lm = $(e).find("lastmod").text().trim();
      if (lm) result.lastmod.set(loc, lm);
      count++;
    });
    result.sources.push({ url: sm, status, urls: count });
  }
  result.urls = [...new Set(result.urls)];
  return result;
}
