import type { CrawlResult, CrawledPage } from "../crawler/crawl";
import type { PsiResult } from "../connectors/pagespeed";
import type { TitleSerp } from "./title-query";

export type Group = "crawl" | "onpage" | "performance" | "content" | "structure" | "authority" | "measurement";
export type Severity = "error" | "warning" | "notice";
export type Need = "gsc" | "psi" | "ga4" | "backlinks" | "keywords" | "serp";
export type Effort = "S" | "M" | "L";
export type Pillar = "technical" | "content" | "authority" | "measurement";

export const GROUPS: Record<Group, { label: string; weight: number; pillar: Pillar }> = {
  crawl: { label: "Thu thập và lập chỉ mục", weight: 20, pillar: "technical" },
  onpage: { label: "On-page", weight: 20, pillar: "technical" },
  performance: { label: "Hiệu suất và trải nghiệm", weight: 15, pillar: "technical" },
  content: { label: "Nội dung", weight: 15, pillar: "content" },
  structure: { label: "Cấu trúc và liên kết nội bộ", weight: 10, pillar: "technical" },
  authority: { label: "Uy tín", weight: 10, pillar: "authority" },
  measurement: { label: "Đo lường và chuyển đổi", weight: 10, pillar: "measurement" },
};

export const SEVERITY_WEIGHT: Record<Severity, number> = { error: 3, warning: 2, notice: 0 };
export const SEVERITY_LABEL: Record<Severity, string> = { error: "Lỗi", warning: "Cảnh báo", notice: "Lưu ý" };
export const EFFORT_VALUE: Record<Effort, number> = { S: 1, M: 2, L: 4 };

export type AuditContext = {
  crawl: CrawlResult;
  project: { id: number; domain: string; language_code: string; gsc_property: string | null; ga4_property: string | null };
  psi: PsiResult[];
  gscInspections: Map<string, { verdict?: string; coverageState?: string }>;
  ga4KeyEvents: string[] | null;
  backlinks: { referring_domains: number; backlinks: number; broken_backlinks: number } | null;
  clusters: { name: string; landing_exists: boolean }[];
  placedLinks: { total: number; missing: number };
  priorityUrls: Set<string>;
  /** Truy vấn người dùng hay gõ và kết quả tìm kiếm top 10 cho từng trang được so title (khóa: URL trang). */
  titleSerp: Map<string, TitleSerp>;
  available: Set<Need>;
};

export type PageHit = { url: string; details?: Record<string, unknown> };

type Base = {
  id: string;
  group: Group;
  severity: Severity;
  blocker?: boolean;
  effort: Effort;
  title: string;
  why: string;
  fix: string;
  needs?: Need;
};

export type PageCheck = Base & {
  scope: "page";
  applies: "all" | "html" | "indexable";
  test: (p: CrawledPage, ctx: AuditContext) => Record<string, unknown> | null | false;
};

export type SiteCheck = Base & {
  scope: "site";
  /** Tập trang dùng làm mẫu số khi tính tỷ lệ (mặc định: trang indexable). */
  applies?: "all" | "html" | "indexable";
  test: (ctx: AuditContext) => { pages?: PageHit[]; ratio?: number; details?: Record<string, unknown> } | null;
};

export type CheckDef = PageCheck | SiteCheck;

export type IssueRow = { check_id: string; page_url: string | null; details: Record<string, unknown> };
