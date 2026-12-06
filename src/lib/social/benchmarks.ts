// Mốc so sánh cho mạng xã hội. Ưu tiên nhóm đối thủ cùng ngành, cùng khu vực do người dùng chọn;
// chưa đủ đối thủ thì dùng mốc toàn cầu năm 2026 và ghi rõ nguồn.
import type { Metrics, Platform } from "./types";

export type Benchmark = { er: number | null; postsPerMonth: number | null; source: string };

/** Mốc toàn cầu, mọi ngành. Dùng để định hướng, không phải chuẩn bắt buộc. */
export const BENCHMARKS: Record<Platform, Benchmark> = {
  // Tỷ lệ tương tác trung bình theo người theo dõi (%), Socialinsider 2026; số bài mỗi tháng theo trung vị bài mỗi tuần của Rival IQ 2026
  facebook: { er: 0.15, postsPerMonth: 12, source: "Socialinsider 2026, Rival IQ 2026" },
  instagram: { er: 0.48, postsPerMonth: 16, source: "Socialinsider 2026, Rival IQ 2026" },
  tiktok: { er: 3.7, postsPerMonth: 8, source: "Socialinsider 2026, Rival IQ 2026" },
  youtube: { er: 0.21, postsPerMonth: 4, source: "Rival IQ 2026; số video mỗi tháng là mức tham khảo nội bộ" },
  linkedin: { er: null, postsPerMonth: 4, source: "Mức tham khảo nội bộ: một bài mỗi tuần" },
  zalo: { er: null, postsPerMonth: 4, source: "Mức tham khảo nội bộ: một bài mỗi tuần" },
  gmaps: { er: null, postsPerMonth: null, source: "" },
};

export type From = "peers" | "global" | null;
/** Mốc đã chọn cho một nền tảng, kèm nguồn của từng con số. */
export type Resolved = {
  er: number | null;
  erFrom: From;
  postsPerMonth: number | null;
  postsFrom: From;
  /** Trung vị người theo dõi của nhóm đối thủ (chỉ để so sánh, không tính điểm). */
  followers: number | null;
  /** Số đối thủ có số liệu trên nền tảng này. */
  peers: number;
};
export type PeerInput = { platform: Platform; owner?: string; metrics: Pick<Metrics, "engagementRate" | "postsPerMonth" | "followers"> };

/** Cần ít nhất chừng này đối thủ có số liệu trên một nền tảng thì mới dùng trung vị của nhóm làm mốc. */
export const MIN_PEERS = 2;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const round = (n: number | null, d: number) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

/**
 * Chọn mốc cho từng nền tảng. Mỗi con số xét riêng: đủ đối thủ và trung vị lớn hơn 0 thì lấy của nhóm,
 * nếu không thì lấy mốc toàn cầu (nhóm toàn kênh bỏ không cho ra mốc 0 thì vô nghĩa).
 */
export function resolveBenchmarks(peers: PeerInput[], minPeers = MIN_PEERS): Record<Platform, Resolved> {
  const out = {} as Record<Platform, Resolved>;
  for (const platform of Object.keys(BENCHMARKS) as Platform[]) {
    const g = BENCHMARKS[platform];
    // Một đối thủ có nhiều kênh trên cùng nền tảng thì chỉ tính kênh đông người theo dõi nhất, để một bên không tự thành cả nhóm
    const main = new Map<string, PeerInput>();
    peers.filter((p) => p.platform === platform).forEach((p, i) => {
      const key = p.owner ?? `#${i}`;
      const cur = main.get(key);
      if (!cur || (p.metrics.followers ?? -1) > (cur.metrics.followers ?? -1)) main.set(key, p);
    });
    const mine = [...main.values()];
    const vals = (k: "engagementRate" | "postsPerMonth" | "followers") => mine.map((p) => p.metrics[k]).filter((v): v is number => v != null && Number.isFinite(v));
    const pick = (k: "engagementRate" | "postsPerMonth", global: number | null, d: number): [number | null, From] => {
      const v = vals(k);
      const med = v.length >= minPeers ? median(v) : null;
      if (med != null && med > 0) return [round(med, d), "peers"];
      return [global, global == null ? null : "global"];
    };
    const [er, erFrom] = pick("engagementRate", g.er, 2);
    const [postsPerMonth, postsFrom] = pick("postsPerMonth", g.postsPerMonth, 1);
    const f = vals("followers");
    out[platform] = { er, erFrom, postsPerMonth, postsFrom, followers: f.length >= minPeers ? Math.round(median(f)!) : null, peers: mine.filter((p) => p.metrics.engagementRate != null || p.metrics.postsPerMonth != null || p.metrics.followers != null).length };
  }
  return out;
}

/** Mốc toàn cầu ở dạng Resolved, dùng khi chưa có nhóm so sánh. */
export const GLOBAL: Record<Platform, Resolved> = resolveBenchmarks([]);

export const FROM_LABEL: Record<"peers" | "global", string> = { peers: "nhóm đối thủ", global: "toàn cầu" };
