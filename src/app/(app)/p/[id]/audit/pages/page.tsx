import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { getRunPair } from "@/lib/audit-data";
import { PageHead, Card, Badge, Empty, shortUrl, fmtNum } from "@/components/ui";

export default async function PagesList({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ run?: string; type?: string; q?: string; filter?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const p = await getProject(id);
  const { run } = await getRunPair(p.id, sp.run ? Number(sp.run) : null);
  if (!run) return <Empty>Chưa có lần quét.</Empty>;
  const type = sp.type || null;
  const q = sp.q ? `%${sp.q}%` : null;
  const filter = sp.filter || "";
  const pages = await sql`
    select p.*, (select count(*)::int from issues i where i.run_id = p.run_id and i.page_url = p.url) as issues
    from pages p where p.run_id = ${run.id}
      and (${type}::text is null or p.page_type = ${type})
      and (${q}::text is null or p.url ilike ${q} or p.title ilike ${q})
      and (${filter} = '' or (${filter} = 'error' and (p.status >= 400 or p.status = 0)) or (${filter} = 'noindex' and (p.data->>'indexable') = 'false') or (${filter} = 'redirect' and jsonb_array_length(p.data->'redirects') > 0))
    order by p.value_weight desc, p.depth, p.url limit 1000`;
  const types = await sql`select page_type, count(*)::int as n from pages where run_id = ${run.id} group by 1 order by 2 desc`;

  return (
    <>
      <PageHead title="Danh sách trang" crumbs={[{ href: `/p/${p.id}/audit?run=${run.id}`, label: `Site Audit #${run.id}` }]} sub={`${run.pages_crawled} trang`} />
      <Card>
        <form className="row mb">
          <input type="hidden" name="run" value={run.id} />
          <input name="q" defaultValue={sp.q} placeholder="Tìm URL hoặc title" style={{ maxWidth: 260 }} />
          <select name="type" defaultValue={type ?? ""} style={{ maxWidth: 180 }}>
            <option value="">Mọi loại trang</option>
            {types.map((t) => <option key={t.page_type} value={t.page_type}>{t.page_type} ({t.n})</option>)}
          </select>
          <select name="filter" defaultValue={filter} style={{ maxWidth: 180 }}>
            <option value="">Mọi trạng thái</option>
            <option value="error">Lỗi 4xx/5xx</option>
            <option value="noindex">Không indexable</option>
            <option value="redirect">Có redirect</option>
          </select>
          <button className="btn">Lọc</button>
        </form>
        <div className="table-wrap">
          <table>
            <thead><tr><th>URL</th><th>Loại</th><th className="num">Mã</th><th className="num">Độ sâu</th><th className="num">Link vào</th><th className="num">Số từ</th><th className="num">ms</th><th className="num">Vấn đề</th><th></th></tr></thead>
            <tbody>
              {pages.map((pg) => (
                <tr key={pg.id}>
                  <td>
                    <a href={pg.url} target="_blank" rel="noreferrer" className="truncate" title={pg.url}>{shortUrl(pg.url)}</a>
                    <div className="small faint truncate">{pg.title ?? "–"}</div>
                  </td>
                  <td className="small">{pg.page_type}</td>
                  <td className="num">{pg.status || "–"}</td>
                  <td className="num">{pg.depth === 99 ? "sitemap" : pg.depth}</td>
                  <td className="num">{pg.inlinks}</td>
                  <td className="num">{fmtNum(pg.word_count)}</td>
                  <td className="num">{fmtNum(pg.load_ms)}</td>
                  <td className="num">{pg.issues}</td>
                  <td>{pg.data?.indexable === false && <Badge>không index</Badge>} {pg.data?.blocked && <Badge tone="warn">robots chặn</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small faint mt">Hiển thị tối đa 1.000 trang. Dùng <Link href={`/p/${p.id}/audit/export?run=${run.id}&kind=pages`}>Xuất CSV</Link> để lấy đủ.</p>
      </Card>
    </>
  );
}
