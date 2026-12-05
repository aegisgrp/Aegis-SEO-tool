import { test } from "node:test";
import assert from "node:assert/strict";
import { classifySocialUrl, findSocialLinks } from "./urls";
import { collectSocialLinks } from "./discover";
import { computeMetrics, postsPerMonth } from "./metrics";
import { activityScore, engagementScore, reputationScore, scoreBrand } from "./score";
import { n, when } from "./platforms";
import type { Metrics, Post } from "./types";

const NOW = new Date("2026-12-05T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400000).toISOString();
const post = (d: number, likes = 10, comments = 2): Post => ({ date: daysAgo(d), text: "bài", likes, comments, shares: null, views: null });

test("nhận đúng trang hồ sơ, bỏ link chia sẻ và link bài viết", () => {
  assert.deepEqual(classifySocialUrl("https://www.facebook.com/IntegritasVuLegal/"), { platform: "facebook", url: "https://www.facebook.com/IntegritasVuLegal", handle: "IntegritasVuLegal" });
  assert.equal(classifySocialUrl("https://www.facebook.com/sharer/sharer.php?u=https://a.com"), null);
  assert.equal(classifySocialUrl("https://www.facebook.com/profile.php?id=100064")?.handle, "100064");
  assert.equal(classifySocialUrl("https://m.facebook.com/abc/posts/123")?.url, "https://www.facebook.com/abc");
  assert.equal(classifySocialUrl("https://www.instagram.com/p/Cxyz/"), null);
  assert.equal(classifySocialUrl("instagram.com/ten.thuong.hieu")?.handle, "ten.thuong.hieu");
  assert.equal(classifySocialUrl("https://www.tiktok.com/@luatsu/video/7312")?.url, "https://www.tiktok.com/@luatsu");
  assert.equal(classifySocialUrl("https://www.tiktok.com/share?url=x"), null);
  assert.equal(classifySocialUrl("https://www.youtube.com/watch?v=abc"), null);
  assert.equal(classifySocialUrl("https://www.youtube.com/@kenh")?.handle, "@kenh");
  assert.equal(classifySocialUrl("https://www.youtube.com/channel/UC123")?.handle, "UC123");
  assert.equal(classifySocialUrl("https://www.linkedin.com/company/abc-law/about/")?.url, "https://www.linkedin.com/company/abc-law");
  assert.equal(classifySocialUrl("https://www.linkedin.com/in/nguyen-van-a"), null);
  assert.equal(classifySocialUrl("https://www.linkedin.com/shareArticle?url=x"), null);
  assert.equal(classifySocialUrl("https://zalo.me/0901234567")?.platform, "zalo");
  assert.equal(classifySocialUrl("https://maps.app.goo.gl/AbCd")?.platform, "gmaps");
  assert.equal(classifySocialUrl("https://www.google.com/maps/place/Cong+ty+Luat/@10.7,106.7,17z")?.platform, "gmaps");
  assert.equal(classifySocialUrl("https://example.com/facebook"), null);
});

test("tìm link trong HTML: thẻ a, JSON-LD sameAs có dấu gạch chéo thoát", () => {
  const html = `<a href="https://www.facebook.com/brand">FB</a><a href="https://www.facebook.com/sharer.php?u=x">share</a>
    <script type="application/ld+json">{"sameAs":["https:\\/\\/www.linkedin.com\\/company\\/brand","https://www.youtube.com/@brand"]}</script>`;
  assert.deepEqual(findSocialLinks(html).map((l) => l.platform).sort(), ["facebook", "linkedin", "youtube"]);
});

test("gom link từ các trang đã crawl: link chân trang xếp trước", () => {
  const pages = [1, 2, 3].map((i) => ({ url: `https://a.com/${i}`, data: { links: [{ href: "https://www.facebook.com/brand", internal: false }, { href: "https://a.com/x", internal: true }, ...(i === 1 ? [{ href: "https://www.facebook.com/khach-hang", internal: false }] : [])] } }));
  const out = collectSocialLinks(pages);
  assert.deepEqual(out.map((o) => [o.url, o.pages]), [["https://www.facebook.com/brand", 3], ["https://www.facebook.com/khach-hang", 1]]);
});

test("đọc số và ngày từ nhiều dạng", () => {
  assert.equal(n("12.5K"), 12500);
  assert.equal(n("1,234 subscribers"), 1234);
  assert.equal(n(null), null);
  assert.equal(when(1765000000)?.slice(0, 4), "2025");
  assert.equal(when("2 weeks ago", NOW.getTime()), daysAgo(14));
  assert.equal(when("không rõ"), null);
});

test("số bài mỗi tháng: đếm 30 ngày khi dữ liệu đủ dài, suy ra khi dữ liệu ngắn", () => {
  assert.equal(postsPerMonth([post(1), post(10), post(20), post(45)], NOW), 3);
  assert.equal(postsPerMonth(Array.from({ length: 10 }, (_, i) => post(i + 1)), NOW), 30);
  assert.equal(postsPerMonth([], NOW), null);
});

test("tỷ lệ tương tác theo người theo dõi, số nhập tay được ưu tiên", () => {
  const data = { followers: 10000, bio: "Tư vấn pháp luật doanh nghiệp tại Việt Nam", website: "https://www.example.com/lien-he", posts: [post(1, 20, 0), post(5, 10, 0)], source: "x" };
  const m = computeMetrics(data, {}, "example.com", NOW);
  assert.equal(m.engagementRate, 0.15);
  assert.equal(m.lastPostDays, 1);
  assert.equal(m.linksToSite, true);
  const m2 = computeMetrics(data, { followers: 5000 }, "example.com", NOW);
  assert.equal(m2.followers, 5000);
  assert.equal(m2.engagementRate, 0.3);
  assert.deepEqual(m2.manual, ["followers"]);
  const none = computeMetrics(null, {}, "example.com", NOW);
  assert.equal(none.engagementRate, null);
  assert.equal(none.hasBio, null);
});

const M = (o: Partial<Metrics>): Metrics => ({ followers: null, postsPerMonth: null, engagementRate: null, viewRate: null, avgEngagement: null, avgViews: null, lastPostDays: null, postsAnalyzed: 0, rating: null, reviews: null, hasBio: null, linksToSite: null, manual: [], ...o });

test("điểm kênh: bằng mốc được 75, không có số thì chưa chấm", () => {
  assert.equal(engagementScore("facebook", M({ engagementRate: 0.15 })), 75);
  assert.equal(engagementScore("facebook", M({ engagementRate: 0.3 })), 100);
  assert.equal(engagementScore("facebook", M({})), null);
  assert.equal(engagementScore("linkedin", M({ engagementRate: 2 })), null);
  assert.equal(activityScore("facebook", M({ postsPerMonth: 12, lastPostDays: 3 })), 100);
  assert.equal(activityScore("facebook", M({ postsPerMonth: 0, lastPostDays: 200 })), 0);
  assert.equal(activityScore("facebook", M({})), null);
  assert.equal(reputationScore(null, null), null);
  assert.ok(reputationScore(4.8, 150)! > reputationScore(4.0, 5)!);
});

test("điểm thương hiệu: mục thiếu dữ liệu không kéo điểm xuống, độ phủ phản ánh phần đã chấm", () => {
  const r = scoreBrand({ websiteScore: 90, channels: [{ platform: "facebook", metrics: M({ postsPerMonth: 12, lastPostDays: 2, engagementRate: 0.15, hasBio: true, linksToSite: true }), onWebsite: true }], brandSearch: null });
  const byId = Object.fromEntries(r.subs.map((s) => [s.id, s.score]));
  assert.equal(byId.reputation, null);
  assert.equal(byId.search, null);
  assert.equal(r.coverage, 80);
  assert.ok(r.score! > 70 && r.score! < 95);
  const empty = scoreBrand({ websiteScore: null, channels: [], brandSearch: null });
  assert.equal(empty.subs.find((s) => s.id === "activity")!.score, null);
});
