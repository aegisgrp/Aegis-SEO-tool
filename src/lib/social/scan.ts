// Quét thương hiệu: lấy số liệu từng kênh đã xác nhận, chấm điểm, AI nhận xét, sinh đề xuất.
import { sql, num } from "../db";
import { features } from "../env";
import { upsertRecommendation, closeResolved, type RecInput } from "../recommendations";
import { assignPhases } from "../roadmap";
import type { BrandLite, PlatformLite } from "../proposal/types";
import { FROM_LABEL, MIN_PEERS, resolveBenchmarks, type PeerInput, type Resolved } from "./benchmarks";
import { computeMetrics } from "./metrics";
import { fetchProfile } from "./platforms";
import { reviewContent, type ChannelResult, type Review } from "./review";
import { channelScore, scoreBrand } from "./score";
import { PLATFORMS, PLATFORM_ORDER, type Manual, type Metrics, type Platform, type ProfileData } from "./types";

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const vn = (n: number, d = 2) => n.toLocaleString("vi-VN", { maximumFractionDigits: d });
const day = (d: Date | string) => new Date(d).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });

/** Vị trí trên Google khi tìm tên thương hiệu, lấy từ Search Console (nếu đã kết nối). */
async function brandSearch(projectId: number, brand: string, domain: string) {
  const tokens = [fold(brand), fold(domain.replace(/^https?:\/\//, "").replace(/^www\./, "").split(".")[0])].filter((t) => t.length >= 3);
  const rows = await sql`
    select query, clicks, impressions, position from gsc_queries
    where project_id = ${projectId} and period_end = (select max(period_end) from gsc_queries where project_id = ${projectId})`;
  if (!rows.length) return null;
  const hits = rows.filter((r) => tokens.some((t) => fold(r.query as string).replace(/\s+/g, "").includes(t.replace(/\s+/g, "")) || fold(r.query as string).includes(t)));
  const imp = hits.reduce((a, r) => a + num(r.impressions), 0);
  if (!imp) return { position: null, clicks: 0, impressions: 0, queries: 0 };
  return { position: hits.reduce((a, r) => a + num(r.position) * num(r.impressions), 0) / imp, clicks: hits.reduce((a, r) => a + num(r.clicks), 0), impressions: imp, queries: hits.length };
}

const mark = (from: Resolved["erFrom"]) => (from ? `mốc ${FROM_LABEL[from]}` : "mốc so sánh");

function notes(platform: Platform, m: Metrics, failed: string | null, b: Resolved): string[] {
  const out: string[] = [];
  if (failed) out.push(`Không lấy được số liệu tự động: ${failed}. Có thể nhập tay trong tool.`);
  if (m.followers != null) out.push(`${vn(m.followers, 0)} người theo dõi${b.followers != null ? `, trung vị nhóm đối thủ ${vn(b.followers, 0)}` : ""}${m.manual.includes("followers") ? " (số nhập tay)" : ""}.`);
  if (m.postsPerMonth != null) out.push(`Khoảng ${vn(m.postsPerMonth, 1)} bài mỗi tháng${b.postsPerMonth ? `, ${mark(b.postsFrom)} ${vn(b.postsPerMonth, 1)} bài` : ""}${m.manual.includes("posts_per_month") ? " (số nhập tay)" : ""}.`);
  if (m.lastPostDays != null) out.push(m.lastPostDays === 0 ? "Bài gần nhất đăng hôm nay." : `Bài gần nhất đăng cách đây ${m.lastPostDays} ngày.`);
  if (m.engagementRate != null) out.push(`Tỷ lệ tương tác ${vn(m.engagementRate)}%${b.er ? `, ${mark(b.erFrom)} ${vn(b.er)}%` : ""}${m.manual.includes("engagement_rate") ? " (số nhập tay)" : ""}.`);
  if (m.avgViews != null) out.push(`Trung bình ${vn(m.avgViews, 0)} lượt xem mỗi video.`);
  if (m.rating != null) out.push(`${vn(m.rating, 1)} sao${m.reviews != null ? ` từ ${vn(m.reviews, 0)} đánh giá` : ""}.`);
  if (m.hasBio === false) out.push("Phần giới thiệu còn trống hoặc quá ngắn.");
  if (m.linksToSite === false) out.push("Hồ sơ chưa có link về website.");
  return out;
}

type Ch = ChannelResult & { profileId: number; onWebsite: boolean; failed: string | null; source: string };

/** Đề xuất theo quy tắc, có số liệu làm bằng chứng. */
function ruleRecs(projectId: number, chs: Ch[], missing: Platform[], search: Awaited<ReturnType<typeof brandSearch>>, host: string, bench: Record<Platform, Resolved>): { recs: RecInput[]; evaluated: Set<string> } {
  const recs: RecInput[] = [];
  const evaluated = new Set<string>();
  const add = (ref: string, cond: boolean, r: Omit<RecInput, "projectId" | "source" | "ref">) => {
    evaluated.add(ref);
    if (cond) recs.push({ projectId, source: "social", ref, ...r });
  };
  for (const c of chs) {
    const L = PLATFORMS[c.platform].label;
    const b = bench[c.platform];
    const m = c.metrics;
    if (m.lastPostDays != null) {
      add(`${c.platform}:inactive`, m.lastPostDays > 30, {
        title: `Đăng bài trở lại trên ${L}`, pillar: "social", kind: "fix", impact: m.lastPostDays > 90 ? 30 : 22, effort: "M", owner: "social",
        details: { why: `Kênh ${L} đã ${m.lastPostDays} ngày chưa có bài mới. Kênh bỏ lâu làm khách ghé thăm nghĩ doanh nghiệp không còn hoạt động.`, evidence: [{ label: "Bài gần nhất", value: `cách đây ${m.lastPostDays} ngày` }], steps: ["Chọn 3 chủ đề khách hay hỏi nhất.", "Soạn 4 bài cho 4 tuần tới, mỗi bài một ý chính và một lời mời liên hệ.", "Đặt lịch đăng cố định mỗi tuần."], verify: "Bốn tuần liên tiếp đều có bài mới.", examples: [{ url: c.url }] },
      });
    }
    if (m.postsPerMonth != null && b.postsPerMonth) {
      add(`${c.platform}:frequency`, (m.lastPostDays ?? 0) <= 30 && m.postsPerMonth < b.postsPerMonth * 0.5, {
        title: `Tăng tần suất đăng trên ${L} lên khoảng ${Math.ceil(b.postsPerMonth / 2)} bài mỗi tháng`, pillar: "social", kind: "opportunity", impact: 16, effort: "M", owner: "social",
        details: { why: b.postsFrom === "peers" ? `Kênh đang đăng thưa hơn nhiều so với các đối thủ cùng nhóm so sánh nên ít xuất hiện với người theo dõi hơn họ.` : `Kênh đang đăng thưa hơn nhiều so với mốc toàn cầu nên ít xuất hiện với người theo dõi.`, evidence: [{ label: "Bài mỗi tháng hiện tại", value: vn(m.postsPerMonth, 1) }, { label: b.postsFrom === "peers" ? `Trung vị của ${b.peers} đối thủ` : "Mốc toàn cầu", value: `${vn(b.postsPerMonth, 1)} bài mỗi tháng` }], steps: ["Lập lịch nội dung theo tháng, chia theo 3 đến 4 nhóm chủ đề.", "Tái sử dụng bài viết trên website thành bài ngắn cho mạng xã hội.", "Xem lại số tương tác sau mỗi tháng để giữ chủ đề hiệu quả."], verify: `Trong 30 ngày có từ ${Math.ceil(b.postsPerMonth / 2)} bài trở lên.`, examples: [{ url: c.url }] },
      });
    }
    if (m.engagementRate != null && b.er) {
      add(`${c.platform}:engagement`, m.engagementRate < b.er * 0.5, {
        title: `Cải thiện tương tác trên ${L}`, pillar: "social", kind: "opportunity", impact: 18, effort: "M", owner: "social",
        details: { why: b.erFrom === "peers" ? `Tỷ lệ tương tác thấp hơn một nửa mức của các đối thủ cùng nhóm so sánh: bài đăng chưa khiến người theo dõi phản hồi.` : `Tỷ lệ tương tác thấp hơn một nửa mốc toàn cầu: bài đăng chưa khiến người theo dõi phản hồi.`, evidence: [{ label: "Tỷ lệ tương tác", value: `${vn(m.engagementRate)}%` }, { label: b.erFrom === "peers" ? `Trung vị của ${b.peers} đối thủ` : "Mốc toàn cầu", value: `${vn(b.er)}%` }, { label: "Số bài đã phân tích", value: String(m.postsAnalyzed) }], steps: ["Xem 3 bài có tương tác cao nhất và làm thêm bài cùng dạng.", "Mở đầu bài bằng câu hỏi hoặc tình huống cụ thể của khách.", "Kết bài bằng một lời kêu gọi rõ ràng: bình luận, nhắn tin hoặc xem bài trên website.", "Trả lời mọi bình luận trong 24 giờ."], verify: `Tỷ lệ tương tác trung bình 30 ngày đạt từ ${vn(b.er * 0.5)}% trở lên.`, examples: [{ url: c.url }] },
      });
    }
  }
  // Hai việc về link gom lại thành mỗi loại một đề xuất để danh sách không bị dài
  const noBio = chs.filter((c) => c.metrics.linksToSite === false);
  add("brand:bio_links", noBio.length > 0, {
    title: `Thêm link website vào hồ sơ: ${noBio.map((c) => PLATFORMS[c.platform].label).join(", ")}`, pillar: "social", kind: "fix", impact: 12 + Math.min(8, noBio.length * 2), effort: "S", owner: "social",
    details: { why: "Người xem hồ sơ không có đường dẫn để vào website tìm hiểu dịch vụ và liên hệ.", evidence: [{ label: "Số kênh chưa có link về website", value: `${noBio.length} trên ${chs.filter((c) => c.metrics.linksToSite != null).length} kênh đã kiểm tra` }], steps: ["Mở phần chỉnh sửa hồ sơ của từng kênh.", `Điền https://${host} vào ô website (hoặc phần giới thiệu nếu kênh không có ô website).`, "Lưu và bấm thử link trên điện thoại."], verify: `Hồ sơ của mỗi kênh hiển thị link về ${host}.`, examples: noBio.map((c) => ({ url: c.url })) },
  });
  const noSite = chs.filter((c) => !c.onWebsite);
  add("brand:site_links", noSite.length > 0, {
    title: `Gắn link các kênh chính thức lên website: ${noSite.map((c) => PLATFORMS[c.platform].label).join(", ")}`, pillar: "brand", kind: "fix", impact: 10 + Math.min(8, noSite.length * 2), effort: "S", owner: "dev",
    details: { why: "Website chưa có link tới các kênh này. Link ở chân trang giúp khách tìm đúng kênh chính thức và giúp Google nhận biết kênh nào thuộc về thương hiệu.", evidence: [{ label: "Số kênh chưa được gắn link", value: `${noSite.length} trên ${chs.length} kênh` }], steps: ["Thêm biểu tượng kèm link của từng kênh ở chân trang website.", "Khai báo các link này trong dữ liệu có cấu trúc Organization (thuộc tính sameAs).", "Quét lại website để tool ghi nhận."], verify: "Chân trang website có link tới từng kênh và lần quét sau không còn báo thiếu.", examples: noSite.map((c) => ({ url: c.url })) },
  });
  const rated = chs.find((c) => c.metrics.rating != null);
  if (rated) {
    add("brand:reviews", (rated.metrics.reviews ?? 0) < 20 || rated.metrics.rating! < 4.2, {
      title: "Tăng số lượng và chất lượng đánh giá trên Google", pillar: "brand", kind: "opportunity", impact: 20, effort: "M", owner: "client",
      details: { why: "Số sao và số đánh giá hiện ngay khi khách tìm tên doanh nghiệp, ảnh hưởng trực tiếp tới quyết định liên hệ.", evidence: [{ label: "Điểm hiện tại", value: `${vn(rated.metrics.rating!, 1)} sao` }, { label: "Số đánh giá", value: rated.metrics.reviews == null ? "chưa rõ" : vn(rated.metrics.reviews, 0) }], steps: ["Tạo link xin đánh giá trong Google Business Profile.", "Gửi link cho khách vừa hoàn tất dịch vụ, kèm lời cảm ơn.", "Trả lời mọi đánh giá, kể cả đánh giá chưa tốt, trong 3 ngày."], verify: "Có từ 20 đánh giá trở lên và điểm trung bình từ 4,2 sao." },
    });
  }
  const core = missing.filter((p) => ["facebook", "linkedin", "zalo", "gmaps"].includes(p));
  add("brand:missing_channels", core.length > 0, {
    title: `Xác nhận hoặc tạo kênh còn thiếu: ${core.map((p) => PLATFORMS[p].label).join(", ")}`, pillar: "brand", kind: "insight", impact: 10, effort: "M", owner: "client",
    details: { why: "Chưa tìm thấy kênh chính thức trên các nền tảng này. Nếu khách hàng mục tiêu có dùng, thương hiệu đang vắng mặt ở nơi họ tìm kiếm.", steps: ["Kiểm tra doanh nghiệp đã có kênh chưa; nếu có, thêm đường dẫn vào tool.", "Nếu chưa, chọn kênh phù hợp nhất với khách hàng mục tiêu để tạo trước.", "Điền đủ tên, logo, giới thiệu, link website giống các kênh khác."], verify: "Mỗi kênh được chọn có hồ sơ đầy đủ và link về website." },
  });
  if (search) {
    add("brand:search", search.position != null && search.impressions >= 10 && search.position > 3, {
      title: "Đưa website lên đầu khi tìm tên thương hiệu", pillar: "brand", kind: "fix", impact: 26, effort: "M", owner: "seo",
      details: { why: "Người đã biết tên thương hiệu mà không thấy website ở đầu kết quả sẽ dễ vào nhầm trang khác.", evidence: [{ label: "Vị trí trung bình khi tìm tên thương hiệu", value: search.position == null ? "chưa có" : vn(search.position, 1) }, { label: "Lượt hiển thị 28 ngày", value: vn(search.impressions, 0) }], steps: ["Đặt tên thương hiệu trong title trang chủ và trang Giới thiệu.", "Khai báo dữ liệu có cấu trúc Organization với tên, logo, sameAs.", "Hoàn thiện Google Business Profile và các hồ sơ mạng xã hội cùng một tên."], verify: "Search Console: vị trí trung bình cho truy vấn tên thương hiệu từ 1 đến 3." },
    });
  }
  return { recs, evaluated };
}

type Peer = { owner: string; platform: Platform; url: string; metrics: Metrics; asOf: Date; failed: string | null };

/** Mô tả đang so với ai và bảng số liệu từng kênh của nhóm đối thủ (để hiện trong tool và proposal). */
export function compareGroup(chs: { platform: Platform }[], peers: Peer[], bench: Record<Platform, Resolved>, industry: string | null, region: string | null): NonNullable<BrandLite["compare"]> {
  const ok = peers.filter((x) => !x.failed && (x.metrics.followers != null || x.metrics.postsPerMonth != null || x.metrics.engagementRate != null));
  const owners = new Set(ok.map((x) => x.owner));
  const mine = [...new Set(chs.map((c) => c.platform))].filter((pf) => bench[pf].er != null || bench[pf].postsPerMonth != null);
  const byPeers = mine.filter((pf) => bench[pf].erFrom === "peers" || bench[pf].postsFrom === "peers");
  const byGlobal = mine.filter((pf) => bench[pf].erFrom !== "peers" && bench[pf].postsFrom !== "peers");
  const mode = !byPeers.length ? "global" : byGlobal.length ? "mixed" : "peers";
  const who = `${owners.size} đối thủ${industry ? ` ngành ${industry}` : ""}${region ? ` tại ${region}` : ""}`;
  const text =
    mode === "global"
      ? owners.size
        ? `Chưa đủ ${MIN_PEERS} đối thủ có số liệu trên cùng một nền tảng, nên đang so với mốc trung bình toàn cầu năm 2026 (mọi ngành).`
        : "Chưa có nhóm đối thủ để so sánh, nên đang so với mốc trung bình toàn cầu năm 2026 (mọi ngành)."
      : `Mốc so sánh là mức trung vị của ${who}.` + (mode === "mixed" ? ` Riêng ${byGlobal.map((pf) => PLATFORMS[pf].label).join(", ")} chưa đủ ${MIN_PEERS} đối thủ có số liệu nên dùng mốc toàn cầu.` : "");
  return {
    industry, region, mode, text, peerCount: owners.size,
    rows: ok.map((x) => ({ owner: x.owner, platform: x.platform, label: PLATFORMS[x.platform].label, url: x.url, followers: x.metrics.followers, postsPerMonth: x.metrics.postsPerMonth, engagementRate: x.metrics.engagementRate, lastPostDays: x.metrics.lastPostDays, asOf: day(x.asOf) })),
  };
}

export async function runBrandScan(projectId: number, scanId: number, progress: (m: string) => Promise<void>) {
  const started = new Date();
  const [p] = await sql`select name, brand_name, domain, industry, region from projects where id = ${projectId}`;
  const brand = (p.brand_name as string) || (p.name as string).replace(/\s*\(.*\)$/, "");
  const host = (p.domain as string).replace(/^https?:\/\//, "").replace(/\/$/, "");
  const profiles = await sql`select * from social_profiles where project_id = ${projectId} and status = 'confirmed' and not is_competitor order by platform, id`;
  if (!profiles.length) throw new Error("Chưa xác nhận kênh nào. Xác nhận ít nhất một kênh rồi quét lại.");
  const [run] = await sql`select score, summary->'social_links' as links from crawl_runs where project_id = ${projectId} and status = 'done' order by id desc limit 1`;
  const siteLinks = new Set(((run?.links ?? []) as { url: string }[]).map((l) => l.url.toLowerCase()));

  const chs: Ch[] = [];
  for (const pr of profiles) {
    const platform = pr.platform as Platform;
    const manual = (pr.manual ?? {}) as Manual;
    let data: ProfileData | null = null;
    let failed: string | null = null;
    if (PLATFORMS[platform].auto && features.scrapecreators) {
      await progress(`Đang lấy số liệu ${PLATFORMS[platform].label}`);
      try {
        // Gọi bên trong try: một kênh lỗi chỉ bị đánh dấu lỗi, không làm hỏng cả lượt quét
        data = await fetchProfile(platform, { projectId, url: pr.url, handle: pr.handle });
      } catch (e) {
        failed = String((e as Error).message).replace(/^ScrapeCreators: /, "").slice(0, 200);
      }
    }
    const metrics = computeMetrics(data, manual, host);
    const source = data ? (metrics.manual.length ? `${data.source} và nhập tay` : data.source) : metrics.manual.length ? "Nhập tay" : "Chưa có số liệu";
    chs.push({ profileId: pr.id, platform, url: pr.url, metrics, posts: data?.posts ?? [], name: data?.name, bio: data?.bio, onWebsite: pr.found_via === "website" || siteLinks.has(String(pr.url).toLowerCase()), failed, source });
    await sql`insert into social_snapshots (scan_id, profile_id, platform, status, source, metrics, posts, error)
      values (${scanId}, ${pr.id}, ${platform}, ${data ? "done" : failed ? "failed" : "manual"}, ${source}, ${sql.json(metrics as any)}, ${sql.json((data?.posts ?? []).slice(0, 15) as any)}, ${failed})`;
  }

  // Nhóm so sánh: kênh của đối thủ cùng ngành, cùng khu vực. Số liệu còn mới (dưới 30 ngày) thì dùng lại để không tốn phí.
  const peerProfiles = await sql`select * from social_profiles where project_id = ${projectId} and status = 'confirmed' and is_competitor order by owner, platform, id`;
  const peers: Peer[] = [];
  for (const pr of peerProfiles) {
    const platform = pr.platform as Platform;
    const owner = (pr.owner as string) || "Đối thủ";
    const [old] = await sql`select metrics, created_at from social_snapshots where profile_id = ${pr.id} and status in ('done','manual') and created_at > now() - interval '30 days' order by id desc limit 1`;
    const manual = (pr.manual ?? {}) as Manual;
    if (old && !Object.keys(manual).length) {
      peers.push({ owner, platform, url: pr.url, metrics: old.metrics as Metrics, asOf: new Date(old.created_at), failed: null });
      continue;
    }
    let data: ProfileData | null = null;
    let failed: string | null = null;
    if (PLATFORMS[platform].auto && features.scrapecreators) {
      await progress(`Đang lấy số liệu đối thủ: ${PLATFORMS[platform].label} của ${owner}`);
      try {
        data = await fetchProfile(platform, { projectId, url: pr.url, handle: pr.handle });
      } catch (e) {
        failed = String((e as Error).message).replace(/^ScrapeCreators: /, "").slice(0, 200);
      }
    }
    const metrics = computeMetrics(data, manual, owner);
    if (data || metrics.manual.length) {
      await sql`insert into social_snapshots (scan_id, profile_id, platform, status, source, metrics, posts, error)
        values (${scanId}, ${pr.id}, ${platform}, ${data ? "done" : "manual"}, ${data ? data.source : "Nhập tay"}, ${sql.json(metrics as any)}, ${sql.json([] as any)}, null)`;
    }
    peers.push({ owner, platform, url: pr.url, metrics, asOf: started, failed });
  }
  const bench = resolveBenchmarks(peers.filter((x) => !x.failed) as PeerInput[]);

  const search = await brandSearch(projectId, brand, host).catch(() => null);
  const result = scoreBrand({ websiteScore: run?.score == null ? null : num(run.score), channels: chs.map((c) => ({ platform: c.platform, metrics: c.metrics, onWebsite: c.onWebsite })), brandSearch: search }, bench);
  const present = new Set(chs.map((c) => c.platform));
  const missing = PLATFORM_ORDER.filter((x) => !present.has(x));

  let review: Review | null = null;
  if (features.claude) {
    await progress("AI đọc nội dung bài đăng");
    review = await reviewContent(projectId, brand, p.industry, chs, { region: p.region, bench }).catch(() => null);
  }

  // Đề xuất: theo quy tắc (có số liệu) và theo nhận xét của AI
  const { recs, evaluated } = ruleRecs(projectId, chs, missing, search, host, bench);
  const labelToPlatform = new Map(chs.map((c) => [PLATFORMS[c.platform].label.toLowerCase(), c]));
  const aiRefs = new Set<string>();
  const counter: Record<string, number> = {};
  for (const idea of review?.ideas ?? []) {
    const c = labelToPlatform.get(idea.platform.toLowerCase());
    if (!c) continue;
    counter[c.platform] = (counter[c.platform] ?? 0) + 1;
    const ref = `ai:${c.platform}:${counter[c.platform]}`;
    aiRefs.add(ref);
    recs.push({ projectId, source: "social", ref, title: idea.title.slice(0, 120), pillar: "social", kind: "opportunity", impact: 15, effort: "M", owner: "social", details: { why: idea.why, steps: idea.steps.slice(0, 6), verify: idea.verify, examples: [{ url: c.url }] } });
  }
  for (const r of recs) await upsertRecommendation(r);
  const active = new Set(recs.map((r) => r.ref));
  await closeResolved(projectId, "social", active, { evaluated: new Set([...evaluated, ...(review ? [1, 2, 3, 4].flatMap((i) => chs.map((c) => `ai:${c.platform}:${i}`)) : [])]), note: "Không còn ghi nhận ở lần quét thương hiệu gần nhất." });
  await assignPhases(projectId);

  const platforms: PlatformLite[] = chs.map((c) => ({
    platform: c.platform, label: PLATFORMS[c.platform].label, url: c.url, handle: null,
    followers: c.metrics.followers, postsPerMonth: c.metrics.postsPerMonth, engagementRate: c.metrics.engagementRate, benchmark: bench[c.platform].er,
    benchmarkFrom: bench[c.platform].erFrom, benchmarkPosts: bench[c.platform].postsPerMonth, postsFrom: bench[c.platform].postsFrom, benchmarkFollowers: bench[c.platform].followers,
    lastPost: c.metrics.lastPostDays == null ? null : `${c.metrics.lastPostDays} ngày trước`, score: channelScore(c.platform, c.metrics, bench[c.platform]), status: c.failed ? "failed" : "done", source: c.source, notes: notes(c.platform, c.metrics, c.failed, bench[c.platform]),
  }));
  const rated = chs.find((c) => c.metrics.rating != null);
  const brandSearchRows: { label: string; value: string }[] = [];
  if (search) {
    brandSearchRows.push({ label: "Vị trí trung bình khi tìm tên thương hiệu", value: search.position == null ? "Chưa có lượt hiển thị" : vn(search.position, 1) });
    if (search.impressions) brandSearchRows.push({ label: "Lượt hiển thị và lượt nhấp trong 28 ngày", value: `${vn(search.impressions, 0)} lượt hiển thị, ${vn(search.clicks, 0)} lượt nhấp, ${search.queries} truy vấn có tên thương hiệu` });
  }
  brandSearchRows.push({ label: "Số nền tảng có kênh chính thức", value: `${present.size} trên ${PLATFORM_ORDER.length}` });
  brandSearchRows.push({ label: "Kênh đã được gắn link trên website", value: `${chs.filter((c) => c.onWebsite).length} trên ${chs.length}` });

  const lite: BrandLite = {
    date: day(started), score: result.score, coverage: result.coverage,
    subs: result.subs.map((s) => ({ id: s.id, label: s.label, score: s.score, note: s.note })),
    platforms, missing: missing.map((m) => PLATFORMS[m].label),
    reviews: rated ? { rating: rated.metrics.rating, count: rated.metrics.reviews, source: rated.metrics.manual.includes("rating") ? "số nhập tay" : "Google Maps" } : null,
    brandSearch: brandSearchRows,
    review: review ? { strengths: review.strengths, weaknesses: review.weaknesses, themes: review.themes, tone: review.tone } : null,
    compare: compareGroup(chs, peers, bench, p.industry, p.region),
  };
  const [cost] = await sql`select coalesce(sum(cost_usd), 0) as c from api_usage where project_id = ${projectId} and created_at >= ${started} and provider in ('scrapecreators','claude')`;
  await sql`update brand_scans set status = 'done', score = ${result.score}, coverage = ${result.coverage}, sub_scores = ${sql.json(result.subs as any)},
    data = ${sql.json({ proposal: lite, failed: chs.filter((c) => c.failed).map((c) => ({ platform: c.platform, error: c.failed })), peersFailed: peers.filter((x) => x.failed).map((x) => ({ owner: x.owner, platform: x.platform, error: x.failed })), recs: recs.length } as any)},
    ai_used = ${Boolean(review)}, cost_usd = ${num(cost.c)}, error = null, finished_at = now() where id = ${scanId}`;
  return { score: result.score, coverage: result.coverage, channels: chs.length, failed: chs.filter((c) => c.failed).length, recs: recs.length };
}
