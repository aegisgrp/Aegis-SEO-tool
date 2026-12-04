// Hướng dẫn và kiểm tra việc gắn GA4 lên website khách.

export type SiteKind = "wordpress" | "nextjs" | "platform" | "gtm" | "other";

export const SITE_KINDS: { id: SiteKind; label: string }[] = [
  { id: "wordpress", label: "WordPress" },
  { id: "nextjs", label: "Next.js / React tự code" },
  { id: "platform", label: "Wix, Shopify, Haravan, LadiPage..." },
  { id: "gtm", label: "Đã có Google Tag Manager" },
  { id: "other", label: "Không rõ / loại khác" },
];

export const MEASUREMENT_ID = /^G-[A-Z0-9]{4,12}$/;

/** Đoán loại website từ HTML trang chủ. */
export function detectSiteKind(html: string): SiteKind {
  if (/GTM-[A-Z0-9]{4,9}/.test(html)) return "gtm";
  if (/\/wp-content\/|\/wp-includes\//i.test(html)) return "wordpress";
  if (/cdn\.shopify\.com|static\.wixstatic\.com|haravan|hstatic\.net|ladipage|ladicdn|sapo\.vn|bizweb\.dktcdn/i.test(html)) return "platform";
  if (/\/_next\/static\//.test(html)) return "nextjs";
  return "other";
}

const snippet = (id: string) => `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${id}');
</script>`;

/** Tin nhắn gửi người làm web theo loại website. */
export function devMessage(kind: SiteKind, host: string, id: string): string {
  const head = `Chào anh/chị, nhờ anh/chị gắn giúp em Google Analytics 4 vào website ${host}.
Mã đo lường (Measurement ID): ${id}
`;
  const foot = `

Lưu ý: chỉ gắn MỘT cách duy nhất, gắn hai nơi thì lượt truy cập bị đếm đôi. Gắn xong anh/chị nhắn em để em kiểm tra ạ. Cảm ơn anh/chị!`;
  const body: Record<SiteKind, string> = {
    wordpress: `
Website dùng WordPress, cách làm:
1. Vào Plugins → Add New, cài và kích hoạt "Site Kit by Google" (hoặc plugin "Insert Headers and Footers").
2. Nếu dùng Site Kit: kết nối Google, bật Analytics và chọn đúng property có mã ${id}.
3. Nếu dùng plugin chèn mã: dán đoạn dưới vào phần Header.

${snippet(id)}`,
    nextjs: `
Website dùng Next.js, cách làm (App Router):
1. Chạy: npm i @next/third-parties
2. Trong app/layout.tsx thêm:
   import { GoogleAnalytics } from "@next/third-parties/google";
   và đặt <GoogleAnalytics gaId="${id}" /> bên trong thẻ <html>, sau </body>.
3. Nếu dùng Pages Router: đặt cùng component đó trong pages/_app.tsx.
4. Deploy lại website.`,
    platform: `
Website dùng nền tảng có sẵn, cách làm:
1. Vào trang quản trị website, tìm mục Cài đặt → Google Analytics (hoặc Marketing / Tracking / Mã nhúng).
2. Dán mã ${id} vào ô Google Analytics 4.
3. Nếu nền tảng chỉ cho dán mã: dán đoạn dưới vào phần <head>.

${snippet(id)}
4. Lưu và xuất bản website.`,
    gtm: `
Website đã có Google Tag Manager, cách làm:
1. Mở tagmanager.google.com, chọn container của website.
2. Tags → New → Google Tag, điền Tag ID: ${id}.
3. Trigger: "Initialization - All Pages".
4. Bấm Submit → Publish.`,
    other: `
Cách làm: dán đoạn mã dưới vào phần <head> của TẤT CẢ các trang, rồi đưa lên website.

${snippet(id)}`,
  };
  return head + body[kind] + foot;
}

export type TagCheck = {
  at: string;
  url: string;
  expected: string | null;
  status: "ok" | "wrong_id" | "code_only" | "missing" | "error";
  sentIds: string[]; // mã GA4 thực sự gửi dữ liệu
  codeIds: string[]; // mã GA4 thấy trong trang
  pageViews: number; // số lượt page_view gửi cho mã đúng trong một lần tải
  gtm: string[];
  error?: string;
};

/** Mở trang bằng trình duyệt thật và xem có dữ liệu GA4 được gửi đi không. Chặn lượt gửi để không làm bẩn số liệu. */
export async function checkGa4Tag(url: string, expected: string | null): Promise<TagCheck> {
  const base: TagCheck = { at: new Date().toISOString(), url, expected, status: "error", sentIds: [], codeIds: [], pageViews: 0, gtm: [] };
  let browser: import("playwright").Browser | undefined;
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const sent = new Set<string>();
    const seen = new Set<string>();
    const gtm = new Set<string>();
    const views = new Map<string, number>();
    await context.route(/\/g\/collect\?/, async (route) => {
      const req = route.request();
      const tid = new URL(req.url()).searchParams.get("tid");
      if (tid) {
        sent.add(tid);
        const payload = `${req.url()}\n${req.postData() ?? ""}`;
        views.set(tid, (views.get(tid) ?? 0) + (payload.match(/(^|[?&\n])en=page_view(&|$)/gm)?.length ?? 0));
      }
      // Trả lời giả "đã nhận" (không gửi tới Google); nếu hủy request thì gtag gửi lại và đếm sai
      await route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" }, body: "" });
    });
    context.on("request", (req) => {
      const u = req.url();
      const g = u.match(/googletagmanager\.com\/gtag\/js\?id=(G-[A-Z0-9]+)/);
      if (g) seen.add(g[1]);
      const m = u.match(/googletagmanager\.com\/gtm\.js\?id=(GTM-[A-Z0-9]+)/);
      if (m) gtm.add(m[1]);
    });
    const page = await context.newPage();
    const resp = await page.goto(url, { waitUntil: "load", timeout: 45000 });
    if (!resp || resp.status() >= 400) throw new Error(`Website trả về HTTP ${resp?.status() ?? "không phản hồi"}`);
    // GA4 thường gửi sau vài giây; cuộn trang để kích hoạt các cách gắn tải trễ
    await page.mouse.wheel(0, 800);
    await page.waitForTimeout(9000);
    for (const id of (await page.content()).match(/\bG-[A-Z0-9]{8,12}\b/g) ?? []) seen.add(id);

    const sentIds = [...sent];
    const codeIds = [...seen];
    const target = expected ?? sentIds[0] ?? null;
    const status: TagCheck["status"] =
      target && sent.has(target) ? "ok" : sentIds.length ? "wrong_id" : (expected ? seen.has(expected) : seen.size > 0) ? "code_only" : "missing";
    return { ...base, status, sentIds, codeIds, gtm: [...gtm], pageViews: target ? (views.get(target) ?? 0) : 0 };
  } catch (e) {
    return { ...base, error: String((e as Error)?.message ?? e).split("\n")[0].slice(0, 300) };
  } finally {
    await browser?.close().catch(() => {});
  }
}
