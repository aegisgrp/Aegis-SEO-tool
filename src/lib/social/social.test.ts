import { test } from "node:test";
import assert from "node:assert/strict";
import { classifySocialUrl, findSocialLinks } from "./urls";
import { collectSocialLinks, peerName } from "./discover";
import { BENCHMARKS, GLOBAL, median, resolveBenchmarks } from "./benchmarks";
import { compareGroup } from "./scan";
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

const peer = (platform: "facebook" | "instagram" | "tiktok", er: number | null, posts: number | null, followers: number | null) => ({ platform, metrics: { engagementRate: er, postsPerMonth: posts, followers } });

test("mốc theo nhóm đối thủ: đủ 2 kênh thì lấy trung vị, chưa đủ thì dùng mốc toàn cầu", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1]), 2.5);
  assert.equal(median([]), null);
  const b = resolveBenchmarks([peer("facebook", 0.6, 6, 2000), peer("facebook", 1.0, 10, 5000), peer("facebook", 2.0, 4, 900), peer("instagram", 1.2, 5, 700)]);
  assert.deepEqual([b.facebook.er, b.facebook.erFrom, b.facebook.postsPerMonth, b.facebook.postsFrom, b.facebook.followers, b.facebook.peers], [1, "peers", 6, "peers", 2000, 3]);
  // Instagram chỉ có 1 đối thủ: giữ mốc toàn cầu
  assert.deepEqual([b.instagram.er, b.instagram.erFrom, b.instagram.followers], [BENCHMARKS.instagram.er, "global", null]);
  assert.deepEqual(b.tiktok, GLOBAL.tiktok);
  assert.equal(b.gmaps.erFrom, null);
});

test("nhóm đối thủ toàn kênh bỏ không: không lấy mốc 0, từng con số xét riêng", () => {
  const b = resolveBenchmarks([peer("facebook", 0, 0, 1000), peer("facebook", 0, 0, 3000), peer("tiktok", null, 9, 100), peer("tiktok", null, 11, 300)]);
  assert.deepEqual([b.facebook.er, b.facebook.erFrom, b.facebook.postsFrom, b.facebook.followers], [BENCHMARKS.facebook.er, "global", "global", 2000]);
  assert.deepEqual([b.tiktok.er, b.tiktok.erFrom, b.tiktok.postsPerMonth, b.tiktok.postsFrom], [BENCHMARKS.tiktok.er, "global", 10, "peers"]);
});

test("cùng một kênh: điểm thay đổi theo nhóm so sánh và ghi rõ đang so với ai", () => {
  const m = { followers: 1000, postsPerMonth: 6, engagementRate: 0.3, viewRate: null, avgEngagement: 3, avgViews: null, lastPostDays: 3, postsAnalyzed: 6, rating: null, reviews: null, hasBio: true, linksToSite: true, manual: [] } as Metrics;
  const strong = resolveBenchmarks([peer("facebook", 1.2, 12, 1), peer("facebook", 1.2, 12, 1)]);
  assert.equal(engagementScore("facebook", m), 100);
  assert.equal(engagementScore("facebook", m, strong.facebook), 19);
  assert.ok(activityScore("facebook", m, strong.facebook)! === activityScore("facebook", m)!);
  const input = { websiteScore: 80, channels: [{ platform: "facebook" as const, metrics: m, onWebsite: true }], brandSearch: null };
  const g = scoreBrand(input);
  const p = scoreBrand(input, strong);
  assert.ok(p.score! < g.score!);
  assert.match(g.subs.find((s) => s.id === "engagement")!.note, /mốc toàn cầu/);
  assert.match(p.subs.find((s) => s.id === "engagement")!.note, /nhóm đối thủ đã chọn/);
});

test("mô tả nhóm so sánh: đủ, thiếu một phần, chưa có", () => {
  const mk = (owner: string, platform: "facebook" | "instagram", er: number) => ({ owner, platform, url: `https://x/${owner}/${platform}`, metrics: { followers: 1000, postsPerMonth: 5, engagementRate: er, lastPostDays: 2 } as Metrics, asOf: NOW, failed: null });
  const peers = [mk("a.vn", "facebook", 0.5), mk("b.vn", "facebook", 0.7), mk("a.vn", "instagram", 1)];
  const bench = resolveBenchmarks(peers);
  const mixed = compareGroup([{ platform: "facebook" }, { platform: "instagram" }], peers, bench, "dịch vụ pháp lý", "TP. Hồ Chí Minh");
  assert.equal(mixed.mode, "mixed");
  assert.equal(mixed.peerCount, 2);
  assert.match(mixed.text, /trung vị của 2 đối thủ ngành dịch vụ pháp lý tại TP\. Hồ Chí Minh.*Riêng Instagram/);
  assert.equal(compareGroup([{ platform: "facebook" }], peers, bench, null, null).mode, "peers");
  const none = compareGroup([{ platform: "facebook" }], [], GLOBAL, null, null);
  assert.equal(none.mode, "global");
  assert.match(none.text, /Chưa có nhóm đối thủ/);
  assert.equal(peerName("https://www.CongTyLuat.vn/gioi-thieu"), "congtyluat.vn");
});

test("một đối thủ có hai kênh trên cùng nền tảng chỉ tính là một, lấy kênh đông người theo dõi nhất", () => {
  const p = (owner: string, er: number, followers: number) => ({ platform: "instagram" as const, owner, metrics: { engagementRate: er, postsPerMonth: 5, followers } });
  const one = resolveBenchmarks([p("a.vn", 2, 9000), p("a.vn", 4, 100)]);
  assert.deepEqual([one.instagram.erFrom, one.instagram.peers], ["global", 1]);
  const two = resolveBenchmarks([p("a.vn", 2, 9000), p("a.vn", 4, 100), p("b.vn", 1, 500)]);
  assert.deepEqual([two.instagram.er, two.instagram.erFrom, two.instagram.peers, two.instagram.followers], [1.5, "peers", 2, 4750]);
});
