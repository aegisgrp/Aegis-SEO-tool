import { env } from "../env";

export type FetchResult = {
  url: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  body: string;
  redirects: { url: string; status: number }[];
  ms: number;
  bytes: number;
  error?: string;
};

/** GET có theo dõi chuỗi redirect thủ công (tối đa 10 bước). */
export async function fetchUrl(
  url: string,
  opts: { timeoutMs?: number; maxBytes?: number; method?: "GET" | "HEAD"; userAgent?: string } = {},
): Promise<FetchResult> {
  const started = Date.now();
  const redirects: { url: string; status: number }[] = [];
  let current = url;
  for (let i = 0; i <= 10; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20000);
    try {
      const res = await fetch(current, {
        method: opts.method ?? "GET",
        redirect: "manual",
        signal: ctrl.signal,
        headers: {
          "user-agent": opts.userAgent ?? env.userAgent,
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-language": "vi,en;q=0.8",
        },
      });
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => (headers[k] = v));
      if (res.status >= 300 && res.status < 400 && headers.location) {
        redirects.push({ url: current, status: res.status });
        current = new URL(headers.location, current).toString();
        await res.body?.cancel();
        continue;
      }
      let body = "";
      let bytes = 0;
      if (opts.method !== "HEAD") {
        const buf = new Uint8Array(await res.arrayBuffer());
        bytes = buf.byteLength;
        const max = opts.maxBytes ?? 5_000_000;
        body = new TextDecoder("utf-8").decode(buf.byteLength > max ? buf.slice(0, max) : buf);
      }
      return { url, finalUrl: current, status: res.status, headers, body, redirects, ms: Date.now() - started, bytes };
    } catch (e: any) {
      return {
        url, finalUrl: current, status: 0, headers: {}, body: "", redirects, ms: Date.now() - started, bytes: 0,
        error: e?.name === "AbortError" ? "timeout" : String(e?.cause?.code ?? e?.message ?? e),
      };
    } finally {
      clearTimeout(timer);
    }
  }
  return { url, finalUrl: current, status: 0, headers: {}, body: "", redirects, ms: Date.now() - started, bytes: 0, error: "too_many_redirects" };
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
