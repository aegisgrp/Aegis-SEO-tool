import { env } from "../env";
import { recordUsage } from "../usage";
import { pageSpeedAuthHeaders } from "./google";

export type PsiResult = {
  url: string;
  strategy: "mobile" | "desktop";
  perfScore: number | null;
  lcpMs: number | null;
  inpMs: number | null;
  cls: number | null;
  fieldData: boolean;
  error?: string;
};

/** opts.record = false: không ghi api_usage (cổng công khai không được ghi database). */
export async function runPageSpeed(
  url: string,
  strategy: "mobile" | "desktop" = "mobile",
  projectId?: number,
  opts: { record?: boolean } = {},
): Promise<PsiResult> {
  const qs = new URLSearchParams({ url, strategy, category: "performance" });
  // Ưu tiên API key; không có thì dùng service account Google (đủ quota, khỏi tạo key riêng)
  const headers = env.psiKey ? {} : ((await pageSpeedAuthHeaders()) ?? {});
  if (env.psiKey) qs.set("key", env.psiKey);
  try {
    const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${qs}`, { headers, signal: AbortSignal.timeout(90000) });
    const j: any = await res.json();
    if (opts.record !== false) await recordUsage(projectId, "pagespeed", "runPagespeed", 0);
    if (!res.ok) return { url, strategy, perfScore: null, lcpMs: null, inpMs: null, cls: null, fieldData: false, error: j?.error?.message ?? `HTTP ${res.status}` };
    const field = j.loadingExperience?.metrics;
    const audits = j.lighthouseResult?.audits ?? {};
    const hasField = Boolean(field?.LARGEST_CONTENTFUL_PAINT_MS);
    return {
      url,
      strategy,
      perfScore: j.lighthouseResult?.categories?.performance?.score != null ? Math.round(j.lighthouseResult.categories.performance.score * 100) : null,
      lcpMs: hasField ? field.LARGEST_CONTENTFUL_PAINT_MS.percentile : audits["largest-contentful-paint"]?.numericValue ?? null,
      inpMs: field?.INTERACTION_TO_NEXT_PAINT?.percentile ?? null,
      cls: hasField && field.CUMULATIVE_LAYOUT_SHIFT_SCORE ? field.CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile / 100 : audits["cumulative-layout-shift"]?.numericValue ?? null,
      fieldData: hasField,
    };
  } catch (e: any) {
    return { url, strategy, perfScore: null, lcpMs: null, inpMs: null, cls: null, fieldData: false, error: String(e?.message ?? e) };
  }
}
