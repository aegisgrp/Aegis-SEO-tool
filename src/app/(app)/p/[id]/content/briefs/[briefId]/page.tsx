import Link from "next/link";
import { explainJobError } from "@/lib/job-errors";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import type { BriefContent } from "@/lib/content/brief";
import { PageHead, Card, StatusBadge, Badge, Empty, fmtDate, fmtNum, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { approveBrief, regenerateBrief, deleteBrief, createArticle } from "../../actions";
import { ArticleSourceFields } from "../../ArticleSourceFields";

export default async function BriefPage({ params, searchParams }: { params: Promise<{ id: string; briefId: string }>; searchParams: Promise<{ err?: string }> }) {
  const { id, briefId } = await params;
  const { err } = await searchParams;
  const p = await getProject(id);
  const [b] = await sql`select * from briefs where id = ${Number(briefId)} and project_id = ${p.id}`;
  if (!b) notFound();
  const c = b.content as BriefContent | null;
  const [job] = await sql`select status, progress, error from jobs where type = 'content.brief' and project_id = ${p.id} and (payload->>'briefId')::int = ${b.id} order by id desc limit 1`;
  const articles = await sql`select id, title, keyword, status, score from articles where brief_id = ${b.id} order by id`;
  const generating = b.status === "generating";
  const hidden = (
    <>
      <input type="hidden" name="projectId" value={p.id} />
      <input type="hidden" name="briefId" value={b.id} />
    </>
  );

  return (
    <>
      <AutoRefresh active={generating} />
      <PageHead
        title={`Brief: ${b.keyword}`}
        crumbs={[{ href: `/p/${p.id}/content`, label: "Content Studio" }]}
        sub={<span className="row"><StatusBadge status={b.status} />{c && <Badge>{c.generated_by === "claude" ? "Soạn bởi AI" : "Soạn theo mẫu"}</Badge>}{b.approved_by && <span className="small muted">Lead duyệt: {b.approved_by}</span>}</span>}
      />
      {err === "name" && <div className="notice bad mb">Nhập tên người duyệt.</div>}
      {b.error && <div className="notice bad mb">Lỗi khi tạo brief: {explainJobError(b.error, `/p/${p.id}`).text}</div>}
      {generating && <div className="notice mb">Đang tạo brief: {job?.progress ?? "chờ worker"}. Trang tự làm mới.</div>}

      {c && (
        <div className="grid" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}>
          <div className="stack">
            {c.notes && c.notes.length > 0 && <div className="notice warn">{c.notes.join(" ")}</div>}
            <Card title="Title và meta đề xuất">
              <ol style={{ margin: "0 0 8px", paddingLeft: 18 }}>
                {c.title_options.map((t) => <li key={t}>{t} <span className="faint small">({t.length} ký tự)</span></li>)}
              </ol>
              <div className="small muted">Meta description ({c.meta_description.length} ký tự):</div>
              <div>{c.meta_description}</div>
            </Card>
            <Card title={`Dàn ý (mục tiêu khoảng ${fmtNum(c.target_word_count)} từ)`}>
              <p className="muted small">Góc tiếp cận: {c.angle}</p>
              {c.outline.map((o, i) => (
                <div key={i} style={{ padding: "8px 0", borderTop: i ? "1px solid var(--line-2)" : undefined }}>
                  <strong>H2: {o.h2}</strong>
                  {o.h3.length > 0 && <ul style={{ margin: "4px 0", paddingLeft: 20 }}>{o.h3.map((h) => <li key={h} className="small">H3: {h}</li>)}</ul>}
                  {o.notes && <div className="faint small">{o.notes}</div>}
                </div>
              ))}
            </Card>
            {c.questions.length > 0 && (
              <Card title="Câu hỏi thường gặp nên trả lời">
                <ul style={{ margin: 0, paddingLeft: 20 }}>{c.questions.map((q) => <li key={q}>{q}</li>)}</ul>
              </Card>
            )}
            {c.gaps.length > 0 && (
              <Card title="Khoảng trống: góc ít đối thủ khai thác">
                <ul style={{ margin: 0, paddingLeft: 20 }}>{c.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
              </Card>
            )}
            <Card title="Đối thủ đã phân tích">
              {c.competitors.length === 0 ? (
                <p className="faint small">Không có trang đối thủ nào (SERP: {c.serp.source}).</p>
              ) : (
                <table>
                  <thead><tr><th>Trang</th><th className="num">Số từ</th><th className="num">H2</th><th>Schema</th></tr></thead>
                  <tbody>
                    {c.competitors.map((x) => (
                      <tr key={x.url}>
                        <td><a href={x.url} target="_blank" rel="noreferrer">{x.title.slice(0, 80)}</a>{x.error && <div className="small" style={{ color: "var(--bad)" }}>{x.error}</div>}</td>
                        <td className="num">{x.words ? fmtNum(x.words) : "–"}</td>
                        <td className="num">{x.h2_count || "–"}</td>
                        <td className="small">{x.schema.slice(0, 4).join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="faint small mt">Nguồn SERP: {c.serp.source === "snapshot" ? "bản lưu" : c.serp.source === "live" ? "DataForSEO" : c.serp.source === "manual" ? "URL nhập tay" : "không có"} {c.serp.fetched_at && `· ${fmtDate(c.serp.fetched_at, true)}`} {c.serp.features.length > 0 && `· tính năng: ${c.serp.features.join(", ")}`}</div>
            </Card>
          </div>
          <div className="stack">
            <Card title="Link nội bộ nên chèn">
              {c.internal_links.length === 0 ? <p className="faint small">Chưa có gợi ý (cần một lần audit xong).</p> : (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {c.internal_links.map((l) => <li key={l.url} className="small"><a href={l.url} target="_blank" rel="noreferrer">{l.title}</a> <span className="faint">{shortUrl(l.url)}</span></li>)}
                </ul>
              )}
            </Card>
            <Card title="CTA"><p>{c.cta}</p></Card>
            <Card title="Duyệt brief">
              {b.status === "approved" ? (
                <p className="small">Đã duyệt bởi <strong>{b.approved_by}</strong>.</p>
              ) : b.status === "draft" ? (
                <form action={approveBrief}>
                  {hidden}
                  <div className="field"><label>Tên lead duyệt</label><input name="approved_by" required /></div>
                  <SubmitButton>Duyệt brief</SubmitButton>
                </form>
              ) : null}
              <hr />
              <form action={regenerateBrief}>
                {hidden}
                <div className="field"><label>URL đối thủ bổ sung (không bắt buộc)</label><textarea name="urls" style={{ minHeight: 60 }} /></div>
                <SubmitButton className="btn" pendingText="Đang xếp hàng...">Tạo lại brief</SubmitButton>
              </form>
              <hr />
              <form action={deleteBrief}>{hidden}<SubmitButton className="btn danger sm" confirm="Xóa brief này?">Xóa brief</SubmitButton></form>
            </Card>
          </div>
        </div>
      )}
      {!c && !generating && <Empty>Brief chưa có nội dung.</Empty>}

      <Card title="Bài viết từ brief này" className="mt">
        {articles.length > 0 && (
          <table className="mb">
            <tbody>
              {articles.map((a) => (
                <tr key={a.id}>
                  <td><Link href={`/p/${p.id}/content/articles/${a.id}`}>{a.title ?? a.keyword}</Link></td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="num">{a.score != null ? fmtNum(a.score) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {b.status === "approved" ? (
          <form action={createArticle} style={{ maxWidth: 720 }}>
            {hidden}
            <ArticleSourceFields defaults={{ keyword: b.keyword, title: c?.title_options[0] ?? null, meta: c?.meta_description ?? null }} />
            <SubmitButton pendingText="Đang tải và chấm bài...">Thêm bài và chấm điểm</SubmitButton>
          </form>
        ) : (
          <p className="faint small">Lead duyệt brief trước, rồi mới thêm bài viết.</p>
        )}
      </Card>
    </>
  );
}
