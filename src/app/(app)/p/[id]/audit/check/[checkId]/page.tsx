import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { features } from "@/lib/env";
import { getProject } from "@/lib/projects";
import { getRunPair, checkResults, checkPages, pageIssueSet } from "@/lib/audit-data";
import { CHECK_MAP } from "@/lib/checks/registry";
import { GROUPS } from "@/lib/checks/types";
import { PageHead, Card, Badge, SeverityBadge, Empty, shortUrl, fmtNum } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { explainCheck } from "../../actions";

const DETAIL_LABEL: Record<string, string> = {
  query: "Người dùng tìm",
  query_source: "Nguồn truy vấn",
  site_rank: "Vị trí của website",
  title_missing: "Title thiếu cụm",
  top_common: "Cụm nhiều title đứng đầu dùng",
  top_titles: "Title đang đứng đầu",
};

function Details({ d }: { d: Record<string, unknown> }) {
  const entries = Object.entries(d ?? {}).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0));
  if (!entries.length) return <span className="faint">–</span>;
  return (
    <span className="small">
      {entries.map(([k, v]) => (
        <div key={k}>
          <span className="faint">{DETAIL_LABEL[k] ?? k}:</span>{" "}
          {k === "top_titles" && Array.isArray(v)
            ? v.map((x, i) => <div key={i}>{String(x)}</div>)
            : Array.isArray(v) ? v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)}
        </div>
      ))}
    </span>
  );
}

export default async function CheckPage({ params, searchParams }: { params: Promise<{ id: string; checkId: string }>; searchParams: Promise<{ run?: string }> }) {
  const { id, checkId } = await params;
  const sp = await searchParams;
  const p = await getProject(id);
  const c = CHECK_MAP.get(checkId);
  if (!c) notFound();
  const { run, prev } = await getRunPair(p.id, sp.run ? Number(sp.run) : null);
  if (!run) notFound();
  const result = checkResults(run).find((r) => r.id === checkId);
  const rows = await checkPages(run.id, checkId);
  const prevSet = prev ? await pageIssueSet(prev.id, checkId) : null;
  const curSet = new Set(rows.map((r) => r.page_url ?? ""));
  const fixed = prevSet ? [...prevSet].filter((u) => !curSet.has(u)) : [];
  const [ai] = await sql`select content from ai_cache where key = ${`explain:${p.id}:${run.id}:${checkId}`}`;
  const explain = ai ? JSON.parse(ai.content) : null;

  return (
    <>
      <PageHead
        title={c.title}
        crumbs={[{ href: `/p/${p.id}/audit?run=${run.id}`, label: `Site Audit #${run.id}` }]}
        sub={<span className="row"><SeverityBadge severity={c.severity} /> {c.blocker && <Badge tone="bad">Lỗi chặn</Badge>} <span>{GROUPS[c.group].label}</span> · <span>Công sức {c.effort}</span></span>}
      />
      <div className="grid grid-2">
        <Card title="Vì sao quan trọng"><p>{c.why}</p></Card>
        <Card title="Cách sửa"><p>{c.fix}</p></Card>
      </div>

      <Card className="mt" title="Giải thích cụ thể cho site này (AI)" actions={features.ai && (
        <form action={explainCheck}>
          <input type="hidden" name="projectId" value={p.id} />
          <input type="hidden" name="runId" value={run.id} />
          <input type="hidden" name="checkId" value={c.id} />
          <SubmitButton className="btn sm" pendingText="Đang viết...">{explain ? "Viết lại" : "Viết giải thích"}</SubmitButton>
        </form>
      )}>
        {!features.ai ? (
          <p className="faint small">Thêm ANTHROPIC_API_KEY để AI viết giải thích và hướng dẫn sửa riêng cho site này.</p>
        ) : explain ? (
          <>
            <p><strong>Cho chủ doanh nghiệp:</strong> {explain.for_owner}</p>
            <p><strong>Cho đội website:</strong></p>
            <ol>{explain.steps.map((s: string, i: number) => <li key={i}>{s}</li>)}</ol>
            <p><strong>Kiểm tra lại:</strong> {explain.verify}</p>
          </>
        ) : (
          <p className="faint small">Chưa có. Bấm "Viết giải thích".</p>
        )}
      </Card>

      <Card className="mt" title={`Trang dính lỗi (${fmtNum(result?.affected ?? rows.length)})`}>
        {!result?.triggered && !rows.length ? (
          <Empty>Lần quét này không còn lỗi này.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>URL</th><th>Loại trang</th><th>Chi tiết</th><th></th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.page_url ? <a href={r.page_url} target="_blank" rel="noreferrer" className="truncate" title={r.page_url}>{shortUrl(r.page_url)}</a> : <span className="faint">Cấp site</span>}
                      {r.title && <div className="small faint truncate">{r.title}</div>}</td>
                    <td className="small">{r.page_type ?? "–"}</td>
                    <td><Details d={r.details} /></td>
                    <td>{prevSet && !prevSet.has(r.page_url ?? "") && <Badge tone="bad">Mới</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {fixed.length > 0 && (
        <Card className="mt" title={`Đã sửa so với lần quét #${prev!.id} (${fixed.length})`}>
          <ul className="small">{fixed.slice(0, 100).map((u) => <li key={u}>{u ? shortUrl(u) : "Cấp site"}</li>)}</ul>
        </Card>
      )}
      <p className="mt small"><Link href={`/p/${p.id}/roadmap`}>Xem đầu việc tương ứng trong Roadmap</Link></p>
    </>
  );
}
