import type { Manual, Metrics, Post, ProfileData } from "./types";

const DAY = 86400000;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (n: number | null, d = 2) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

const host = (u: string) => {
  try {
    return new URL(u.startsWith("http") ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

/** Số bài mỗi tháng: đếm trong 30 ngày nếu dữ liệu phủ đủ 30 ngày, nếu không thì suy từ khoảng thời gian có dữ liệu. */
export function postsPerMonth(posts: Post[], now: Date): number | null {
  const times = posts.map((p) => (p.date ? new Date(p.date).getTime() : NaN)).filter((t) => !Number.isNaN(t) && t <= now.getTime() + DAY);
  if (!times.length) return null;
  const oldest = Math.min(...times);
  const spanDays = (now.getTime() - oldest) / DAY;
  if (spanDays >= 30) return times.filter((t) => now.getTime() - t <= 30 * DAY).length;
  if (times.length < 3) return times.length;
  return Math.round((times.length / Math.max(spanDays, 7)) * 30 * 10) / 10;
}

export function computeMetrics(d: ProfileData | null, manual: Manual, siteDomain: string, now = new Date()): Metrics {
  const posts = d?.posts ?? [];
  const used: string[] = [];
  const pick = <K extends keyof Manual>(k: K, auto: number | null): number | null => {
    const v = manual[k];
    if (typeof v === "number" && Number.isFinite(v)) {
      used.push(k);
      return v;
    }
    return auto;
  };
  const followers = pick("followers", d?.followers ?? null);
  const dated = posts.filter((p) => p.date);
  const last = dated.length ? Math.max(...dated.map((p) => new Date(p.date!).getTime())) : null;
  const eng = posts.filter((p) => p.likes != null || p.comments != null || p.shares != null).map((p) => (p.likes ?? 0) + (p.comments ?? 0) + (p.shares ?? 0));
  const avgEngagement = d?.noEngagement ? null : avg(eng);
  const views = posts.map((p) => p.views).filter((v): v is number => v != null && v > 0);
  const avgViews = avg(views);
  const erAuto = avgEngagement != null && followers ? (avgEngagement / followers) * 100 : null;
  const site = host(siteDomain);
  return {
    followers,
    postsPerMonth: pick("posts_per_month", postsPerMonth(posts, now)),
    engagementRate: round(pick("engagement_rate", erAuto)),
    viewRate: round(avgEngagement != null && avgViews ? (avgEngagement / avgViews) * 100 : null),
    avgEngagement: round(avgEngagement, 1),
    avgViews: round(avgViews, 0),
    lastPostDays: last == null ? null : Math.max(0, Math.floor((now.getTime() - last) / DAY)),
    postsAnalyzed: posts.length,
    rating: pick("rating", d?.rating ?? null),
    reviews: pick("reviews", d?.reviews ?? null),
    hasBio: d ? Boolean(d.bio && d.bio.trim().length >= 20) : null,
    linksToSite: d ? (d.website ? host(d.website) === site || host(d.website).endsWith(`.${site}`) : d.bio ? d.bio.toLowerCase().includes(site) : false) : null,
    manual: used,
  };
}
