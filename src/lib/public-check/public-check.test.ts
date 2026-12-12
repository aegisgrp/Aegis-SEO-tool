import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { FetchResult } from "../connectors/http";
import { CHECKS } from "../checks/registry";
import { checkTarget, isBlockedAddress, safeFetch } from "./safe-fetch";
import { ALL_IDS, runPublicCheck, type PublicCheckResult } from "./run";
import { handlePublicCheck } from "./handler";

const PUBLIC_IP = async () => [{ address: "93.184.216.34", family: 4 }];

// ---------- 1. Bộ chặn địa chỉ nội bộ ----------

test("chặn địa chỉ nội bộ và URL sai dạng, cho qua địa chỉ công khai", async () => {
  const bad = [
    "http://127.0.0.1",
    "http://localhost",
    "http://db:5432",
    "http://db",
    "http://10.0.0.5",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]",
    "http://[::ffff:127.0.0.1]",
    "http://2130706433",
    "http://0x7f.1/",
    "ftp://example.com",
    "https://user:pw@example.com",
    "https://example.com:8443",
    "http://printer.local/",
    "http://api.internal/",
  ];
  for (const u of bad) assert.notEqual(await checkTarget(u, { resolve: PUBLIC_IP }), null, `lẽ ra phải chặn ${u}`);
  assert.equal(await checkTarget("https://example.com", { resolve: PUBLIC_IP }), null);
  assert.equal(await checkTarget("https://example.com:443/a", { resolve: PUBLIC_IP }), null);
  assert.equal(await checkTarget("https://example.com:8443", { resolve: PUBLIC_IP }), "invalid_url");
  assert.equal(await checkTarget("https://user:pw@example.com", { resolve: PUBLIC_IP }), "invalid_url");
  assert.equal(await checkTarget("http://127.0.0.1:3100", { resolve: PUBLIC_IP }), "forbidden_target");
  assert.equal(await checkTarget("http://db:5432", { resolve: PUBLIC_IP }), "forbidden_target");
  assert.equal(await checkTarget("ftp://example.com", { resolve: PUBLIC_IP }), "invalid_url");
  // Tên miền công khai nhưng phân giải ra địa chỉ nội bộ (kể cả chỉ một trong nhiều địa chỉ)
  const mixed = async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.1.2.3", family: 4 }];
  assert.equal(await checkTarget("https://rebind.example.com", { resolve: mixed }), "forbidden_target");
});

test("phân loại đúng các dải địa chỉ", () => {
  for (const ip of ["0.1.2.3", "10.9.9.9", "100.64.0.1", "127.0.0.1", "169.254.1.1", "172.16.0.1", "172.31.255.255", "192.0.0.8", "192.168.1.1", "198.18.0.1", "198.19.255.1", "224.0.0.1", "255.255.255.255",
    "::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1", "64:ff9b::7f00:1", "::ffff:7f00:1", "::ffff:10.0.0.1", "::127.0.0.1", "not-an-ip"]) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
  for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "100.128.0.1", "198.20.0.1", "2606:4700::1111", "::ffff:8.8.8.8"]) {
    assert.equal(isBlockedAddress(ip), false, ip);
  }
});

// ---------- 2. Chuyển hướng về địa chỉ nội bộ ----------

