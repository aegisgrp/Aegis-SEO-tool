import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { serviceAccountEmail } from "@/lib/connectors/google";
import { MARKETS } from "@/lib/connectors/dataforseo";
import { monthSpend } from "@/lib/usage";
import { PageHead, Card, fmtUsd } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { updateProject, deleteProject } from "../../../actions";

export default async function Settings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const p = await getProject(id);
  const comps = await sql`select domain from competitors where project_id = ${p.id} order by id`;
  const kpis = await sql`select * from kpi_targets where project_id = ${p.id} order by month_index`;
  const spend = await monthSpend(p.id);
  const sa = serviceAccountEmail();
  const marketIdx = MARKETS.findIndex((m) => m.location_code === p.location_code && m.language_code === p.language_code);

  return (
    <>
      <PageHead title="Cài đặt" sub={`${p.name} · ${p.stage === "prospect" ? "Khách tiềm năng" : "Khách đang làm"}`} />
      {saved && <div className="notice good mb">Đã lưu.</div>}
      <form action={updateProject}>
        <input type="hidden" name="id" value={p.id} />
        <div className="grid grid-2">
          <Card title="Thông tin chung">
            <div className="field"><label>Tên project</label><input name="name" defaultValue={p.name} required /></div>
            <div className="field"><label>Domain</label><input name="domain" defaultValue={p.domain} required /></div>
            <div className="grid grid-2">
              <div className="field">
                <label>Thị trường đo</label>
                <select name="market" defaultValue={marketIdx >= 0 ? String(marketIdx) : ""}>
                  {marketIdx < 0 && <option value="">Tùy chỉnh ({p.country}, {p.language_code}, {p.location_code})</option>}
                  {MARKETS.map((m, i) => <option key={i} value={i}>{m.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Thiết bị</label>
                <select name="device" defaultValue={p.device}><option value="mobile">Mobile</option><option value="desktop">Desktop</option></select>
              </div>
            </div>
            <div className="field"><label>Ngày bắt đầu hợp đồng</label><input type="date" name="start_date" defaultValue={new Date(p.start_date).toISOString().slice(0, 10)} /></div>
            <div className="field"><label>Đối thủ (mỗi dòng một domain)</label><textarea name="competitors" defaultValue={comps.map((c) => c.domain).join("\n")} /></div>
            <div className="field"><label>Ghi chú</label><textarea name="notes" defaultValue={p.notes ?? ""} /></div>
          </Card>

          <div className="stack">
            <Card title="Kết nối Google" actions={<Link className="btn sm primary" href={`/p/${p.id}/google`}>Hướng dẫn kết nối</Link>}>
              {sa ? (
                <p className="small">Trang <Link href={`/p/${p.id}/google`}>Kết nối Google</Link> tự tìm property, soạn sẵn tin nhắn gửi khách và có thể tự tạo Search Console. Chỉ sửa tay hai ô dưới khi cần.</p>
              ) : (
                <p className="small faint">Chưa cấu hình service account. Xem trang Kết nối dữ liệu.</p>
              )}
              <div className="field"><label>Search Console property</label><input name="gsc_property" defaultValue={p.gsc_property ?? ""} placeholder="sc-domain:example.com hoặc https://example.com/" /></div>
              <div className="field"><label>GA4 Property ID</label><input name="ga4_property" defaultValue={p.ga4_property ?? ""} placeholder="123456789" /></div>
            </Card>
            <Card title="KPI cam kết">
              <div className="field">
                <label>Mỗi dòng: tháng thứ, % Top 5, % Top 10</label>
                <textarea name="kpi" defaultValue={kpis.map((k) => `${k.month_index}, ${Number(k.top5_pct)}, ${Number(k.top10_pct)}`).join("\n")} />
                <div className="help">Ví dụ "4, 5, 20" nghĩa là cuối tháng 4: 5% từ khóa Top 5 và 20% Top 10.</div>
              </div>
            </Card>
            <Card title="Lịch và giới hạn">
              <div className="grid grid-2">
                <div className="field"><label>Audit tự động</label>
                  <select name="audit_schedule" defaultValue={p.audit_schedule}><option value="weekly">Hằng tuần</option><option value="monthly">Hằng tháng</option><option value="off">Tắt</option></select>
                </div>
                <div className="field"><label>Đo thứ hạng</label>
                  <select name="rank_schedule" defaultValue={p.rank_schedule}><option value="weekly">Hằng tuần (nhóm ưu tiên hằng ngày)</option><option value="daily">Hằng ngày toàn bộ</option><option value="off">Tắt</option></select>
                </div>
                <div className="field"><label>Số trang crawl tối đa</label><input type="number" name="max_pages" defaultValue={p.max_pages} /></div>
                <div className="field"><label>Tốc độ crawl (request/giây)</label><input type="number" step="0.5" name="crawl_rps" defaultValue={Number(p.crawl_rps)} /></div>
                <div className="field"><label>Render JavaScript</label>
                  <select name="render_js" defaultValue={p.render_js}><option value="auto">Tự phát hiện</option><option value="never">Không</option><option value="always">Luôn luôn</option></select>
                  <div className="help">Cần cài Playwright (xem Kết nối dữ liệu).</div>
                </div>
                <div className="field"><label>Hạn mức API mỗi tháng (USD)</label><input type="number" step="1" name="monthly_budget_usd" defaultValue={Number(p.monthly_budget_usd)} />
                  <div className="help">Đã dùng tháng này: {fmtUsd(spend)}</div>
                </div>
              </div>
            </Card>
            <Card title="Báo cáo">
              <div className="field"><label>Tên thương hiệu trên báo cáo</label><input name="brand_name" defaultValue={p.brand_name ?? ""} /></div>
              <div className="field"><label>Ngành nghề (AI dùng khi viết nhận định)</label><input name="industry" defaultValue={p.industry ?? ""} placeholder="Ví dụ: công ty luật" /></div>
              <div className="field"><label>URL logo khách</label><input name="logo_url" defaultValue={p.logo_url ?? ""} /></div>
            </Card>
          </div>
        </div>
        <div className="mt"><SubmitButton>Lưu cài đặt</SubmitButton></div>
      </form>
      <hr />
      <form action={deleteProject}>
        <input type="hidden" name="id" value={p.id} />
        <SubmitButton className="btn danger" confirm={`Xóa project ${p.name} và toàn bộ dữ liệu?`}>Xóa project</SubmitButton>
      </form>
      {!features.dataforseo && <p className="small faint mt">DataForSEO chưa cấu hình: từ khóa, thứ hạng, backlink đang tắt.</p>}
    </>
  );
}
