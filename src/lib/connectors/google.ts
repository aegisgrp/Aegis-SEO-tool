import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { env, features } from "../env";
import { recordUsage } from "../usage";

type SaKey = { client_email: string; private_key: string; project_id?: string };
const GSC_GA4_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly";
const cached = new Map<string, { token: string; exp: number }>();

function loadKey(): SaKey {
  const raw = env.googleSaJson || readFileSync(env.googleSaFile, "utf8");
  return JSON.parse(raw);
}

export function serviceAccountEmail(): string | null {
  if (!features.google) return null;
  try {
    return loadKey().client_email;
  } catch {
    return null;
  }
}

export function serviceAccountProjectId(): string | null {
  if (!features.google) return null;
  try {
    return loadKey().project_id ?? null;
  } catch {
    return null;
  }
}

async function accessToken(scope = GSC_GA4_SCOPE): Promise<string> {
  const hit = cached.get(scope);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const key = loadKey();
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: key.client_email,
    scope,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(key.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
  });
  const j: any = await res.json();
  if (!res.ok) throw new Error(`Google auth lỗi: ${j.error_description ?? j.error}`);
  cached.set(scope, { token: j.access_token, exp: Date.now() + j.expires_in * 1000 });
  return j.access_token;
}

/** Header xác thực PageSpeed bằng service account (scope openid, quota tính vào project Google Cloud). */
export async function pageSpeedAuthHeaders(): Promise<Record<string, string> | null> {
  if (!features.google) return null;
  try {
    const key = loadKey();
    const token = await accessToken("openid");
    return { authorization: `Bearer ${token}`, ...(key.project_id ? { "x-goog-user-project": key.project_id } : {}) };
  } catch {
    return null;
  }
}

/** Lỗi Google API kèm lý do và link bật API (nếu API chưa bật trong project). */
export class GoogleApiError extends Error {
  constructor(message: string, public status: number, public reason?: string, public activationUrl?: string) {
    super(message);
  }
}

export const SCOPES = {
  read: GSC_GA4_SCOPE,
  webmasters: "https://www.googleapis.com/auth/webmasters",
  siteVerification: "https://www.googleapis.com/auth/siteverification",
};

/** Gọi Google API bằng service account. */
export async function gcall(url: string, opts: { method?: string; body?: unknown; scope?: string; projectId?: number; op?: string } = {}): Promise<any> {
  const token = await accessToken(opts.scope ?? GSC_GA4_SCOPE);
  const res = await fetch(url, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(60000),
  });
  const j: any = await res.json().catch(() => ({}));
  await recordUsage(opts.projectId, "google", opts.op ?? "google", 0);
  if (!res.ok) {
    const info = (j?.error?.details ?? []).find((d: any) => d.reason);
    const activationUrl = info?.metadata?.activationUrl ?? j?.error?.message?.match(/https:\/\/console\.developers\.google\.com\/\S+?(?=\s|$)/)?.[0];
    throw new GoogleApiError(`Google API ${res.status}: ${j?.error?.message ?? "lỗi"}`, res.status, info?.reason ?? j?.error?.status, activationUrl);
  }
  return j;
}

function gapi(url: string, body?: unknown, projectId?: number, op = "google"): Promise<any> {
  return gcall(url, { body, projectId, op });
}

export type GscRow = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };

export async function gscQuery(
  property: string,
  body: { startDate: string; endDate: string; dimensions: string[]; rowLimit?: number; dimensionFilterGroups?: unknown[] },
  projectId?: number,
): Promise<GscRow[]> {
  const j = await gapi(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { rowLimit: 25000, ...body },
    projectId,
    "gsc.searchAnalytics",
  );
  return j.rows ?? [];
}

/** Như gscQuery nhưng lật trang cho tới khi hết dữ liệu hoặc đủ maxRows. */
export async function gscQueryAll(
  property: string,
  body: { startDate: string; endDate: string; dimensions: string[]; dimensionFilterGroups?: unknown[] },
  projectId?: number,
  maxRows = 50000,
): Promise<GscRow[]> {
  const out: GscRow[] = [];
  const page = 25000;
  for (let startRow = 0; startRow < maxRows; startRow += page) {
    const j = await gapi(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
      { ...body, rowLimit: Math.min(page, maxRows - startRow), startRow },
      projectId,
      "gsc.searchAnalytics",
    );
    const rows: GscRow[] = j.rows ?? [];
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

export async function gscInspectUrl(property: string, url: string, projectId?: number) {
  const j = await gapi(
    "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
    { inspectionUrl: url, siteUrl: property },
    projectId,
    "gsc.urlInspection",
  );
  const r = j.inspectionResult?.indexStatusResult ?? {};
  return { verdict: r.verdict as string | undefined, coverageState: r.coverageState as string | undefined, robotsTxtState: r.robotsTxtState, indexingState: r.indexingState, googleCanonical: r.googleCanonical };
}

export async function gscSitemaps(property: string, projectId?: number) {
  const j = await gapi(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/sitemaps`, undefined, projectId, "gsc.sitemaps");
  return (j.sitemap ?? []) as { path: string; errors?: string; warnings?: string; lastDownloaded?: string }[];
}

export async function ga4OrganicDaily(propertyId: string, startDate: string, endDate: string, projectId?: number) {
  const j = await gapi(
    `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
    {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "date" }],
      metrics: [{ name: "sessions" }, { name: "keyEvents" }],
      dimensionFilter: { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { value: "Organic Search" } } },
      limit: 1000,
    },
    projectId,
    "ga4.runReport",
  );
  return (j.rows ?? []).map((r: any) => ({
    date: `${r.dimensionValues[0].value.slice(0, 4)}-${r.dimensionValues[0].value.slice(4, 6)}-${r.dimensionValues[0].value.slice(6, 8)}`,
    sessions: Number(r.metricValues[0].value),
    conversions: Number(r.metricValues[1].value),
  }));
}

/** Kiểm tra GA4 có ghi nhận key event nào trong 28 ngày (dùng cho nhóm Đo lường). */
export async function ga4KeyEventNames(propertyId: string, projectId?: number): Promise<string[]> {
  const j = await gapi(
    `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
    { dateRanges: [{ startDate: "28daysAgo", endDate: "today" }], dimensions: [{ name: "eventName" }], metrics: [{ name: "keyEvents" }], limit: 100 },
    projectId,
    "ga4.keyEvents",
  );
  return (j.rows ?? []).filter((r: any) => Number(r.metricValues[0].value) > 0).map((r: any) => r.dimensionValues[0].value);
}