test("chuyển hướng về địa chỉ nội bộ thì dừng, không gọi tới đó; kết nối đi đúng địa chỉ đã kiểm", async () => {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url ?? "");
    const port = (server.address() as AddressInfo).port;
    if (req.url === "/") return res.writeHead(302, { location: `http://127.0.0.1:${port}/secret` }).end();
    if (req.url === "/hop") return res.writeHead(301, { location: "/ok" }).end();
    if (req.url === "/loop") return res.writeHead(302, { location: "/loop" }).end();
    if (req.url === "/big") return res.writeHead(200, { "content-type": "text/html" }).end("x".repeat(3_000_000));
    if (req.url === "/ok") return res.writeHead(200, { "content-type": "text/html" }).end("<html>hello</html>");
    res.writeHead(404).end("no");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const deps = { resolve: PUBLIC_IP, dial: () => "127.0.0.1", extraPorts: [port] };
  try {
    const bad = await safeFetch(`http://public.example.com:${port}/`, deps);
    assert.equal(bad.status, 0);
    assert.equal(bad.error, "forbidden_target");
    assert.deepEqual(hits, ["/"]);

    const ok = await safeFetch(`http://public.example.com:${port}/hop`, deps);
    assert.equal(ok.status, 200);
    assert.match(ok.body, /hello/);
    assert.equal(ok.redirects.length, 1);
    assert.equal(ok.finalUrl, `http://public.example.com:${port}/ok`);

    const loop = await safeFetch(`http://public.example.com:${port}/loop`, deps);
    assert.equal(loop.error, "too_many_redirects");
    assert.equal(loop.redirects.length, 4);

    const big = await safeFetch(`http://public.example.com:${port}/big`, { ...deps, maxBytes: 1000 });
    assert.equal(big.status, 200);
    assert.equal(big.bytes, 1000);

    // Tên miền đổi sang địa chỉ nội bộ ngay lúc mở kết nối: bị chặn
    let calls = 0;
    const rebind = { ...deps, resolve: async () => (++calls === 1 ? [{ address: "93.184.216.34", family: 4 }] : [{ address: "127.0.0.1", family: 4 }]) };
    const before = hits.length;
    const rb = await safeFetch(`http://public.example.com:${port}/ok`, rebind);
    assert.equal(rb.status, 0);
    assert.equal(hits.length, before, "không được mở kết nối tới địa chỉ nội bộ");
  } finally {
    server.close();
  }
});

// ---------- 3. runPublicCheck trên HTML mẫu ----------

const PAGE = "https://site.test/gioi-thieu-cong-ty";
const WORDS = Array.from({ length: 140 }, (_, i) => `nội dung ${i}`).join(" ");

function html(o: { title?: string | null; h1?: string[]; imgAlt?: boolean; robots?: string; canonical?: string } = {}) {
  const title = o.title === undefined ? "Giới thiệu công ty luật Aegis tại Hà Nội" : o.title;
  const h1 = o.h1 ?? ["Giới thiệu công ty"];
  return `<!doctype html><html lang="vi"><head>
${title === null ? "" : `<title>${title}</title>`}
<meta name="description" content="Công ty luật Aegis tư vấn pháp lý doanh nghiệp, sở hữu trí tuệ và đầu tư tại Việt Nam.">
<meta name="viewport" content="width=device-width, initial-scale=1">
${o.robots ? `<meta name="robots" content="${o.robots}">` : ""}
<link rel="canonical" href="${o.canonical ?? PAGE}">
<meta property="og:title" content="Giới thiệu"><meta property="og:image" content="https://site.test/og.png">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[]}</script>
</head><body><main>
${h1.map((h) => `<h1>${h}</h1>`).join("")}<h2>Đội ngũ</h2>
<p>${WORDS}</p>
<img src="/a.jpg" ${o.imgAlt === false ? "" : 'alt="Văn phòng"'}>
<a href="/dich-vu">Dịch vụ</a> <a href="/lien-he">Liên hệ</a> <a href="/tin-tuc/bai-1">Bài viết đầu tiên</a> <a href="/tai-lieu.pdf">Tải hồ sơ</a>
</main></body></html>`;
}

