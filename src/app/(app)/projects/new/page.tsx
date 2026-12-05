import { PageHead, Card } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { MARKETS } from "@/lib/connectors/dataforseo";
import { createProject } from "../../actions";

export default function NewProject() {
  return (
    <>
      <PageHead title="Tạo project" crumbs={[{ href: "/", label: "Project" }]} sub="Domain, thị trường đo và đối thủ. Có thể sửa sau trong Cài đặt." />
      <Card>
        <form action={createProject} style={{ maxWidth: 640 }}>
          <div className="grid grid-2 mb">
            <label className="choice"><input type="radio" name="stage" value="client" defaultChecked style={{ width: "auto" }} /><span><strong>Khách đang làm</strong><br /><span className="small muted">Đã ký hợp đồng. Tool tự quét hằng tuần, theo dõi KPI và tạo báo cáo tháng.</span></span></label>
            <label className="choice"><input type="radio" name="stage" value="prospect" style={{ width: "auto" }} /><span><strong>Khách tiềm năng</strong><br /><span className="small muted">Chưa ký. Chỉ quét dữ liệu công khai để làm proposal, không chạy định kỳ.</span></span></label>
          </div>
          <div className="grid grid-2">
            <div className="field"><label>Tên project</label><input name="name" required placeholder="VietCham Singapore" /></div>
            <div className="field"><label>Domain</label><input name="domain" required placeholder="https://example.com" /></div>
          </div>
          <div className="grid grid-3">
            <div className="field">
              <label>Thị trường đo</label>
              <select name="market" defaultValue="0">
                {MARKETS.map((m, i) => <option key={i} value={i}>{m.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Thiết bị</label>
              <select name="device" defaultValue="mobile"><option value="mobile">Mobile</option><option value="desktop">Desktop</option></select>
            </div>
            <div className="field"><label>Ngày bắt đầu (hợp đồng)</label><input type="date" name="start_date" defaultValue={new Date().toISOString().slice(0, 10)} /></div>
          </div>
          <div className="field">
            <label>Đối thủ (mỗi dòng một domain)</label>
            <textarea name="competitors" placeholder={"doithu1.com\ndoithu2.com"} />
            <div className="help">3 đến 5 đối thủ. Dùng cho nghiên cứu từ khóa và so sánh SERP.</div>
          </div>
          <div className="grid grid-2">
            <div className="field"><label>Tên thương hiệu</label><input name="brand_name" placeholder="Để trống thì dùng tên project" /></div>
            <div className="field"><label>Ngành nghề</label><input name="industry" placeholder="Ví dụ: công ty luật, nha khoa, bất động sản" /></div>
          </div>
          <div className="field row"><input type="checkbox" name="run_audit" id="ra" defaultChecked style={{ width: "auto" }} /><label htmlFor="ra" style={{ margin: 0 }}>Quét website ngay sau khi tạo (tool cũng tự tìm các kênh mạng xã hội trên website)</label></div>
          <p className="small faint">Với khách đang làm, KPI mặc định: tháng 4 (5% Top 5, 20% Top 10), tháng 6 (15%, 40%), tháng 8 (30%, 60%). Sửa trong Cài đặt.</p>
          <SubmitButton>Tạo project</SubmitButton>
        </form>
      </Card>
    </>
  );
}
