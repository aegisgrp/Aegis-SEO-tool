import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import type { ScoreItem } from "@/lib/content/score";
import { PageHead, Card, StatusBadge, Badge, fmtDate, fmtNum, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { updateArticle, rescore, moveArticle, publishArticle, deleteArticle } from "../../actions";
import { ArticleSourceFields } from "../../ArticleSourceFields";

const ERR: Record<string, string> = {
  name: "Nhập tên người duyệt.",
  transition: "Không thể chuyển sang trạng thái đó từ trạng thái hiện tại.",
  url: "URL bài đã đăng không hợp lệ.",
};

const STEPS = ["draft", "review", "expert_review", "approved", "published"];
const STEP_LABEL: Record<string, string> = { draft: "Nháp", review: "Lead duyệt", expert_review: "Chuyên gia duyệt", approved: "Đã duyệt", published: "Đã đăng" };

export default async function ArticlePage({ params, searchParams }: { params: Promise<{ id: string; articleId: string }>; searchParams: Promise<{ err?: string; saved?: string }> }) {
  const { id, articleId } = await params;
  const { err, saved } = await searchParams;
  const p = await getProject(id);
  const [a] = await sql`select * from articles where id = ${Number(articleId)} and project_id = ${p.id}`;
  if (!a) notFound();
  const details = a.score_details as { items?: ScoreItem[]; meta?: any; error?: string; scored_at?: string } | null;
  const items = details?.items ?? [];
  const dups = (a.duplicate_of ?? []) as { type: string; url: string | null; title: string; similarity: number }[];
  const [rank] = await sql`
    select rc.position, rc.checked_at, rc.url from keywords k
    join lateral (select position, checked_at, url from rank_checks where keyword_id = k.id order by checked_at desc limit 1) rc on true
    where k.project_id = ${p.id} and lower(k.keyword) = lower(${a.keyword})`;
  const tone = a.score == null ? undefined : Number(a.score) >= 80 ? "good" : Number(a.score) >= 60 ? "warn" : "bad";
  const hidden = (
    <>
      <input type="hidden" name="projectId" value={p.id} />
      <input type="hidden" name="articleId" value={a.id} />
    </>
  );
  const move = (to: string, label: string, opts: { name?: string; cls?: string } = {}) => (
    <form action={moveArticle} className="row" style={{ marginBottom: 8 }}>
      {hidden}
      <input type="hidden" name="to" value={to} />
      {opts.name && <input name="name" placeholder={opts.name} required style={{ maxWidth: 200 }} />}
      <SubmitButton className={opts.cls ?? "btn primary"}>{label}</SubmitButton>
    </form>
  );
  const stepIdx = STEPS.indexOf(a.status === "needs_optimization" ? "published" : a.status);

  return (
    <>
      <PageHead
        title={a.title ?? a.keyword}
        crumbs={[{ href: `/p/${p.id}/content`, label: "Content Studio" }, ...(a.brief_id ? [{ href: `/p/${p.id}/content/briefs/${a.brief_id}`, label: "Brief" }] : [])]}
        sub={<span className="row"><StatusBadge status={a.status} /><span className="small muted">Từ khóa: {a.keyword}</span>{a.writer && <span className="small muted">· Người viết: {a.writer}</span>}</span>}
      />
      {err && <div className="notice bad mb">{ERR[err] ?? err}</div>}
      {saved && <div className="notice good mb">Đã lưu và chấm lại.</div>}
      {details?.error && <div className="notice bad mb">{details.error}</div>}

      <div className="row mb" style={{ gap: 4 }}>
        {STEPS.map((s, i) => (
          <span key={s} className={`badge ${i < stepIdx ? "good" : i === stepIdx ? "info" : ""}`}>{i + 1}. {STEP_LABEL[s]}</span>
        ))}
        {a.status === "needs_optimization" && <Badge tone="bad">Cần tối ưu</Badge>}
      </div>

      <div className="grid" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}>
        <div className="stack">
          <Card
            title="Điểm Content SEO"
            actions={
              <form action={rescore}>{hidden}<SubmitButton className="btn sm" pendingText="Đang chấm...">Chấm lại</SubmitButton></form>
            }
          >
            <div className="row" style={{ gap: 20, marginBottom: 12 }}>
              <div className={`score-big ${tone ?? "none"}`}>{a.score != null ? fmtNum(a.score) : "–"}</div>
              {details?.meta && (
                <div className="small muted">
                  {fmtNum(details.meta.words)} từ · {details.meta.h2} H2 · {details.meta.internalLinks} link nội bộ · {details.meta.images} ảnh · mật độ {details.meta.density}%
                  <div className="faint">Chấm lúc {fmtDate(details.scored_at, true)}</div>
                </div>
              )}
            </div>
            <table>
              <thead><tr><th></th><th>Tiêu chí</th><th>Hiện tại</th><th className="num">Trọng số</th></tr></thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td><span className={`dot ${it.level === "ok" ? "good" : it.level === "warn" ? "warn" : "bad"}`} /></td>
                    <td>{it.label}{it.level !== "ok" && <div className="faint small">{it.hint}</div>}</td>
                    <td className="small">{it.value}</td>
                    <td className="num small">{it.weight}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {dups.length > 0 && (
            <Card title="Cảnh báo trùng chủ đề">
              <p className="small muted">Các trang hoặc bài dưới đây nhắm chủ đề rất giống bài này. Cân nhắc gộp nội dung hoặc đổi góc để tránh tự cạnh tranh.</p>
              <table>
                <tbody>
                  {dups.map((d, i) => (
                    <tr key={i}>
                      <td><Badge>{d.type === "page" ? "Trang trên site" : "Bài khác"}</Badge></td>
                      <td>{d.url ? <a href={d.url} target={d.type === "page" ? "_blank" : undefined} rel="noreferrer">{d.title}</a> : d.title}{d.url && d.type === "page" && <div className="faint small">{shortUrl(d.url)}</div>}</td>
                      <td className="num">{Math.round(d.similarity * 100)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          <Card title="Nội dung và nguồn">
            <form action={updateArticle}>
              {hidden}
              <ArticleSourceFields defaults={{ keyword: a.keyword, title: a.title, meta: a.meta_description, writer: a.writer, type: a.source_type, url: a.source_url, html: a.html }} />
              <SubmitButton pendingText="Đang lưu và chấm...">Lưu và chấm lại</SubmitButton>
            </form>
          </Card>
        </div>

        <div className="stack">
          <Card title="Duyệt và đăng">
            {a.status === "draft" && (
              <>
                {a.notes && <div className="notice warn mb small">Ghi chú trả về: {a.notes}</div>}
                {move("review", "Gửi lead duyệt")}
              </>
            )}
            {a.status === "review" && (
              <>
                <p className="small muted">Lead kiểm tra bài theo brief và checklist.</p>
                {move("expert_review", "Lead duyệt, gửi chuyên gia", { name: "Tên lead" })}
                {move("draft", "Trả về người viết", { name: "Lý do trả về", cls: "btn" })}
              </>
            )}
            {a.status === "expert_review" && (
              <>
                <p className="small muted">Chuyên gia phía khách duyệt phần chuyên môn và đứng tên. Bắt buộc với nội dung pháp lý, thuế, tài chính.</p>
                {move("approved", "Chuyên gia duyệt", { name: "Tên chuyên gia" })}
                {move("draft", "Trả về sửa", { name: "Lý do trả về", cls: "btn" })}
              </>
            )}
            {a.status === "approved" && (
              <form action={publishArticle}>
                {hidden}
                <div className="field"><label>URL bài đã đăng</label><input name="published_url" required placeholder="https://..." /></div>
                <div className="field"><label>Ngày đăng</label><input type="date" name="published_at" defaultValue={new Date().toISOString().slice(0, 10)} /></div>
                <SubmitButton>Đánh dấu đã đăng</SubmitButton>
                <div className="help small faint mt">Từ khóa được thêm vào Rank Tracker với URL này.</div>
              </form>
            )}
            {a.status === "published" && (
              <>
                <p className="small">Đăng ngày {fmtDate(a.published_at)}: <a href={a.published_url} target="_blank" rel="noreferrer">{shortUrl(a.published_url)}</a></p>
                {move("needs_optimization", "Đưa vào hàng chờ tối ưu", { cls: "btn" })}
              </>
            )}
            {a.status === "needs_optimization" && move("review", "Đã tối ưu, gửi lead duyệt lại")}
            <hr />
            <div className="small">
              <div>Lead duyệt: {a.lead_name ? <strong>{a.lead_name}</strong> : "–"} {a.lead_approved_at && <span className="faint">({fmtDate(a.lead_approved_at)})</span>}</div>
              <div>Chuyên gia: {a.expert_name ? <strong>{a.expert_name}</strong> : "–"} {a.expert_approved_at && <span className="faint">({fmtDate(a.expert_approved_at)})</span>}</div>
            </div>
          </Card>
          <Card title="Thứ hạng">
            {rank ? (
              <div>Vị trí <strong>{rank.position ?? "ngoài top 100"}</strong> <span className="faint small">đo {fmtDate(rank.checked_at)}</span>{rank.url && <div className="faint small">{shortUrl(rank.url)}</div>}</div>
            ) : (
              <p className="faint small">Chưa có dữ liệu. Từ khóa được đo sau khi bài đăng và có trong bộ từ khóa đã duyệt.</p>
            )}
            <Link href={`/p/${p.id}/rank`} className="small">Mở Rank Tracker</Link>
          </Card>
          <form action={deleteArticle}>{hidden}<SubmitButton className="btn danger sm" confirm="Xóa bài viết này?">Xóa bài</SubmitButton></form>
        </div>
      </div>
    </>
  );
}