function fakeSite(pageBody: string, pageStatus = 200, extra: Record<string, Partial<FetchResult>> = {}) {
  const routes: Record<string, Partial<FetchResult>> = {
    "https://site.test/robots.txt": { status: 200, body: "User-agent: *\nAllow: /\nSitemap: https://site.test/sitemap.xml\n" },
    "https://site.test/sitemap.xml": { status: 200, body: "<?xml version='1.0'?><urlset></urlset>" },
    "http://site.test/": { status: 200, finalUrl: "https://site.test/", redirects: [{ url: "http://site.test/", status: 301 }] },
    [PAGE]: { status: pageStatus, body: pageBody, headers: { "content-type": "text/html; charset=utf-8" } },
    "https://site.test/dich-vu": { status: 200 },
    "https://site.test/lien-he": { status: 200 },
    "https://site.test/tin-tuc/bai-1": { status: 200 },
    ...extra,
  };
  const calls: string[] = [];
  const fetch = async (url: string): Promise<FetchResult> => {
    calls.push(url);
    const r = routes[url] ?? { status: 404 };
    return { url, finalUrl: url, status: 0, headers: {}, body: "", redirects: [], ms: 120, bytes: (r.body ?? "").length, ...r } as FetchResult;
  };
  return { fetch, calls };
}

const run = (body: string, status = 200, extra: Record<string, Partial<FetchResult>> = {}) => {
  const site = fakeSite(body, status, extra);
  return runPublicCheck(PAGE, { resolve: PUBLIC_IP, fetch: site.fetch }).then((r) => ({ r, calls: site.calls }));
};
const byId = (r: PublicCheckResult) => new Map(r.checks.map((c) => [c.id, c]));
const triggered = (r: PublicCheckResult) => r.checks.filter((c) => c.triggered).map((c) => c.id).sort();
const INDEXABLE = CHECKS.filter((c) => c.scope === "page" && c.applies === "indexable" && ALL_IDS.includes(c.id)).map((c) => c.id);

test("đủ 41 mã, đúng thứ tự, mọi mã đều có trong registry hoặc do cổng tự tính", () => {
  assert.equal(ALL_IDS.length, 41);
  assert.equal(new Set(ALL_IDS).size, 41);
  const own = ["blocked_by_robots", "canonical_other", "broken_internal_link", "link_to_redirect"];
  for (const id of ALL_IDS) assert.ok(own.includes(id) || CHECKS.some((c) => c.id === id), id);
});

test("trang tốt: ok, đủ mã, không mã nào có lỗi", async () => {
  const { r, calls } = await run(html());
  assert.equal(r.version, "public-check-v1");
  assert.equal(r.status, "ok");
  assert.equal(r.reason, null);
  assert.deepEqual(r.checks.map((c) => c.id), ALL_IDS);
  assert.deepEqual(triggered(r), []);
  assert.ok(r.checks.every((c) => c.ran), `chưa chạy: ${r.checks.filter((c) => !c.ran).map((c) => c.id)}`);
  assert.equal(r.page.pageType, "about");
  assert.equal(r.page.title, "Giới thiệu công ty luật Aegis tại Hà Nội");
  assert.deepEqual(r.site, { origin: "https://site.test", https: true, httpRedirectsToHttps: true, robotsFound: true, sitemapFound: true });
  // Bỏ file .pdf, không lấy lại chính trang đích
  assert.deepEqual(r.links, { internalTotal: 3, sampled: 3 });
  assert.ok(!calls.includes("https://site.test/tai-lieu.pdf"));
});

test("thiếu title, hai H1, ảnh thiếu alt: đúng ba mã có lỗi, bằng chứng đúng khóa", async () => {
  const { r } = await run(html({ title: null, h1: ["Một", "Hai"], imgAlt: false }));
  assert.deepEqual(triggered(r), ["h1_multiple", "img_alt_missing", "title_missing"]);
  const m = byId(r);
  assert.deepEqual(m.get("title_missing")!.details, {});
  assert.deepEqual(m.get("h1_multiple")!.details, { h1: ["Một", "Hai"] });
  assert.deepEqual(Object.keys(m.get("img_alt_missing")!.details!).sort(), ["count", "examples", "total"]);
  assert.equal(m.get("title_too_long")!.details, null);
});

