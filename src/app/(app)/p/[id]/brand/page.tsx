import Link from "next/link";
import { sql, num } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { CREDIT_USD } from "@/lib/connectors/scrapecreators";
import { PLATFORMS, PLATFORM_ORDER, type Manual, type Platform } from "@/lib/social/types";
import type { BrandLite } from "@/lib/proposal/types";
import { PageHead, Card, Badge, Bar, Empty, fmtDate, fmtNum, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { setProfileStatus, removeProfile, addProfile, saveManual, startDiscover, startScan } from "./actions";

const tone = (s: number | null) => (s == null ? undefined : s >= 80 ? "good" : s >= 60 ? "warn" : "bad");
const vn = (n: number | null, d = 2, suffix = "") => (n == null ? "–" : `${n.toLocaleString("vi-VN", { maximumFractionDigits: d })}${suffix}`);

function Hidden({ pid, id }: { pid: number; id: number }) {
  return (<><input type="hidden" name="pid" value={pid} /><input type="hidden" name="profileId" value={id} /></>);
}

export default async function BrandPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProject(id);
  const profiles = await sql`select * from social_profiles where project_id = ${p.id} and not is_competitor and status <> 'rejected' order by platform, seen_pages desc, id`;
  const suggested = profiles.filter((x) => x.status === "suggested");
  const confirmed = profiles.filter((x) => x.status === "confirmed");
  const [scan] = await sql`select * from brand_scans where project_id = ${p.id} and status = 'done' order by id desc limit 1`;
  const [last] = await sql`select id, status, error, created_at from brand_scans where project_id = ${p.id} order by id desc limit 1`;
  const jobs = await sql`select type, progress from jobs where project_id = ${p.id} and type in ('brand.scan','brand.discover') and status in ('queued','running')`;
  const scanning = jobs.find((j) => j.type === "brand.scan");
  const discovering = jobs.some((j) => j.type === "brand.discover");
  const [run] = await sql`select id from crawl_runs where project_id = ${p.id} and status = 'done' limit 1`;
  const present = new Set(confirmed.map((x) => x.platform as Platform));
  const missing = PLATFORM_ORDER.filter((x) => !present.has(x) && !suggested.some((s) => s.platform === x));
  const credits = confirmed.reduce((a, x) => a + (PLATFORMS[x.platform as Platform]?.credits ?? 0), 0);
  const data = scan?.data?.proposal as BrandLite | undefined;
  const failed = (scan?.data?.failed ?? []) as { platform: Platform; error: string }[];
  const [recs] = await sql`select count(*)::int as n from tasks where project_id = ${p.id} and pillar in ('social','brand') and status in ('proposed','approved','in_progress')`;

  return (
    <>
      <PageHead title="Thương hiệu và mạng xã hội" sub="Tool tìm các kênh của thương hiệu, bạn xác nhận kênh nào là chính thức, rồi tool lấy số liệu công khai và chấm điểm sức mạnh thương hiệu." />
      <AutoRefresh active={Boolean(scanning) || discovering} />

      <Card title="Bước 1: Xác nhận kênh chính thức" className="mb" actions={
        <form action={startDiscover} className="inline-form"><input type="hidden" name="pid" value={p.id} /><SubmitButton className="btn sm" pendingText="Đang tìm...">Tìm kênh từ website</SubmitButton></form>
      }>
        {discovering && <div className="notice mb">Đang tìm link mạng xã hội trên website. Trang tự cập nhật.</div>}
        {!run && !profiles.length && <p className="small muted">Chưa quét website nên chưa tìm được kênh tự động. Bạn có thể <Link href={`/p/${p.id}/audit`}>quét website</Link> trước, hoặc dán đường dẫn kênh vào ô bên dưới.</p>}

        {suggested.length > 0 && (
          <div className="mb">
            <p className="small"><strong>Tool tìm thấy {suggested.length} kênh, cần bạn xác nhận:</strong></p>
            <table className="compact">
              <tbody>
                {suggested.map((x) => (
                  <tr key={x.id}>
                    <td style={{ width: 110 }}><Badge tone="info">{PLATFORMS[x.platform as Platform]?.label ?? x.platform}</Badge></td>
                    <td><a href={x.url} target="_blank" rel="noreferrer">{shortUrl(x.url)}</a><div className="small faint">Có link trên {x.seen_pages} trang của website</div></td>
                    <td className="nowrap" style={{ textAlign: "right" }}>
                      <form action={setProfileStatus} className="inline-form"><Hidden pid={p.id} id={x.id} /><input type="hidden" name="status" value="confirmed" /><SubmitButton className="btn sm primary">Đúng kênh</SubmitButton></form>
                      <form action={setProfileStatus} className="inline-form"><Hidden pid={p.id} id={x.id} /><input type="hidden" name="status" value="rejected" /><SubmitButton className="btn sm">Không phải</SubmitButton></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {confirmed.length > 0 ? (
          <div className="req-list mb">
            {confirmed.map((x) => {
              const pf = PLATFORMS[x.platform as Platform];
              const m = (x.manual ?? {}) as Manual;
              const has = Object.keys(m).length > 0;
              const isMaps = x.platform === "gmaps";
              return (
                <div key={x.id} className="req">
                  <div className="row between">
                    <span><Badge tone="good">{pf?.label ?? x.platform}</Badge> <a href={x.url} target="_blank" rel="noreferrer">{shortUrl(x.url)}</a> <span className="small faint">{pf?.auto ? "lấy số tự động" : "nhập số tay"}{has ? " · có số nhập tay" : ""}</span></span>
                    <form action={removeProfile} className="inline-form"><Hidden pid={p.id} id={x.id} /><SubmitButton className="btn sm" confirm="Gỡ kênh này khỏi danh sách?">Gỡ</SubmitButton></form>
                  </div>
                  <details open={!pf?.auto && !has}>
                    <summary className="small">{pf?.auto ? "Nhập số tay (khi muốn sửa số tự động)" : "Nhập số liệu (nền tảng này không lấy tự động được)"}</summary>
                    <form action={saveManual} className="mt-s">
                      <Hidden pid={p.id} id={x.id} />
                      <div className="grid grid-4">
                        {isMaps ? (
                          <>
                            <div className="field"><label>Số sao (ví dụ 4,6)</label><input name="rating" defaultValue={m.rating ?? ""} inputMode="decimal" /></div>
                            <div className="field"><label>Số đánh giá</label><input name="reviews" defaultValue={m.reviews ?? ""} inputMode="numeric" /></div>
                          </>
                        ) : (
                          <>
                            <div className="field"><label>Người theo dõi</label><input name="followers" defaultValue={m.followers ?? ""} inputMode="numeric" /></div>
                            <div className="field"><label>Số bài mỗi tháng</label><input name="posts_per_month" defaultValue={m.posts_per_month ?? ""} inputMode="decimal" /></div>
                            <div className="field"><label>Tỷ lệ tương tác (%)</label><input name="engagement_rate" defaultValue={m.engagement_rate ?? ""} inputMode="decimal" placeholder="0,15" /></div>
                          </>
                        )}
                        <div className="field" style={{ alignSelf: "end" }}><SubmitButton className="btn sm">Lưu số liệu</SubmitButton></div>
                      </div>
                      <p className="small faint">Ô để trống thì dùng số tự động. Số nhập tay luôn được ưu tiên và được ghi rõ nguồn trong proposal. {x.platform === "zalo" || x.platform === "linkedin" ? <>Số của khách xem ở trang <Link href={`/p/${p.id}/requests`}>Cần từ khách hàng</Link>.</> : null}</p>
                    </form>
                  </details>
                </div>
              );
            })}
          </div>
        ) : suggested.length === 0 ? <Empty>Chưa có kênh nào. Bấm "Tìm kênh từ website" hoặc dán đường dẫn kênh vào ô bên dưới.</Empty> : null}

        <form action={addProfile} className="row">
          <input type="hidden" name="pid" value={p.id} />
          <input name="url" placeholder="Dán đường dẫn kênh, ví dụ https://www.facebook.com/tenthuonghieu" style={{ flex: 1, minWidth: 260 }} required />
          <select name="platform" defaultValue="" style={{ maxWidth: 190 }}>
            <option value="">Tự nhận diện nền tảng</option>
            {PLATFORM_ORDER.map((k) => <option key={k} value={k}>{PLATFORMS[k].label}</option>)}
          </select>
          <SubmitButton className="btn">Thêm kênh</SubmitButton>
        </form>
        {missing.length > 0 && <p className="small faint mt-s">Chưa có kênh trên: {missing.map((m) => PLATFORMS[m].label).join(", ")}. Nếu thương hiệu có kênh ở đó, dán đường dẫn vào ô trên.</p>}
      </Card>

      <Card title="Bước 2: Quét và chấm điểm" className="mb">
        {scanning ? (
          <div className="notice">Đang quét: {scanning.progress ?? "đang chờ tới lượt"}. Trang tự cập nhật, thường mất 1 đến 2 phút.</div>
        ) : (
          <>
            {!features.scrapecreators && <div className="notice warn mb">Chưa kết nối ScrapeCreators nên tool chưa lấy được số tự động. Vẫn chấm được từ số bạn nhập tay ở Bước 1. Cách kết nối xem ở <Link href="/setup">Kết nối dữ liệu</Link>.</div>}
            {last?.status === "failed" && <div className="notice bad mb">Lần quét gần nhất lỗi: {last.error}</div>}
            <form action={startScan} className="row">
              <input type="hidden" name="pid" value={p.id} />
              <SubmitButton pendingText="Đang xếp hàng...">{scan ? "Quét lại" : "Quét thương hiệu"}</SubmitButton>
              <span className="small muted">
                {confirmed.length === 0 ? "Cần xác nhận ít nhất một kênh ở Bước 1." : `${confirmed.length} kênh đã xác nhận.${features.scrapecreators && credits ? ` Chi phí ước tính: ${credits} credit ScrapeCreators (khoảng ${vn(credits * CREDIT_USD, 3)} USD)${features.claude ? ", cộng phần AI nhận xét dưới 0,2 USD" : ""}.` : ""}`}
              </span>
            </form>
          </>
        )}
      </Card>

      {scan && data && (
        <>
          <div className="grid grid-2 mb">
            <Card title="Điểm sức mạnh thương hiệu">
              <div className="row" style={{ alignItems: "baseline" }}>
                <span style={{ fontSize: 44, fontWeight: 700, lineHeight: 1 }}>{scan.score == null ? "–" : vn(num(scan.score), 1)}</span>
                <span className="muted">trên 100</span>
                {scan.score != null && <Badge tone={tone(num(scan.score))}>{num(scan.score) >= 80 ? "Tốt" : num(scan.score) >= 60 ? "Cần cải thiện" : "Yếu"}</Badge>}
              </div>
              <p className="small muted mt-s">Quét ngày {fmtDate(scan.finished_at, true)}. Độ phủ dữ liệu {Math.round(num(scan.coverage))}%: mục chưa có dữ liệu ghi "chưa chấm" và không tính vào điểm.{num(scan.cost_usd) > 0 ? ` Chi phí lần quét: ${vn(num(scan.cost_usd), 3)} USD.` : ""}</p>
              <div className="row mt">
                <Link className="btn primary" href={`/p/${p.id}/proposal`}>Tạo proposal</Link>
                <Link className="btn" href={`/p/${p.id}/roadmap?pillar=social`}>Xem {recs.n} đề xuất</Link>
              </div>
            </Card>
            <Card title="Điểm từng phần">
              <table className="compact">
                <tbody>
                  {data.subs.map((s) => (
                    <tr key={s.id}>
                      <td style={{ width: "38%" }}>{s.label}</td>
                      <td style={{ width: 54, textAlign: "right" }}><strong>{s.score == null ? "" : vn(s.score, 0)}</strong></td>
                      <td style={{ width: "22%" }}>{s.score == null ? <span className="small faint">chưa chấm</span> : <Bar value={s.score} tone={tone(s.score)} />}</td>
                      <td className="small faint">{s.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          <Card title="Từng kênh" className="mb">
            <div className="table-wrap">
              <table>
                <thead><tr><th>Kênh</th><th className="num">Người theo dõi</th><th className="num">Bài mỗi tháng</th><th className="num">Tương tác</th><th className="num">Mốc tham chiếu</th><th>Bài gần nhất</th><th className="num">Điểm</th><th>Nguồn số liệu</th></tr></thead>
                <tbody>
                  {data.platforms.map((c) => (
                    <tr key={c.url}>
                      <td><a href={c.url} target="_blank" rel="noreferrer">{c.label}</a>{c.platform === "gmaps" && c.notes.length > 0 && <div className="small faint">{c.notes.join(" ")}</div>}</td>
                      <td className="num">{c.followers == null ? "–" : fmtNum(c.followers)}</td>
                      <td className="num">{vn(c.postsPerMonth, 1)}</td>
                      <td className="num">{vn(c.engagementRate, 2, "%")}</td>
                      <td className="num">{vn(c.benchmark, 2, "%")}</td>
                      <td>{c.lastPost ?? "–"}</td>
                      <td className="num">{c.score == null ? <span className="small faint">chưa chấm</span> : <Badge tone={tone(c.score)}>{c.score}</Badge>}</td>
                      <td className="small">{c.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {failed.map((f) => <div key={f.platform} className="notice warn mt-s">{PLATFORMS[f.platform]?.label}: không lấy được số tự động ({f.error}). Bạn có thể nhập số tay ở Bước 1 rồi quét lại.</div>)}
            <p className="small faint mt-s">Tỷ lệ tương tác = tương tác trung bình mỗi bài chia cho số người theo dõi. Mốc tham chiếu là số trung bình toàn cầu năm 2026, dùng để định hướng.</p>
          </Card>

          {data.review && (
            <Card title="Nhận xét nội dung đăng tải" actions={<Badge tone="info">AI viết</Badge>} className="mb">
              <p><strong>Giọng văn:</strong> {data.review.tone}</p>
              <p><strong>Chủ đề chính:</strong> {data.review.themes.join("; ")}</p>
              <div className="grid grid-2">
                <div><strong>Làm tốt</strong><ul>{data.review.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
                <div><strong>Nên cải thiện</strong><ul>{data.review.weaknesses.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
              </div>
            </Card>
          )}
        </>
      )}
    </>
  );
}
