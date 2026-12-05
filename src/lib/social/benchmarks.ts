// Mốc tham chiếu năm 2026 (số toàn cầu, mọi ngành). Dùng để định hướng, không phải chuẩn bắt buộc.
import type { Platform } from "./types";

export type Benchmark = { er: number | null; postsPerMonth: number | null; source: string };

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