test("trang noindex: noindex_page có lỗi, các mã chỉ áp dụng cho trang được index đều chưa đo", async () => {
  const { r } = await run(html({ robots: "noindex, follow" }));
  const m = byId(r);
  assert.equal(m.get("noindex_page")!.triggered, true);
  assert.ok(INDEXABLE.length > 10);
  for (const id of INDEXABLE) assert.deepEqual([id, m.get(id)!.ran, m.get(id)!.triggered], [id, false, false]);
  assert.deepEqual(triggered(r), ["noindex_page"]);
});

test("canonical sang URL khác: canonical_other có lỗi", async () => {
  const { r } = await run(html({ canonical: "https://site.test/trang-khac" }));
  const m = byId(r);
  assert.deepEqual(m.get("canonical_other")!.details, { canonical: "https://site.test/trang-khac" });
  assert.equal(m.get("title_missing")!.ran, false);
  // Dấu / cuối không tính là khác
  const same = await run(html({ canonical: PAGE + "/" }));
  assert.equal(byId(same.r).get("canonical_other")!.triggered, false);
});

test("trang 404: unreadable, http_error, http_4xx có lỗi, mã cần HTML chưa đo", async () => {
  const { r } = await run("<html><body>Không tìm thấy</body></html>", 404);
  assert.equal(r.status, "unreadable");
  assert.equal(r.reason, "http_error");
  assert.equal(r.page.httpStatus, 404);
  const m = byId(r);
  assert.deepEqual(m.get("http_4xx")!.details, { status: 404 });
  assert.equal(m.get("http_5xx")!.ran, true);
  for (const id of ["title_missing", "noindex_page", "canonical_missing", "mixed_content", "canonical_other", "broken_internal_link", "link_to_redirect"]) assert.equal(m.get(id)!.ran, false, id);
  // Phần không cần HTML vẫn đo
  for (const id of ["robots_missing", "sitemap_missing", "https_missing", "http_not_redirected"]) assert.equal(m.get(id)!.ran, true, id);
});

test("trang chỉ có khung JavaScript: partial, js_shell", async () => {
  const shell = `<!doctype html><html><head><title>App</title></head><body><div id="root"></div>${'<script src="/s.js"></script>'.repeat(5)}</body></html>`;
  const { r } = await run(shell);
  assert.equal(r.status, "partial");
  assert.equal(r.reason, "js_shell");
  assert.equal(r.page.jsShell, true);
});

test("robots.txt chặn Googlebot: không lấy trang, blocked_by_robots", async () => {
  const { r, calls } = await run(html(), 200, { "https://site.test/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /\n" } });
  assert.equal(r.status, "unreadable");
  assert.equal(r.reason, "blocked_by_robots");
  assert.ok(!calls.includes(PAGE), "không được lấy trang bị chặn");
  const m = byId(r);
  assert.deepEqual(m.get("blocked_by_robots")!.details, { agent: "googlebot" });
  assert.equal(m.get("robots_blocks_all")!.triggered, true);
  assert.equal(m.get("http_4xx")!.ran, false);
});

test("link hỏng và link chuyển hướng trong mẫu; chi tiết bị cắt gọn", async () => {
  const { r } = await run(html(), 200, {
    "https://site.test/lien-he": { status: 404 },
    "https://site.test/dich-vu": { status: 200, finalUrl: "https://site.test/dich-vu/", redirects: [{ url: "https://site.test/dich-vu", status: 301 }] },
  });
  const m = byId(r);
  assert.deepEqual(m.get("broken_internal_link")!.details, { broken: [{ href: "https://site.test/lien-he", status: 404 }], sampled: 3, total: 3 });
  assert.deepEqual(m.get("link_to_redirect")!.details, { links: ["https://site.test/dich-vu"], sampled: 3, total: 3 });

  const longTitle = "Tiêu đề ".repeat(80);
  const t = await run(html({ title: longTitle }));
  const d = byId(t.r).get("title_too_long")!.details!;
  assert.equal((d.title as string).length, 300);
});

