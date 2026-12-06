import { features, env } from "@/lib/env";
import { serviceAccountEmail } from "@/lib/connectors/google";
import { playwrightAvailable } from "@/lib/crawler/render";
import Link from "next/link";
import { PageHead, Card, Badge } from "@/components/ui";

function Status({ ok, label }: { ok: boolean; label?: string }) {
  return ok ? <Badge tone="good">{label ?? "Đã kết nối"}</Badge> : <Badge tone="warn">Chưa cấu hình</Badge>;
}

export default async function Setup() {
  const pw = await playwrightAvailable();
  const sa = serviceAccountEmail();
  return (
    <>
      <PageHead title="Kết nối dữ liệu" sub="Điền khóa vào file .env ở thư mục dự án rồi khởi động lại app (npm run dev) và worker (npm run worker)." />
      <div className="stack">
        <Card title="DataForSEO: từ khóa, SERP, thứ hạng, backlink, Google Trends" actions={<Status ok={features.dataforseo} />}>
          <ol className="small">
            <li>Đăng ký tại dataforseo.com, nạp tối thiểu 50 USD.</li>
            <li>Vào Dashboard → API Access, lấy login (email) và password API (khác mật khẩu đăng nhập).</li>
            <li>Điền <code>DATAFORSEO_LOGIN</code> và <code>DATAFORSEO_PASSWORD</code> trong .env.</li>
          </ol>
          <p className="small faint">Ước tính: đo 200 từ khóa mỗi tuần khoảng 0,5 USD/tháng; nghiên cứu từ khóa ban đầu 5 đến 15 USD/khách.</p>
        </Card>
        <Card title="ScrapeCreators: số liệu công khai của Facebook, Instagram, TikTok, YouTube, LinkedIn" actions={<Status ok={features.scrapecreators} />}>
          <ol className="small">
            <li>Đăng ký tại scrapecreators.com. Tài khoản mới có 100 credit miễn phí để thử.</li>
            <li>Vào trang tài khoản, sao chép API key.</li>
            <li>Điền <code>SCRAPECREATORS_API_KEY</code> trong .env rồi khởi động lại app và worker.</li>
          </ol>
          <p className="small faint">Mỗi lần quét một thương hiệu dùng khoảng 5 đến 15 credit. Gói 47 USD có 25.000 credit, không hết hạn. Zalo OA và Google Maps nhập số tay. Riêng YouTube: nếu bật <strong>YouTube Data API v3</strong> trong Google Cloud (cùng project với service account) thì tool lấy được cả lượt thích và bình luận, không tốn credit.</p>
        </Card>
        <Card title="Google service account: Search Console và GA4" actions={<Status ok={features.google} />}>
          <ol className="small">
            <li>Vào console.cloud.google.com, tạo project (ví dụ "seo-workbench").</li>
            <li>APIs & Services → Library: bật <strong>Google Search Console API</strong>, <strong>Google Analytics Data API</strong>, <strong>PageSpeed Insights API</strong>.</li>
            <li>IAM & Admin → Service Accounts → Create. Vào service account → Keys → Add key → JSON, tải file về.</li>
            <li>Đặt file vào thư mục dự án (ví dụ <code>service-account.json</code>, đã được loại khỏi git), rồi điền <code>GOOGLE_SERVICE_ACCOUNT_FILE=service-account.json</code>.</li>
            <li>Bật thêm <strong>Site Verification API</strong> (để app tự tạo Search Console cho khách chưa có) và <strong>Google Analytics Admin API</strong> (để app tự tìm property GA4).</li>
            <li>Với từng khách: nhân viên vào project → <strong>Kết nối Google</strong>. Trang đó soạn sẵn tin nhắn gửi khách, tự tìm property và tự kết nối.</li>
          </ol>
          {sa && <p className="small">Email service account hiện tại: <code>{sa}</code></p>}
        </Card>
        <Card title="PageSpeed Insights: Core Web Vitals" actions={<Status ok={Boolean(env.psiKey) || features.google} />}>
          <p className="small">{env.psiKey ? "Đang dùng PAGESPEED_API_KEY." : features.google ? "Đang dùng service account Google ở trên (cần bật PageSpeed Insights API trong project), không cần key riêng." : "Cấu hình service account Google ở trên là đủ. Hoặc tạo API key riêng: APIs & Services → Credentials → API key, điền PAGESPEED_API_KEY."} Miễn phí 25.000 lượt/ngày.</p>
        </Card>
        <Card title="AI (Claude, GPT): brief, giải thích lỗi, chấm trend, tóm tắt báo cáo, trợ lý" actions={<Status ok={features.ai} />}>
          <p className="small">Kết nối gói đăng ký hoặc API key và chọn model cho từng việc ở trang <Link href="/models">Mô hình AI</Link>. Chưa kết nối thì tool dùng mẫu soạn sẵn. Chạy bằng API key ước tính 3 đến 6 USD/khách/tháng.</p>
        </Card>
        <Card title="Playwright: render JavaScript khi crawl" actions={<Status ok={pw} label="Đã cài" />}>
          <p className="small">Cần cho site dựng bằng React, Vue... Cài: <code>npm i playwright</code> rồi <code>npx playwright install chromium</code>, khởi động lại worker.</p>
        </Card>
      </div>
    </>
  );
}
