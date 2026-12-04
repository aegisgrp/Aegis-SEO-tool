import Link from "next/link";
import { sql, num } from "@/lib/db";
import { features } from "@/lib/env";
import { claudeEnabled } from "@/lib/connectors/claude";
import { getProject } from "@/lib/projects";
import { PageHead, Card, Stat, Badge, StatusBadge, Empty, fmtNum, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { JobList } from "@/components/JobList";
import { scanNow, trendAction } from "./actions";

const SOURCE: Record<string, string> = { gsc_new: "Search Console", trends: "Google Trends", related_rising: "Liên quan đang tăng" };

export default async function TrendsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string }> }) {
  const { id } = await params;
  const { status = "new" } = await searchParams;
  const p = await getProject(id);
  const counts = Object.fromEntries(
    (await sql`select status, count(*)::int as n from trend_items where project_id = ${p.id} group by status`).map((r) => [r.status, r.n]),
  ) as Record<string, number>;
  const items = await sql`
    select * from trend_items where project_id = ${p.id} ${status === "all" ? sql`` : sql`and status = ${status}`}
    order by hot desc, relevance desc nulls last, impressions desc nulls last, growth desc nulls last limit 300`;
  const week = await sql`
    select * from trend_items where project_id = ${p.id} and detected_at > now() - interval '7 days' and status <> 'dropped'
    order by hot desc, relevance desc nulls last limit 10`;
  const gsc = features.google && Boolean(p.gsc_property);
  const dfs = features.dataforseo;
  const base = `/p/${p.id}/trends`;

  return (
    <>
      <PageHead
        title="Trend Radar"
        sub="Truy vấn đang nổi lên theo chủ đề và thị trường của project. Quét tự động mỗi tuần."
        actions={
          <form action={scanNow} className="inline-form">
            <input type="hidden" name="projectId" value={p.id} />
            <SubmitButton>Quét ngay</SubmitButton>
          </form>
        }
      />
      {!gsc && !dfs && (
        <div className="notice warn mb">
          Chưa có nguồn trend. Cần một trong hai: Search Console của khách (service account và property trong <Link href={`/p/${p.id}/settings`}>Cài đặt</Link>) hoặc DataForSEO cho Google Trends. <Link href="/setup">Kết nối dữ liệu</Link>
        </div>
      )}
      <p className="small muted mb">
        Nguồn: Search Console {gsc ? <Badge tone="good">bật</Badge> : <Badge>tắt</Badge>} · Google Trends qua DataForSEO {dfs ? <Badge tone="good">bật</Badge> : <Badge>tắt</Badge>} · Chấm mức liên quan bằng {claudeEnabled() ? "Claude" : "so khớp từ ngữ (chưa có Claude API)"}
      </p>

      <div className="grid grid-4 mb">
        <Stat label="Mới chờ xử lý" value={fmtNum(counts.new ?? 0)} />
        <Stat label="Đã giữ" value={fmtNum(counts.kept ?? 0)} hint="Đã vào bộ từ khóa" />
        <Stat label="Đã bỏ" value={fmtNum(counts.dropped ?? 0)} />
        <Stat label="Nóng trong 7 ngày" value={fmtNum(week.filter((w) => w.hot).length)} />
      </div>

      <Card title="Bản tin tuần" className="mb">
        {week.length === 0 ? (
          <p className="faint small">Không có truy vấn mới trong 7 ngày qua.</p>
        ) : (
          <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {week.map((w) => (
              <li key={w.id} style={{ marginBottom: 4 }}>
                <strong>{w.query}</strong> {w.hot && <Badge tone="bad">nóng</Badge>}{" "}
                <span className="faint">
                  {SOURCE[w.source] ?? w.source}
                  {w.growth != null && ` · tăng ${fmtNum(w.growth)}%`}
                  {w.impressions != null && ` · ${fmtNum(w.impressions)} lượt hiển thị`}
                  {w.relevance != null && ` · liên quan ${fmtNum(num(w.relevance) * 100)}%`}
                </span>
                {w.reason && <div className="faint">{w.reason}</div>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <div className="tabs">
        {[["new", "Mới"], ["kept", "Đã giữ"], ["dropped", "Đã bỏ"], ["all", "Tất cả"]].map(([k, l]) => (
          <Link key={k} href={`${base}?status=${k}`} className={status === k ? "active" : ""}>{l} {k !== "all" && `(${counts[k] ?? 0})`}</Link>
        ))}
      </div>

      <Card>
        {items.length === 0 ? (
          <Empty>Chưa có truy vấn nào ở mục này.</Empty>
        ) : (
          <form action={trendAction}>
            <input type="hidden" name="projectId" value={p.id} />
            <div className="row mb">
              <span className="small muted">Với các dòng đã chọn:</span>
              <button className="btn sm primary" name="op" value="keep">Giữ vào bộ từ khóa</button>
              <button className="btn sm" name="op" value="brief">Giữ và tạo brief ngay</button>
              <button className="btn sm" name="op" value="drop">Bỏ</button>
              {status !== "new" && <button className="btn sm" name="op" value="reset">Đưa về Mới</button>}
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th></th><th>Truy vấn</th><th>Nguồn</th><th className="num">Tăng</th><th className="num">Hiển thị</th><th className="num">Liên quan</th><th>Lý do</th><th>Trạng thái</th><th>Phát hiện</th></tr>
                </thead>
                <tbody>
                  {items.map((t) => (
                    <tr key={t.id}>
                      <td><input type="checkbox" name="ids" value={t.id} style={{ width: "auto" }} /></td>
                      <td>{t.query} {t.hot && <Badge tone="bad">nóng</Badge>}</td>
                      <td className="small">{SOURCE[t.source] ?? t.source}</td>
                      <td className="num">{t.growth == null ? "mới" : `${fmtNum(t.growth)}%`}</td>
                      <td className="num">{fmtNum(t.impressions)}</td>
                      <td className="num">{t.relevance == null ? "–" : `${fmtNum(num(t.relevance) * 100)}%`}</td>
                      <td className="small faint" style={{ maxWidth: 260 }}>{t.reason}</td>
                      <td><StatusBadge status={t.status} /></td>
                      <td className="small faint nowrap">{fmtDate(t.detected_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </form>
        )}
      </Card>

      <Card title="Job gần đây" className="mt">
        <JobList projectId={p.id} types={["trends.scan", "content.brief"]} />
      </Card>
    </>
  );
}
