// Proposal được dựng thành một dãy "khối". Word và PDF cùng đọc dãy này nên nội dung luôn khớp nhau.
import type { Agency } from "../settings";
import type { OwnerRole } from "../checks/guide";

export type Tone = "good" | "warn" | "bad";

export type Block =
  | { t: "cover"; kicker: string; title: string; client: string; domain: string; meta: string[]; contact: string[] }
  | { t: "toc"; title: string; items: string[] }
  | { t: "h1"; text: string; newPage: boolean }
  | { t: "h2"; text: string }
  | { t: "h3"; text: string }
  | { t: "p"; text: string; label?: string; muted?: boolean }
  | { t: "list"; items: string[]; ordered?: boolean }
  | { t: "table"; head: string[]; rows: string[][]; widths: number[] }
  | { t: "scores"; rows: { label: string; score: number | null; note: string }[] }
  | { t: "callout"; title: string; text: string; tone?: Tone };

export type RecLite = {
  id: number;
  title: string;
  pillar: string;
  kind: string;
  phase: string | null;
  impact: number;
  effort: string;
  owner: OwnerRole;
  severity: string | null;
  why: string;
  steps: string[];
  verify: string;
  evidence: { label: string; value: string }[];
  examples: { url: string; note?: string }[];
  estGain: number | null;
};

export type Narrative = {
  overview: string[];
  strengths: string[];
  weaknesses: string[];
  approach: string;
  expected: string[];
  social?: string;
};

export type PlatformLite = {
  platform: string;
  label: string;
  url: string;
  handle: string | null;
  followers: number | null;
  postsPerMonth: number | null;
  engagementRate: number | null;
  benchmark: number | null;
  /** Nguồn của mốc: nhóm đối thủ hay toàn cầu (bản quét cũ không có các trường này). */
  benchmarkFrom?: "peers" | "global" | null;
  benchmarkPosts?: number | null;
  postsFrom?: "peers" | "global" | null;
  benchmarkFollowers?: number | null;
  lastPost: string | null;
  score: number | null;
  status: string;
  source: string;
  notes: string[];
};

export type BrandLite = {
  date: string;
  score: number | null;
  coverage: number;
  subs: { id: string; label: string; score: number | null; note: string }[];
  platforms: PlatformLite[];
  missing: string[];
  reviews: { rating: number | null; count: number | null; source: string } | null;
  brandSearch: { label: string; value: string }[];
  review: { strengths: string[]; weaknesses: string[]; themes: string[]; tone: string } | null;
  /** Đang so với ai: nhóm đối thủ cùng ngành, cùng khu vực hay mốc toàn cầu. */
  compare?: {
    industry: string | null;
    region: string | null;
    mode: "peers" | "mixed" | "global";
    text: string;
    peerCount: number;
    rows: { owner: string; platform: string; label: string; url: string; followers: number | null; postsPerMonth: number | null; engagementRate: number | null; lastPostDays: number | null; asOf: string }[];
  };
};

export type ProposalData = {
  version: 1;
  generatedAt: string;
  stage: "client" | "prospect";
  client: { name: string; brand: string; domain: string; host: string; industry: string | null };
  agency: Agency;
  audit: {
    runId: number;
    date: string;
    pages: number;
    score: number | null;
    coverage: number | null;
    siteKind: string | null;
    groups: { id: string; label: string; score: number | null; partial: boolean }[];
    counts: { error: number; warning: number; notice: number };
    checksRun: number;
    checksTotal: number;
    available: string[];
  } | null;
  recs: RecLite[];
  kpis: { label: string; current: string; target: string; how: string }[];
  requests: { title: string; why: string; status: string }[];
  brand: BrandLite | null;
  narrative: Narrative | null;
};

export type PriceRow = { item: string; desc: string; time: string; cost: string };

export type ProposalEdits = {
  title?: string;
  summary?: string;
  closing?: string;
  hidden?: string[];
  pricing?: PriceRow[];
};

/** newPage: mục lớn bắt đầu ở trang mới; mục ngắn đi liền mục trước để không bỏ trống trang. */
export const SECTIONS: { id: string; title: string; newPage?: boolean }[] = [
  { id: "summary", title: "Tóm tắt điều hành", newPage: true },
  { id: "scorecard", title: "Bảng điểm hiện trạng", newPage: true },
  { id: "priorities", title: "Ưu tiên hàng đầu" },
  { id: "website", title: "Website và SEO", newPage: true },
  { id: "social", title: "Mạng xã hội", newPage: true },
  { id: "brand", title: "Thương hiệu trên Google" },
  { id: "roadmap", title: "Lộ trình 30, 60, 90 ngày", newPage: true },
  { id: "kpi", title: "KPI và cách đo" },
  { id: "pricing", title: "Hạng mục và chi phí", newPage: true },
  { id: "requests", title: "Cần từ phía khách hàng" },
  { id: "appendix", title: "Phụ lục: phương pháp và nguồn dữ liệu" },
];
