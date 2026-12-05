import { getAgency, getAgencyLogo } from "@/lib/settings";
import { PageHead, Card } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { saveAgency } from "./actions";

export default async function AgencyPage({ searchParams }: { searchParams: Promise<{ saved?: string; err?: string }> }) {
  const q = await searchParams;
  const a = await getAgency();
  const logo = await getAgencyLogo();
  return (
    <>
      <PageHead title="Thông tin agency" sub="Dùng cho trang bìa proposal và các tin nhắn mẫu gửi khách. Điền một lần cho mọi project." />
      {q.saved && <div className="notice good mb">Đã lưu.</div>}
      {q.err && <div className="notice bad mb">{q.err}</div>}
      <form action={saveAgency} style={{ maxWidth: 760 }}>
        <Card title="In trên proposal" className="mb">
          <div className="grid grid-2">
            <div className="field"><label>Tên gọi ngắn</label><input name="name" defaultValue={a.name} required /><div className="help">Xuất hiện trong tin nhắn: "để Aegis theo dõi..."</div></div>
            <div className="field"><label>Tên pháp lý đầy đủ</label><input name="legal_name" defaultValue={a.legal_name} placeholder="Công ty TNHH ..." /></div>
            <div className="field"><label>Người lập proposal</label><input name="prepared_by" defaultValue={a.prepared_by} placeholder="Họ tên, chức danh" /></div>
            <div className="field"><label>Website</label><input name="website" defaultValue={a.website} placeholder="https://..." /></div>
            <div className="field"><label>Điện thoại</label><input name="phone" defaultValue={a.phone} /></div>
            <div className="field"><label>Email liên hệ</label><input name="email" defaultValue={a.email} /></div>
          </div>
          <div className="field"><label>Địa chỉ</label><input name="address" defaultValue={a.address} /></div>
          <div className="field">
            <label>Logo (PNG hoặc JPG, tối đa 400 KB)</label>
            {logo && <div className="mb"><img src={`/agency/logo?v=${logo.b64.length}`} alt="Logo" style={{ maxHeight: 64, maxWidth: 240 }} /></div>}
            <input type="file" name="logo" accept="image/png,image/jpeg" />
            {logo && <div className="row mt-s"><input type="checkbox" name="remove_logo" id="rl" style={{ width: "auto" }} /><label htmlFor="rl" style={{ margin: 0, fontWeight: 400 }}>Xóa logo hiện tại</label></div>}
          </div>
        </Card>
        <Card title="Tài khoản nhận quyền từ khách" className="mb">
          <div className="field"><label>Email nhận quyền (Google Business Profile...)</label><input name="access_email" defaultValue={a.access_email} placeholder="email chung của team" /></div>
          <div className="field"><label>Tài khoản Facebook / LinkedIn nhận quyền xem số liệu</label><input name="social_account" defaultValue={a.social_account} placeholder="Tên hiển thị hoặc link trang cá nhân" /><div className="help">Khách sẽ tìm tài khoản này để cấp quyền xem số liệu Trang Facebook và trang LinkedIn.</div></div>
        </Card>
        <SubmitButton>Lưu</SubmitButton>
      </form>
    </>
  );
}
