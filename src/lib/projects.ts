import { notFound } from "next/navigation";
import { sql } from "./db";

export type Project = {
  id: number;
  name: string;
  domain: string;
  country: string;
  language_code: string;
  location_code: number;
  device: string;
  start_date: Date;
  gsc_property: string | null;
  ga4_property: string | null;
  monthly_budget_usd: string;
  max_pages: number;
  crawl_rps: string;
  render_js: "auto" | "never" | "always";
  audit_schedule: string;
  rank_schedule: string;
  brand_name: string | null;
  logo_url: string | null;
  notes: string | null;
  stage: "client" | "prospect";
  industry: string | null;
  region: string | null;
  created_at: Date;
};

export async function listProjects(): Promise<Project[]> {
  return (await sql`select * from projects order by name`) as unknown as Project[];
}

export async function getProject(id: string | number): Promise<Project> {
  const n = Number(id);
  if (!Number.isInteger(n)) notFound();
  const [p] = await sql`select * from projects where id = ${n}`;
  if (!p) notFound();
  return p as unknown as Project;
}

export function market(p: Project) {
  return { location_code: p.location_code, language_code: p.language_code, device: p.device };
}

/** Tháng thứ mấy của hợp đồng (1 = tháng đầu). */
export function contractMonth(p: Project, at = new Date()): number {
  const s = new Date(p.start_date);
  return (at.getFullYear() - s.getFullYear()) * 12 + (at.getMonth() - s.getMonth()) + 1;
}
