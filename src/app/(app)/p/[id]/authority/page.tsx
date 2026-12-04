import { sql, num } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { PageHead, Card, Stat, StatusBadge, Empty, NeedsSetup, fmtDate, fmtNum, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { JobList } from "@/components/JobList";
import { refreshBacklinksAction, addPlacedLinks, verifyOne, verifyAll, deletePlacedLink } from "./actions";

function delta(cur: number, prev: number | null) {
  if (prev === null) return undefined;
  const d = cur - prev;
  return d === 0 ? "không đổi so với lần trước" : `${d > 0 ? "+" : ""}${fmtNum(d)} so với lần trước`;
}

export default async function AuthorityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProject(id);
  const snaps = await sql`select id, fetched_at, summary, new_lost from backlink_snapshots where project_id = ${p.id} order by fetched_at desc limit 12`;
  const cur = snaps[0]?.summary;
  const prev = snaps[1]?.summary ?? null;
  const newLost = (snaps[0]?.new_lost ?? []) as { date: string; new_backlinks: number; lost_backlinks: number; new_referring_domains: number; lost_referring_domains: number }[];
  const topDomains = (cur?.top_domains ?? []) as { domain: string; rank: number; backlinks: number; first_seen: string; lost_date: string | null }[];
  const links = await sql`select * from placed_links where project_id = ${p.id} order by created_at desc`;
  const lc = (s: string) => links.filter((l) => l.status === s).length;
  const hid = <input type="hidden" name="projectId" value={p.id} />;

  return (
    <>
      <PageHead title="Authority Monitor" sub="Backlink, tên miền trỏ về và kiểm tra link đã đặt sau khi đăng" />

      <Card
        title="Backlink"
        className="mb"
        actions={
          <form action={refreshBacklinksAction}>
            {hid}
            <SubmitButton className="btn sm" pendingText="Đang xếp hàng...">Cập nhật backlink</SubmitButton>
          </form>
        }
      >
        {!features.dataforseo && <div className="mb"><NeedsSetup what="DataForSEO">Số liệu backlink lấy từ DataForSEO Backlinks API (trả theo lượt).</NeedsSetup></div>}
        {cur ? (
          <>
            <div className="grid grid-4">
              <Stat label="Tên miền trỏ về" value={fmtNum(cur.referring_domains)} hint={delta(num(cur.referring_domains), prev ? num(prev.referring_domains) : null)} />
              <Stat label="Tổng backlink" value={fmtNum(cur.backlinks)} hint={delta(num(cur.backlinks), prev ? num(prev.backlinks) : null)} />
              <Stat label="Domain rank (DataForSEO)" value={fmtNum(cur.rank)} />
              <Stat label="Backlink hỏng" value={fmtNum(cur.broken_backlinks)} tone={num(cur.broken_backlinks) > 0 ? "warn" : undefined} />
            </div>
            <p className="faint small mt">Cập nhật lúc {fmtDate(snaps[0].fetched_at, true)}</p>
          </>
        ) : (
          <Empty>Chưa có dữ liệu backlink.</Empty>
        )}
      </Card>

      {cur && (
        <div className="grid grid-2 mb">
          <Card title="Backlink mới và mất theo tuần (90 ngày)">
            {newLost.length === 0 ? <p className="faint small">Không có dữ liệu.</p> : (
              <table>
                <thead><tr><th>Tuần</th><th className="num">Link mới</th><th className="num">Link mất</th><th className="num">Tên miền mới</th><th className="num">Tên miền mất</th></tr></thead>
                <tbody>
                  {[...newLost].reverse().map((r) => (
                    <tr key={r.date}>
                      <td className="small">{fmtDate(r.date)}</td>
                      <td className="num" style={{ color: "var(--good)" }}>{fmtNum(r.new_backlinks)}</td>
                      <td className="num" style={{ color: r.lost_backlinks ? "var(--bad)" : undefined }}>{fmtNum(r.lost_backlinks)}</td>
                      <td className="num">{fmtNum(r.new_referring_domains)}</td>
                      <td className="num">{fmtNum(r.lost_referring_domains)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card title="Tên miền trỏ về mạnh nhất">
            {topDomains.length === 0 ? <p className="faint small">Không có dữ liệu.</p> : (
              <table>
                <thead><tr><th>Tên miền</th><th className="num">Rank</th><th className="num">Link</th><th>Thấy lần đầu</th></tr></thead>
                <tbody>
                  {topDomains.slice(0, 25).map((d) => (
                    <tr key={d.domain}>
                      <td>{d.domain}{d.lost_date && <span className="badge bad" style={{ marginLeft: 6 }}>đã mất</span>}</td>
                      <td className="num">{fmtNum(d.rank)}</td>
                      <td className="num">{fmtNum(d.backlinks)}</td>
                      <td className="small faint">{fmtDate(d.first_seen)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}

      {snaps.length > 1 && (
        <Card title="Lịch sử" className="mb">
          <table>
            <thead><tr><th>Ngày</th><th className="num">Tên miền trỏ về</th><th className="num">Backlink</th><th className="num">Rank</th></tr></thead>
            <tbody>
              {snaps.map((s) => (
                <tr key={s.id}><td className="small">{fmtDate(s.fetched_at, true)}</td><td className="num">{fmtNum(s.summary.referring_domains)}</td><td className="num">{fmtNum(s.summary.backlinks)}</td><td className="num">{fmtNum(s.summary.rank)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card
        title="Link đã đặt (offpage)"
        className="mb"
        actions={
          links.length > 0 && (
            <form action={verifyAll}>{hid}<SubmitButton className="btn sm" pendingText="Đang xếp hàng...">Kiểm tra tất cả</SubmitButton></form>
          )
        }
      >
        <p className="small muted">Ghi lại các bài đăng ngoài có link về site khách. Tool tải trang nguồn mỗi tuần để kiểm tra link còn, bị gỡ, hay bị đổi sang nofollow. Không cần DataForSEO.</p>
        <div className="grid grid-4 mb">
          <Stat label="Tổng link" value={links.length} />
          <Stat label="Còn link" value={lc("live")} tone="good" />
          <Stat label="Mất link" value={lc("missing")} tone={lc("missing") ? "bad" : undefined} />
          <Stat label="Nofollow hoặc lỗi" value={lc("nofollow") + lc("error")} tone={lc("nofollow") + lc("error") ? "warn" : undefined} />
        </div>
        {links.length > 0 && (
          <div className="table-wrap mb">
            <table>
              <thead><tr><th>Trang nguồn</th><th>Trỏ tới</th><th>Anchor</th><th>Trạng thái</th><th>Kiểm lần cuối</th><th></th></tr></thead>
              <tbody>
                {links.map((l) => (
                  <tr key={l.id}>
                    <td><a href={l.source_url} target="_blank" rel="noreferrer" className="truncate" style={{ maxWidth: 300 }}>{l.source_url}</a>
                      {l.details?.error && <div className="small" style={{ color: "var(--bad)" }}>{String(l.details.error)}</div>}
                      {l.details?.source_noindex && <div className="small" style={{ color: "var(--warn)" }}>Trang nguồn có noindex</div>}
                    </td>
                    <td className="small">{shortUrl(l.target_url)}</td>
                    <td className="small">{l.anchor ?? (l.details?.matches?.[0]?.anchor ? <span className="faint">{l.details.matches[0].anchor}</span> : "–")}</td>
                    <td><StatusBadge status={l.status} /></td>
                    <td className="small faint">{fmtDate(l.last_checked, true)}</td>
                    <td className="right nowrap">
                      <form action={verifyOne} className="inline-form">{hid}<input type="hidden" name="linkId" value={l.id} /><SubmitButton className="btn sm" pendingText="...">Kiểm</SubmitButton></form>{" "}
                      <form action={deletePlacedLink} className="inline-form">{hid}<input type="hidden" name="linkId" value={l.id} /><SubmitButton className="btn sm danger" confirm="Xóa link này?">Xóa</SubmitButton></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <form action={addPlacedLinks}>
          {hid}
          <div className="grid grid-3">
            <div className="field"><label>URL trang nguồn</label><input name="source_url" placeholder="https://baochi.vn/bai-viet" /></div>
            <div className="field"><label>URL đích</label><input name="target_url" placeholder={p.domain} /></div>
            <div className="field"><label>Anchor dự kiến</label><input name="anchor" /></div>
          </div>
          <details className="mb">
            <summary className="small">Thêm nhiều link một lúc</summary>
            <div className="field mt"><label>Mỗi dòng: URL nguồn, URL đích, anchor</label><textarea name="bulk" placeholder="https://nguon.com/bai, https://khach.com/dich-vu, anchor text" /></div>
          </details>
          <SubmitButton>Thêm và kiểm tra</SubmitButton>
        </form>
      </Card>

      <div className="grid grid-2">
        <Card title="Nhắc tên thương hiệu">
          <p className="small muted">Theo dõi lượt nhắc thương hiệu (không kèm link) chưa nằm trong phạm vi bản này. Tạm thời dùng Google Alerts cho tên thương hiệu và ghi các bài có nhắc vào bảng link đã đặt.</p>
        </Card>
        <Card title="Job">
          <JobList projectId={p.id} types={["authority.backlinks", "authority.verify_links"]} />
        </Card>
      </div>
    </>
  );
}
