import { resolveNs, resolveTxt } from "node:dns/promises";
import { gcall, GoogleApiError, SCOPES, serviceAccountEmail, serviceAccountProjectId } from "./connectors/google";

/** Tên miền gốc, bỏ www. */
export function siteHost(domain: string): string {
  try {
    return new URL(domain.includes("://") ? domain : `https://${domain}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return domain.replace(/^www\./, "").toLowerCase();
  }
}

/** Link bật một Google API trong project Cloud của service account. */
export function enableApiUrl(api: string): string {
  const pid = serviceAccountProjectId();
  return `https://console.cloud.google.com/apis/library/${api}${pid ? `?project=${pid}` : ""}`;
}

export function gscUsersUrl(property: string): string {
  return `https://search.google.com/search-console/users?resource_id=${encodeURIComponent(property)}`;
}

/** Lỗi gọn cho giao diện, kèm link bật API nếu đó là nguyên nhân. */
export function explainGoogleError(e: unknown): { message: string; enableUrl?: string } {
  if (e instanceof GoogleApiError) {
    if (e.reason === "SERVICE_DISABLED" || e.reason === "accessNotConfigured") {
      const api = e.activationUrl?.match(/apis\/api\/([^/]+)/)?.[1] ?? "";
      const NAMES: Record<string, string> = {
        "siteverification.googleapis.com": "Site Verification API",
        "analyticsadmin.googleapis.com": "Google Analytics Admin API",
        "analyticsdata.googleapis.com": "Google Analytics Data API",
        "searchconsole.googleapis.com": "Google Search Console API",
        "webmasters.googleapis.com": "Google Search Console API",
      };
      return { message: `${NAMES[api] ?? "API cần dùng"} chưa được bật trong project Google Cloud.`, enableUrl: e.activationUrl };
    }
    if (e.status === 403) return { message: "Service account chưa có quyền với tài nguyên này." };
    return { message: e.message };
  }
  return { message: String((e as Error)?.message ?? e) };
}

// ---------- Search Console ----------

export type GscSite = { siteUrl: string; permissionLevel: string };

export async function listGscSites(): Promise<GscSite[]> {
  const j = await gcall("https://www.googleapis.com/webmasters/v3/sites", { op: "gsc.sites" });
  return (j.siteEntry ?? []).filter((s: GscSite) => s.permissionLevel !== "siteUnverifiedUser");
}

/** Tìm property khớp tên miền: ưu tiên Domain property, sau đó URL-prefix https. */
export function matchGsc(sites: GscSite[], host: string): GscSite | null {
  const hostOf = (s: string) => (s.startsWith("sc-domain:") ? s.slice(10) : siteHost(s));
  const same = sites.filter((s) => hostOf(s.siteUrl) === host);
  const rank = (s: GscSite) => (s.siteUrl.startsWith("sc-domain:") ? 0 : s.siteUrl.startsWith("https://") ? 1 : 2);
  return same.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

// ---------- GA4 ----------

export type Ga4Property = { propertyId: string; displayName: string; account: string; hosts: string[]; measurementIds: string[] };

/** Measurement ID (G-...) của các web stream thuộc một property. */
export async function ga4MeasurementIds(propertyId: string): Promise<string[]> {
  const s = await gcall(`https://analyticsadmin.googleapis.com/v1beta/properties/${propertyId}/dataStreams`, { op: "ga4.dataStreams" });
  return (s.dataStreams ?? []).map((d: any) => d.webStreamData?.measurementId).filter(Boolean);
}

/** Liệt kê các property GA4 service account xem được, kèm tên miền của web stream. Cần Analytics Admin API. */
export async function listGa4Properties(): Promise<Ga4Property[]> {
  const out: Ga4Property[] = [];
  let pageToken = "";
  do {
    const j = await gcall(`https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200${pageToken ? `&pageToken=${pageToken}` : ""}`, { op: "ga4.accountSummaries" });
    for (const a of j.accountSummaries ?? []) {
      for (const p of a.propertySummaries ?? []) {
        out.push({ propertyId: String(p.property).replace("properties/", ""), displayName: p.displayName, account: a.displayName, hosts: [], measurementIds: [] });
      }
    }
    pageToken = j.nextPageToken ?? "";
  } while (pageToken);
  await Promise.all(
    out.map(async (p) => {
      try {
        const s = await gcall(`https://analyticsadmin.googleapis.com/v1beta/properties/${p.propertyId}/dataStreams`, { op: "ga4.dataStreams" });
        p.hosts = (s.dataStreams ?? []).map((d: any) => d.webStreamData?.defaultUri).filter(Boolean).map(siteHost);
        p.measurementIds = (s.dataStreams ?? []).map((d: any) => d.webStreamData?.measurementId).filter(Boolean);
      } catch {
        /* bỏ qua property không đọc được stream */
      }
    }),
  );
  return out;
}

export function matchGa4(props: Ga4Property[], host: string): Ga4Property | null {
  return props.find((p) => p.hosts.includes(host)) ?? null;
}

// ---------- DNS ----------

const DNS_PROVIDERS: [RegExp, string][] = [
  [/cloudflare/i, "Cloudflare"],
  [/awsdns/i, "Amazon Route 53"],
  [/domaincontrol/i, "GoDaddy"],
  [/registrar-servers/i, "Namecheap"],
  [/googledomains|squarespace/i, "Google Domains / Squarespace"],
  [/pavietnam/i, "P.A Việt Nam"],
  [/matbao/i, "Mắt Bão"],
  [/nhanhoa|zonedns.vn/i, "Nhân Hòa"],
  [/inet\.vn/i, "iNET"],
  [/tenten/i, "Tenten"],
  [/hostinger/i, "Hostinger"],
  [/azdigi/i, "AZDIGI"],
  [/vietnix/i, "Vietnix"],
];

export async function dnsInfo(host: string) {
  const ns = await resolveNs(host).catch(() => [] as string[]);
  const txt = (await resolveTxt(host).catch(() => [] as string[][])).map((r) => r.join(""));
  const provider = DNS_PROVIDERS.find(([re]) => ns.some((n) => re.test(n)))?.[1] ?? null;
  return { ns, provider, googleTxt: txt.filter((t) => t.startsWith("google-site-verification=")) };
}

// ---------- Xác minh tên miền (Site Verification API) ----------

export type VerifyMethod = "DNS_TXT" | "META";

function siteFor(host: string, method: VerifyMethod, origin: string) {
  return method === "DNS_TXT" ? { type: "INET_DOMAIN", identifier: host } : { type: "SITE", identifier: `${new URL(origin).origin}/` };
}

/** Property Search Console tương ứng với cách xác minh. */
export function propertyFor(host: string, method: VerifyMethod, origin: string) {
  return method === "DNS_TXT" ? `sc-domain:${host}` : `${new URL(origin).origin}/`;
}

export async function requestVerificationToken(host: string, method: VerifyMethod, origin: string): Promise<string> {
  const j = await gcall("https://www.googleapis.com/siteVerification/v1/token", {
    body: { site: siteFor(host, method, origin), verificationMethod: method },
    scope: SCOPES.siteVerification,
    op: "siteVerification.token",
  });
  return j.token as string;
}

/** Xác minh, thêm property vào Search Console, và thêm email nhân viên làm chủ sở hữu (để họ thấy trong giao diện Search Console). */
export async function verifyAndCreateProperty(host: string, method: VerifyMethod, origin: string, ownerEmails: string[]) {
  const site = siteFor(host, method, origin);
  const res = await gcall(`https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=${method}`, {
    body: { site },
    scope: SCOPES.siteVerification,
    op: "siteVerification.insert",
  });
  const property = propertyFor(host, method, origin);
  await gcall(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}`, { method: "PUT", scope: SCOPES.webmasters, op: "gsc.sites.add" });

  const ownersAdded: string[] = [];
  let ownerError: string | null = null;
  const extra = ownerEmails.map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  if (extra.length) {
    const owners = [...new Set([...(res.owners ?? []), serviceAccountEmail(), ...extra].filter(Boolean))];
    try {
      await gcall(`https://www.googleapis.com/siteVerification/v1/webResource/${res.id}`, {
        method: "PUT",
        body: { site, owners },
        scope: SCOPES.siteVerification,
        op: "siteVerification.update",
      });
      ownersAdded.push(...extra);
    } catch (e) {
      ownerError = explainGoogleError(e).message;
    }
  }
  return { property, ownersAdded, ownerError };
}

/** Kiểm tra service account còn đọc được property đã lưu không. */
export async function gscAccessOk(property: string): Promise<boolean> {
  const sites = await listGscSites();
  return sites.some((s) => s.siteUrl === property);
}
