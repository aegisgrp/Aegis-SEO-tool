// Chấm điểm sức mạnh thương hiệu. Mục thiếu dữ liệu được ghi "chưa chấm" và không tính vào điểm chung.
import { GLOBAL, type Resolved } from "./benchmarks";
import { PLATFORMS, type Metrics, type Platform } from "./types";

export type SubScore = { id: string; label: string; weight: number; score: number | null; note: string };
export type ChannelInput = { platform: Platform; metrics: Metrics; onWebsite: boolean };
export type BrandInput = {
  websiteScore: number | null;
  channels: ChannelInput[];
  /** Vị trí trung bình trên Google khi tìm tên thương hiệu (Search Console), null nếu chưa có. */
  brandSearch: { position: number | null; clicks: number; impressions: number } | null;
};

const CORE: Platform[] = ["facebook", "instagram", "tiktok", "youtube", "linkedin", "zalo", "gmaps"];
const clamp = (n: number) => Math.max(0, Math.min(100, n));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r = (n: number | null) => (n == null ? null : Math.round(n));

/** Điểm hoạt động của một kênh: tần suất đăng so với mốc và độ mới của bài gần nhất. */
export function activityScore(platform: Platform, m: Metrics, bench: Resolved = GLOBAL[platform]): number | null {
  const b = bench.postsPerMonth;
  if (m.postsPerMonth == null && m.lastPostDays == null) return null;
  const freq = m.postsPerMonth == null || !b ? null : clamp((m.postsPerMonth / b) * 100);
  const d = m.lastPostDays;
  const recency = d == null ? null : d <= 14 ? 100 : d <= 30 ? 70 : d <= 90 ? 35 : 0;
  if (freq == null) return recency;
  if (recency == null) return freq;
  return Math.round(freq * 0.6 + recency * 0.4);
}

/** Điểm tương tác: bằng mốc tham chiếu được 75 điểm, gấp rưỡi trở lên được 100. */
export function engagementScore(platform: Platform, m: Metrics, bench: Resolved = GLOBAL[platform]): number | null {
  const b = bench.er;
  if (m.engagementRate == null || !b) return null;
  const ratio = m.engagementRate / b;
  return Math.round(clamp(ratio <= 1 ? ratio * 75 : 75 + (ratio - 1) * 50));
}

export function channelScore(platform: Platform, m: Metrics, bench: Resolved = GLOBAL[platform]): number | null {
  const parts = [activityScore(platform, m, bench), engagementScore(platform, m, bench)].filter((x): x is number => x != null);
  return r(mean(parts));
}

export function reputationScore(rating: number | null, reviews: number | null): number | null {
  if (rating == null) return null;
  const quality = clamp(((rating - 3) / 1.7) * 100);
  const volume = clamp((Math.log10((reviews ?? 0) + 1) / 2) * 100);
  return Math.round(quality * 0.7 + volume * 0.3);
}

export function scoreBrand(input: BrandInput, bench: Record<Platform, Resolved> = GLOBAL): { score: number | null; coverage: number; subs: SubScore[] } {
  const ch = input.channels;
  // Ghi rõ đang so với ai, để người đọc không hiểu nhầm điểm
  const against = (k: "erFrom" | "postsFrom") => {
    const from = new Set(ch.map((c) => bench[c.platform][k]).filter(Boolean));
    return from.size === 2 ? "nhóm đối thủ, kênh thiếu đối thủ thì so với mốc toàn cầu" : from.has("peers") ? "nhóm đối thủ đã chọn" : "mốc toàn cầu";
  };
  const present = new Set(ch.map((c) => c.platform));
  const subs: SubScore[] = [];

  subs.push({ id: "website", label: "Website và SEO", weight: 25, score: r(input.websiteScore), note: input.websiteScore == null ? "Chưa quét website" : "Điểm sức khỏe website" });

  // Hiện diện: có kênh trên bao nhiêu nền tảng chính, hồ sơ có mô tả, có link về website, website có link tới kênh
  if (ch.length) {
    const known = ch.filter((c) => c.metrics.hasBio != null);
    const complete = known.length ? (known.filter((c) => c.metrics.hasBio).length / known.length) * 0.5 + (known.filter((c) => c.metrics.linksToSite).length / known.length) * 0.5 : null;
    const onSite = ch.filter((c) => c.onWebsite).length / ch.length;
    const breadth = Math.min(1, present.size / 4);
    const parts = [breadth * 100, onSite * 100, ...(complete == null ? [] : [complete * 100])];
    subs.push({ id: "presence", label: "Hiện diện và nhất quán", weight: 15, score: r(breadth * 50 + (mean(parts.slice(1)) ?? 0) * 0.5), note: `Có ${present.size} trên ${CORE.length} nền tảng chính` });
  } else subs.push({ id: "presence", label: "Hiện diện và nhất quán", weight: 15, score: 0, note: "Chưa xác nhận kênh nào" });

  const act = ch.map((c) => activityScore(c.platform, c.metrics, bench[c.platform])).filter((x): x is number => x != null);
  subs.push({ id: "activity", label: "Mức độ hoạt động", weight: 20, score: r(mean(act)), note: act.length ? `So với ${against("postsFrom")}, trên ${act.length} kênh có dữ liệu bài đăng` : "Chưa có dữ liệu bài đăng" });

  const eng = ch.map((c) => engagementScore(c.platform, c.metrics, bench[c.platform])).filter((x): x is number => x != null);
  subs.push({ id: "engagement", label: "Tương tác", weight: 20, score: r(mean(eng)), note: eng.length ? `So với ${against("erFrom")}, trên ${eng.length} kênh` : "Chưa có số tương tác" });

  const rated = ch.find((c) => c.metrics.rating != null);
  const rep = rated ? reputationScore(rated.metrics.rating, rated.metrics.reviews) : null;
  subs.push({ id: "reputation", label: "Uy tín và đánh giá", weight: 10, score: rep, note: rated ? `${rated.metrics.rating} sao, ${rated.metrics.reviews ?? "chưa rõ số"} đánh giá trên ${PLATFORMS[rated.platform].label}` : "Chưa có số sao và số đánh giá" });

  const bs = input.brandSearch;
  const search = bs && bs.position != null && bs.impressions >= 10 ? Math.round(clamp(bs.position <= 1.5 ? 100 : bs.position <= 3 ? 80 : bs.position <= 5 ? 60 : bs.position <= 10 ? 35 : 10)) : null;
  subs.push({ id: "search", label: "Tìm kiếm tên thương hiệu", weight: 10, score: search, note: search == null ? "Cần Search Console để chấm" : `Vị trí trung bình ${bs!.position!.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} khi tìm tên thương hiệu` });

  const scored = subs.filter((s) => s.score != null);
  const w = scored.reduce((a, s) => a + s.weight, 0);
  const total = subs.reduce((a, s) => a + s.weight, 0);
  return { score: w ? Math.round((scored.reduce((a, s) => a + s.score! * s.weight, 0) / w) * 10) / 10 : null, coverage: Math.round((w / total) * 100), subs };
}
