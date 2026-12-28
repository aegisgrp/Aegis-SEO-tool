// Khung "Dịch vụ của khách" và tab "Kế hoạch" của trang Từ khóa.
import { sql, num } from "@/lib/db";
import { Card, Stat, Badge, Empty, fmtNum, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { STAGE_LABEL, type Stage } from "@/lib/keywords/classify";
import { BUYER_LABEL, negativeTerms, type Buyer, type Services } from "@/lib/keywords/qualify";
import { saveServices } from "./actions";

export function ServicesCard({ pid, services, ai }: { pid: number; services: Services | null; ai: boolean }) {
  const text = (services?.items ?? []).map((s) => (s.url ? `${s.name} | ${s.url}` : s.name)).join("\n");
  if (services)
    return (
      <Card className="mb">
        <details>
          <summary className="row between" style={{ cursor: "pointer" }}>
            <span><strong>Dịch vụ của khách ({services.items.length})</strong> <span className="small muted">· tool chấm từ khóa theo danh sách này. Bấm để xem hoặc sửa.</span></span>
          </summary>
          <div className="mt-s">
            <ServicesBody pid={pid} services={services} text={text} ai={ai} />
          </div>
        </details>
      </Card>
    );
  return (
    <Card title="Dịch vụ của khách" className="mb">
      <ServicesBody pid={pid} services={services} text={text} ai={ai} />
    </Card>
  );
}

function ServicesBody({ pid, services, text, ai }: { pid: number; services: Services | null; text: string; ai: boolean }) {
  return (
    <>
      {services ? (
        <>
          <p className="small mb">{services.business}</p>
          <div className="row mb" style={{ gap: 6 }}>
            {services.items.map((s) => <Badge key={s.name} tone="info">{s.name}</Badge>)}
          </div>
          <p className="small faint">
            {services.source === "ai" ? "Tool tự lập từ nội dung website." : "Nhập tay."} Từ khóa được chấm theo danh sách này: đúng dịch vụ, người tìm muốn thuê hay chỉ tìm hiểu, nên dùng cho Google Ads, trang dịch vụ hay bài blog.
          </p>
        </>
      ) : (
        <p className="small muted mb">
          Chưa có danh sách dịch vụ. Bấm <strong>Lọc theo dịch vụ</strong> ở đầu trang: tool đọc website để lập danh sách, rồi tự bỏ từ khóa không liên quan và duyệt từ khóa của người muốn thuê dịch vụ.
          {!ai && " Cần kết nối AI ở trang Mô hình AI."}
        </p>
      )}
      <details className="mt-s">
        <summary className="small">Sửa danh sách dịch vụ</summary>
        <form action={saveServices} className="mt-s">
          <input type="hidden" name="projectId" value={pid} />
          <div className="field">
            <label>Mỗi dòng một dịch vụ, có thể thêm URL trang dịch vụ sau dấu |</label>
            <textarea name="services" rows={6} defaultValue={text} placeholder={"Thành lập công ty | https://example.com/thanh-lap-cong-ty\nLuật sư ly hôn"} />
          </div>
          <label className="check small"><input type="checkbox" name="requalify" defaultChecked /> Chấm lại toàn bộ từ khóa theo danh sách mới</label>
          <div className="mt-s"><SubmitButton className="btn sm">Lưu</SubmitButton></div>
        </form>
      </details>
    </>
  );
}

type Row = { keyword: string; volume: number | null; cpc: number | null; difficulty: number | null; service: string | null; buyer: Buyer | null; usage: string; stage: string | null; status: string; cluster_name: string | null };

function byService<T extends { service: string | null }>(rows: T[], order: string[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = r.service ?? "Khác";
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  const rank = (k: string) => (order.indexOf(k) === -1 ? 999 : order.indexOf(k));
  return [...m.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
}

const vol = (rows: Row[]) => rows.reduce((s, r) => s + (r.volume ?? 0), 0);

export async function PlanView({ pid, services }: { pid: number; services: Services | null }) {
  const rows = (await sql`
    select k.keyword, k.volume, k.cpc, k.difficulty, k.service, k.buyer, k.usage, k.stage, k.status, c.name as cluster_name
    from keywords k left join clusters c on c.id = k.cluster_id
    where k.project_id = ${pid} and k.usage is not null
    order by k.volume desc nulls last, k.keyword`).map((r) => ({
    ...r, volume: r.volume == null ? null : num(r.volume), cpc: r.cpc == null ? null : num(r.cpc), difficulty: r.difficulty == null ? null : num(r.difficulty),
  })) as Row[];
  const [left] = await sql`select count(*)::int as n from keywords where project_id = ${pid} and status <> 'rejected' and qualified_at is null`;
  if (!rows.length) {
    return <Card><Empty>Chưa có từ khóa nào được chấm. Bấm "Lọc theo dịch vụ" ở đầu trang.</Empty></Card>;
  }
  const order = (services?.items ?? []).map((s) => s.name);
  const urlOf = new Map((services?.items ?? []).map((s) => [s.name, s.url]));
  const live = rows.filter((r) => r.status !== "rejected");
  const ads = live.filter((r) => r.usage === "ads");
  const page = live.filter((r) => r.usage === "page" || r.usage === "ads");
  const blog = live.filter((r) => r.usage === "blog");
  const negatives = negativeTerms(
    rows.filter((r) => r.usage === "skip" || r.buyer === "info").map((r) => r.keyword),
    ads.map((r) => r.keyword),
  );

  return (
    <>
      <div className="grid grid-4 mb">
        <Stat label="Từ khóa cho Google Ads" value={fmtNum(ads.length)} hint={`${fmtNum(vol(ads))} lượt tìm mỗi tháng`} />
        <Stat label="Từ khóa cho trang dịch vụ" value={fmtNum(page.length)} hint={`${byService(page, order).length} nhóm dịch vụ`} />
        <Stat label="Chủ đề blog" value={fmtNum(blog.length)} hint={`${fmtNum(vol(blog))} lượt tìm mỗi tháng`} />
        <Stat label="Chưa chấm" value={fmtNum(left.n)} hint={left.n ? "Bấm Lọc theo dịch vụ để chấm" : "Đã chấm hết"} tone={left.n ? "warn" : undefined} />
      </div>

      <Card
        title="1. Google Ads: từ khóa của người muốn thuê dịch vụ"
        className="mb"
        actions={ads.length ? <a className="btn sm" href={`/p/${pid}/keywords/ads-csv`}>Tải CSV cho Google Ads Editor</a> : null}
      >
        <p className="small faint mb">
          Mỗi dịch vụ là một nhóm quảng cáo. Đề xuất kiểu khớp cụm từ; từ có lượt tìm cao có thể thêm kiểu khớp chính xác. CPC là giá mỗi lượt nhấp tham khảo từ Google Ads (USD), chưa phải giá thật khi đấu thầu.
        </p>
        {ads.length === 0 ? <Empty>Chưa có từ khóa nào phù hợp chạy quảng cáo.</Empty> : byService(ads, order).map(([svc, list]) => (
          <div key={svc} className="mb">
            <strong>{svc}</strong> <span className="small faint">· {list.length} từ · {fmtNum(vol(list))} lượt tìm/tháng</span>
            <div className="table-wrap mt-s">
              <table>
                <thead><tr><th>Từ khóa</th><th className="num">Lượt tìm/tháng</th><th className="num">CPC (USD)</th><th>Nhu cầu</th><th>Kiểu khớp</th></tr></thead>
                <tbody>
                  {list.slice(0, 40).map((r) => (
                    <tr key={r.keyword}>
                      <td>{r.keyword}</td>
                      <td className="num">{fmtNum(r.volume)}</td>
                      <td className="num">{r.cpc == null ? "–" : r.cpc.toFixed(2)}</td>
                      <td className="small">{r.buyer ? BUYER_LABEL[r.buyer] : "–"}</td>
                      <td className="small">{(r.volume ?? 0) >= 1000 ? "Cụm từ + chính xác" : "Cụm từ"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
        {negatives.length > 0 && (
          <div className="mt">
            <strong>Từ khóa phủ định gợi ý</strong>{" "}
            <span className="small faint">(chặn quảng cáo hiện cho người chỉ tìm mẫu, tài liệu miễn phí, tự làm…)</span>
            <div className="row mt-s" style={{ gap: 6 }}>
              {negatives.map((n) => <Badge key={n.term}>{n.term} ({n.count})</Badge>)}
            </div>
          </div>
        )}
      </Card>

      <Card title="2. Trang dịch vụ: từ khóa mỗi trang cần nhắm" className="mb">
        <p className="small faint mb">Đưa từ khóa chính vào title, H1, đoạn mở đầu và tiêu đề các mục của trang. Dịch vụ chưa có trang thì cần tạo trang mới.</p>
        {page.length === 0 ? <Empty>Chưa có từ khóa nào cho trang dịch vụ.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Dịch vụ</th><th>Trang hiện có</th><th>Từ khóa chính</th><th className="num">Lượt tìm/tháng</th></tr></thead>
              <tbody>
                {byService(page, order).map(([svc, list]) => (
                  <tr key={svc}>
                    <td><strong>{svc}</strong></td>
                    <td className="small">{urlOf.get(svc) ? <a href={urlOf.get(svc)!} target="_blank" rel="noreferrer">{shortUrl(urlOf.get(svc)!)}</a> : <Badge tone="warn">Cần tạo trang</Badge>}</td>
                    <td className="small">{list.slice(0, 8).map((r) => r.keyword).join(" · ")}</td>
                    <td className="num">{fmtNum(vol(list))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="3. Blog: chủ đề bài viết theo từng dịch vụ">
        <p className="small faint mb">Người đang tìm hiểu thủ tục, điều kiện, chi phí. Mỗi bài nên dẫn về trang dịch vụ tương ứng. Viết brief ở trang Nội dung.</p>
        {blog.length === 0 ? <Empty>Chưa có chủ đề blog.</Empty> : byService(blog, order).map(([svc, list]) => (
          <div key={svc} className="mb">
            <strong>{svc}</strong> <span className="small faint">· {list.length} chủ đề</span>
            <div className="table-wrap mt-s">
              <table>
                <thead><tr><th>Từ khóa / chủ đề</th><th className="num">Lượt tìm/tháng</th><th className="num">Độ khó</th><th>Nhu cầu</th><th>Giai đoạn</th></tr></thead>
                <tbody>
                  {list.slice(0, 25).map((r) => (
                    <tr key={r.keyword}>
                      <td>{r.keyword}</td>
                      <td className="num">{fmtNum(r.volume)}</td>
                      <td className="num">{r.difficulty == null ? "–" : fmtNum(r.difficulty)}</td>
                      <td className="small">{r.buyer ? BUYER_LABEL[r.buyer] : "–"}</td>
                      <td className="small">{STAGE_LABEL[r.stage as Stage] ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </Card>
    </>
  );
}