test("không đo được sitemap và robots thì ghi là chưa đo, không báo lỗi", async () => {
  const { r } = await run(html(), 200, {
    "https://site.test/robots.txt": { status: 0, error: "timeout" },
    "https://site.test/sitemap.xml": { status: 0, error: "timeout" },
    "https://site.test/sitemap_index.xml": { status: 0, error: "timeout" },
  });
  const m = byId(r);
  for (const id of ["robots_missing", "robots_blocks_all", "ai_bots_blocked", "sitemap_missing", "sitemap_not_in_robots", "blocked_by_robots"]) {
    assert.deepEqual([id, m.get(id)!.ran], [id, false]);
  }
});

test("URL do khách nhập: thêm https, chặn địa chỉ nội bộ", async () => {
  // Trỏ vào máy nội bộ thì luôn là forbidden_target, kể cả khi cổng cũng sai
  await assert.rejects(runPublicCheck("http://127.0.0.1:3100", { resolve: PUBLIC_IP }), { code: "forbidden_target" });
  await assert.rejects(runPublicCheck("http://db:5432", { resolve: PUBLIC_IP }), { code: "forbidden_target" });
  await assert.rejects(runPublicCheck("https://user:pw@10.0.0.1", { resolve: PUBLIC_IP }), { code: "forbidden_target" });
  // Tên miền công khai nhưng sai cổng hoặc có tên đăng nhập: invalid_url
  await assert.rejects(runPublicCheck("https://site.test:8443/", { resolve: PUBLIC_IP }), { code: "invalid_url" });
  await assert.rejects(runPublicCheck("https://user:pw@site.test/", { resolve: PUBLIC_IP }), { code: "invalid_url" });
  await assert.rejects(runPublicCheck("http://127.0.0.1", { resolve: PUBLIC_IP }), { code: "forbidden_target" });
  await assert.rejects(runPublicCheck("db", { resolve: PUBLIC_IP }), { code: "forbidden_target" });
  await assert.rejects(runPublicCheck("ftp://site.test", { resolve: PUBLIC_IP }), { code: "invalid_url" });
  const site = fakeSite(html());
  const r = await runPublicCheck("site.test/gioi-thieu-cong-ty#phan-2", { resolve: PUBLIC_IP, fetch: site.fetch });
  assert.equal(r.page.requestedUrl, PAGE);
});

// ---------- 4. Route ----------

const TOKEN = "k".repeat(48);
const post = (body: unknown, auth?: string, raw?: string) =>
  new Request("http://localhost/api/public/check", {
    method: "POST",
    headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
    body: raw ?? JSON.stringify(body),
  });

