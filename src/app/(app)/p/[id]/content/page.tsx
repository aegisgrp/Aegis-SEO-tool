import Link from "next/link";
import { sql, num } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { PageHead, Card, Stat, StatusBadge, Empty, fmtDate, fmtNum, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { JobList } from "@/components/JobList";
import { createBrief, markNeedsOptimization } from "./actions";

const COLUMNS: { status: string; label: string; hint: string }[] = [
  { status: "draft", label: "Nháp", hint: "Người viết đang soạn" },
  { status: "review", label: "Chờ lead duyệt", hint: "Lead kiểm tra theo brief" },
  { status: "expert_review", label: "Chờ chuyên gia", hint: "Bắt buộc với pháp lý, thuế, tài chính" },
  { status: "approved", label: "Đã duyệt", hint: "Sẵn sàng đăng" },
  { status: "published", label: "Đã đăng", hint: "Đang đo thứ hạng" },
  { status: "needs_optimization", label: "Cần tối ưu", hint: "Sau 4 tuần chưa vào Top 20" },
];

function scoreTone(s: unknown): "good" | "warn" | "bad" | undefined {
  if (s === null || s === undefined) return undefined;
  const n = Number(s);
  return n >= 80 ? "good" : n >= 60 ? "warn" : "bad";
}

export default async function ContentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  const { id } = await params;
  const { err } = await searchParams;
  const p = await getProject(id);
  const briefs = await sql`select id, keyword, status, approved_by, created_at, content->>'generated_by' as by, error,
      (select count(*)::int from articles a where a.brief_id = b.id) as articles
    from briefs b where project_id = ${p.id} order by id desc limit 50`;
  const articles = await sql`select id, keyword, title, status, score, writer, expert_name, published_at, published_url, updated_at from articles where project_id = ${p.id} order by updated_at desc`;
  const clusters = await sql`
    select c.id, c.name, c.page_type, c.landing_exists,
      (select k.keyword from keywords k where k.cluster_id = c.id and k.status = 'approved' order by k.priority_score desc nulls last, k.volume desc nulls last limit 1) as top_kw
    from clusters c where c.project_id = ${p.id}
      and not exists (select 1 from briefs b where b.cluster_id = c.id)
    order by c.landing_exists, c.id`;
  const keywords = await sql`select keyword from keywords where project_id = ${p.id} and status = 'approved' order by priority_score desc nulls last, volume desc nulls last limit 200`;
  // Bài đăng ít nhất 4 tuần mà chưa vào Top 20
  const optimize = await sql`
    select a.id, a.keyword, a.title, a.published_at, a.published_url, rc.position, rc.checked_at
    from articles a
    left join keywords k on k.project_id = a.project_id and lower(k.keyword) = lower(a.keyword)
    left join lateral (select position, checked_at from rank_checks where keyword_id = k.id order by checked_at desc limit 1) rc on true
    where a.project_id = ${p.id} and a.status = 'published' and a.published_at <= now() - interval '28 days'
      and (rc.position is null or rc.position > 20)
    order by a.published_at`;

  const counts = Object.fromEntries(COLUMNS.map((c) => [c.status, articles.filter((a) => a.status === c.status).length]));
  const avg = articles.filter((a) => a.score != null);

  return (
    <>
      <PageHead title="Content Studio" sub="Brief từ SERP, chấm bài theo checklist, duyệt lead và chuyên gia, theo dõi sau khi đăng" />
      {err === "keyword" && <div className="notice bad mb">Chọn hoặc nhập một từ khóa để tạo brief.</div>}
      {!features.dataforseo && (
        <div className="notice warn mb">
          Chưa có DataForSEO nên brief không tự lấy top 10 SERP. Có thể dán URL đối thủ khi tạo brief để tool đọc dàn ý của họ.{" "}
          <Link href="/setup">Kết nối dữ liệu</Link>
        </div>
      )}
      {!features.claude && <div className="notice mb">Chưa có Claude API: brief được soạn theo tần suất heading của đối thủ và mẫu có sẵn.</div>}

      <div className="grid grid-4 mb">
        <Stat label="Brief" value={briefs.length} hint={`${briefs.filter((b) => b.status === "approved").length} đã duyệt`} />
        <Stat label="Bài đang làm" value={counts.draft + counts.review + counts.expert_review} hint={`${counts.expert_review} chờ chuyên gia`} />
        <Stat label="Đã đăng" value={counts.published + counts.needs_optimization} hint={`${optimize.length} cần tối ưu`} tone={optimize.length ? "warn" : undefined} />
        <Stat label="Điểm bài trung bình" value={avg.length ? fmtNum(avg.reduce((s, a) => s + num(a.score), 0) / avg.length) : "–"} hint="Theo checklist Content SEO" />
      </div>

      <Card title="Quy trình bài viết" className="mb">
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${COLUMNS.length}, minmax(170px, 1fr))`, gap: 10, overflowX: "auto" }}>
          {COLUMNS.map((c) => (
            <div key={c.status} style={{ background: "#faf9f7", border: "1px solid var(--line-2)", borderRadius: 8, padding: 10, minHeight: 120 }}>
              <div className="row between"><strong className="small">{c.label}</strong><span className="badge">{counts[c.status]}</span></div>
              <div className="faint small" style={{ marginBottom: 8 }}>{c.hint}</div>
              {articles.filter((a) => a.status === c.status).slice(0, 12).map((a) => (
                <Link key={a.id} href={`/p/${p.id}/content/articles/${a.id}`} style={{ display: "block", background: "#fff", border: "1px solid var(--line)", borderRadius: 7, padding: "6px 8px", marginBottom: 6, color: "var(--ink)" }}>
                  <div className="small" style={{ fontWeight: 550, lineHeight: 1.3 }}>{a.title ?? a.keyword}</div>
                  <div className="row between" style={{ marginTop: 4 }}>
                    <span className="faint small">{a.writer ?? "chưa gán"}</span>
                    {a.score != null && <span className={`badge ${scoreTone(a.score)}`}>{fmtNum(a.score)}</span>}
                  </div>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </Card>

      {optimize.length > 0 && (
        <Card title="Bài đã đăng trên 4 tuần, chưa vào Top 20" className="mb">
          <table>
            <thead><tr><th>Bài</th><th>Từ khóa</th><th>Ngày đăng</th><th className="num">Vị trí hiện tại</th><th></th></tr></thead>
            <tbody>
              {optimize.map((a) => (
                <tr key={a.id}>
                  <td><Link href={`/p/${p.id}/content/articles/${a.id}`}>{a.title ?? a.keyword}</Link><div className="faint small">{shortUrl(a.published_url)}</div></td>
                  <td>{a.keyword}</td>
                  <td className="small">{fmtDate(a.published_at)}</td>
                  <td className="num">{a.checked_at ? (a.position ?? "> 100") : <span className="faint small">chưa đo</span>}</td>
                  <td className="right">
                    <form action={markNeedsOptimization}>
                      <input type="hidden" name="projectId" value={p.id} />
                      <input type="hidden" name="articleId" value={a.id} />
                      <SubmitButton className="btn sm">Đưa vào hàng chờ tối ưu</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <div className="grid grid-2">
        <Card title="Tạo brief mới">
          <form action={createBrief}>
            <input type="hidden" name="projectId" value={p.id} />
            {(clusters.length > 0 || keywords.length > 0) && (
              <div className="field">
                <label>Chọn từ cụm hoặc từ khóa đã duyệt</label>
                <select name="picked" defaultValue="">
                  <option value="">Không chọn</option>
                  {clusters.filter((c) => c.top_kw).length > 0 && (
                    <optgroup label="Cụm chưa có brief">
                      {clusters.filter((c) => c.top_kw).map((c) => (
                        <option key={c.id} value={`c:${c.id}|${c.top_kw}`}>{c.name} ({c.top_kw}){c.landing_exists ? "" : " · chưa có trang"}</option>
                      ))}
                    </optgroup>
                  )}
                  {keywords.length > 0 && (
                    <optgroup label="Từ khóa đã duyệt">
                      {keywords.map((k) => <option key={k.keyword} value={`k:${k.keyword}`}>{k.keyword}</option>)}
                    </optgroup>
                  )}
                </select>
              </div>
            )}
            <div className="field">
              <label>Hoặc nhập từ khóa</label>
              <input name="keyword" placeholder="thành lập công ty tại việt nam" />
            </div>
            <div className="field">
              <label>URL đối thủ tham khảo (không bắt buộc, mỗi dòng một URL)</label>
              <textarea name="urls" placeholder={"https://doithu.com/bai-viet-1\nhttps://doithu2.com/bai-viet"} />
              <div className="help">{features.dataforseo ? "Tool tự lấy top 10 SERP; URL nhập tay được đọc thêm." : "Chưa có DataForSEO: nhập 3 đến 6 URL đang đứng top để brief có dàn ý thật."}</div>
            </div>
            <SubmitButton pendingText="Đang xếp hàng...">Tạo brief</SubmitButton>
          </form>
        </Card>
        <Card title="Job nội dung">
          <JobList projectId={p.id} types={["content.brief", "content.score"]} />
        </Card>
      </div>

      <Card title="Brief" className="mt">
        {briefs.length === 0 ? (
          <Empty>Chưa có brief.</Empty>
        ) : (
          <table>
            <thead><tr><th>Từ khóa</th><th>Trạng thái</th><th>Soạn bởi</th><th>Người duyệt</th><th className="num">Bài</th><th>Ngày tạo</th></tr></thead>
            <tbody>
              {briefs.map((b) => (
                <tr key={b.id}>
                  <td><Link href={`/p/${p.id}/content/briefs/${b.id}`}>{b.keyword}</Link>{b.error && <div className="small" style={{ color: "var(--bad)" }}>{b.error}</div>}</td>
                  <td><StatusBadge status={b.status} /></td>
                  <td className="small">{b.by === "claude" ? "Claude" : b.by === "heuristic" ? "Theo mẫu" : "–"}</td>
                  <td className="small">{b.approved_by ?? "–"}</td>
                  <td className="num">{b.articles}</td>
                  <td className="small faint">{fmtDate(b.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Tất cả bài viết" className="mt">
        {articles.length === 0 ? (
          <Empty>Chưa có bài. Mở một brief để thêm bài viết.</Empty>
        ) : (
          <table>
            <thead><tr><th>Bài</th><th>Trạng thái</th><th className="num">Điểm</th><th>Người viết</th><th>Chuyên gia</th><th>Cập nhật</th></tr></thead>
            <tbody>
              {articles.map((a) => (
                <tr key={a.id}>
                  <td><Link href={`/p/${p.id}/content/articles/${a.id}`}>{a.title ?? a.keyword}</Link><div className="faint small">{a.keyword}</div></td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="num">{a.score != null ? <span className={`badge ${scoreTone(a.score)}`}>{fmtNum(a.score)}</span> : "–"}</td>
                  <td className="small">{a.writer ?? "–"}</td>
                  <td className="small">{a.expert_name ?? "–"}</td>
                  <td className="small faint">{fmtDate(a.updated_at, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