test("route: khóa, thân yêu cầu, địa chỉ nội bộ, giới hạn lượt", async () => {
  const fakeRun = async () => ({ status: "ok" }) as unknown as PublicCheckResult;
  assert.equal((await handlePublicCheck(post({ url: "https://a.vn" }), { token: TOKEN, run: fakeRun })).status, 401);
  assert.equal((await handlePublicCheck(post({ url: "https://a.vn" }, "Bearer sai"), { token: TOKEN, run: fakeRun })).status, 401);
  const disabled = await handlePublicCheck(post({ url: "https://a.vn" }, `Bearer ${TOKEN}`), { token: "", run: fakeRun });
  assert.equal(disabled.status, 503);
  assert.deepEqual(await disabled.json(), { error: "disabled" });
  assert.equal((await handlePublicCheck(post({ url: "https://a.vn" }, `Bearer ${"k".repeat(20)}`), { token: "k".repeat(20), run: fakeRun })).status, 503);

  const ok = await handlePublicCheck(post({ url: "https://a.vn" }, `Bearer ${TOKEN}`), { token: TOKEN, run: fakeRun });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("cache-control"), "no-store");

  assert.equal((await handlePublicCheck(post(null, `Bearer ${TOKEN}`, "{không phải json"), { token: TOKEN, run: fakeRun })).status, 400);
  assert.equal((await handlePublicCheck(post({ url: "x".repeat(5000) }, `Bearer ${TOKEN}`), { token: TOKEN, run: fakeRun })).status, 400);
  assert.equal((await handlePublicCheck(post({ url: 42 }, `Bearer ${TOKEN}`), { token: TOKEN, run: fakeRun })).status, 400);

  // Địa chỉ nội bộ đi qua runPublicCheck thật
  const internal = await handlePublicCheck(post({ url: "http://127.0.0.1" }, `Bearer ${TOKEN}`), { token: TOKEN });
  assert.equal(internal.status, 403);
  assert.deepEqual(await internal.json(), { error: "forbidden_target" });
  for (const url of ["http://127.0.0.1:3100", "http://db:5432"]) {
    const r = await handlePublicCheck(post({ url }, `Bearer ${TOKEN}`), { token: TOKEN });
    assert.equal(r.status, 403, url);
  }
  const badPort = await handlePublicCheck(post({ url: "https://93.184.216.34:8443/" }, `Bearer ${TOKEN}`), { token: TOKEN });
  assert.equal(badPort.status, 400);

  // Lỗi không lường trước: 500, không lộ thông điệp gốc
  const boom = await handlePublicCheck(post({ url: "https://a.vn" }, `Bearer ${TOKEN}`), { token: TOKEN, run: async () => { throw new Error("mật khẩu db là abc"); } });
  assert.equal(boom.status, 500);
  assert.deepEqual(await boom.json(), { error: "internal" });

  // Lượt thứ ba khi đang có hai lượt chạy
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const slow = async () => {
    await gate;
    return { status: "ok" } as unknown as PublicCheckResult;
  };
  const a = handlePublicCheck(post({ url: "https://a.vn" }, `Bearer ${TOKEN}`), { token: TOKEN, run: slow });
  const b = handlePublicCheck(post({ url: "https://b.vn" }, `Bearer ${TOKEN}`), { token: TOKEN, run: slow });
  await new Promise((r) => setTimeout(r, 20));
  const c = await handlePublicCheck(post({ url: "https://c.vn" }, `Bearer ${TOKEN}`), { token: TOKEN, run: slow });
  assert.equal(c.status, 429);
  assert.equal(c.headers.get("retry-after"), "10");
  release();
  assert.deepEqual([(await a).status, (await b).status], [200, 200]);
  // Xong hai lượt thì nhận lượt mới
  assert.equal((await handlePublicCheck(post({ url: "https://d.vn" }, `Bearer ${TOKEN}`), { token: TOKEN, run: fakeRun })).status, 200);
});

// ---------- 5. Không đụng tới database, hàng đợi, AI ----------

test("cổng công khai không nạp module database, hàng đợi, chi phí hay AI", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  const seen = new Set<string>();
  const resolveImport = (from: string, spec: string): string | null => {
    let base: string;
    if (spec.startsWith("@/")) base = path.join(root, "src", spec.slice(2));
    else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
    else return null;
    for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) if (existsSync(f)) return f;
    return null;
  };
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(file, "utf8");
    // Bỏ qua `import type` / `export type`: bị xóa khi biên dịch, không nạp module lúc chạy
    const specs = [
      ...[...src.matchAll(/\b(import|export)\s+(type\s+)?[^;'"]*?\bfrom\s*["']([^"']+)["']/g)].filter((m) => !m[2]).map((m) => m[3]),
      ...[...src.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]),
      ...[...src.matchAll(/^\s*import\s*["']([^"']+)["']/gm)].map((m) => m[1]),
    ];
    for (const spec of specs) {
      const next = resolveImport(file, spec);
      if (next) walk(next);
    }
  };
  walk(path.join(root, "src/app/api/public/check/route.ts"));
  const rel = [...seen].map((f) => path.relative(root, f).replace(/\\/g, "/"));
  assert.ok(rel.includes("src/lib/public-check/run.ts"));
  const banned = rel.filter((f) => /^src\/lib\/(db|jobs|usage|users|session|settings)\.ts$|^src\/lib\/ai\/|^src\/lib\/connectors\/(dataforseo|pagespeed|scrapecreators|google)\.ts$/.test(f));
  assert.deepEqual(banned, []);
});
