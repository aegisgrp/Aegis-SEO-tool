import Link from "next/link";
import { sql, num } from "@/lib/db";
import { features } from "@/lib/env";
import { getProject } from "@/lib/projects";
import { PageHead, Card, Stat, Badge, StatusBadge, Empty, NeedsSetup, fmtNum, shortUrl } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { CheckAll } from "@/components/CheckAll";
import { JobStatus } from "@/components/JobList";
import { STAGE_LABEL, INTENT_LABEL, PAGE_TYPE_LABEL, type Stage, type Intent, type PageType } from "@/lib/keywords/classify";
import { addKeywords, importCsv, bulkKeywords, startJob, updateCluster, detectLandingAction, approveCluster } from "./actions";
import { ServicesCard, PlanView } from "./plan";
import { loadServices, BUYER_LABEL, USAGE_LABEL, FIT_LABEL, type Buyer, type Usage, type Fit } from "@/lib/keywords/qualify";

const SOURCE_LABEL: Record<string, string> = { manual: "Nhập tay", csv: "CSV", gsc: "Search Console / site", competitor: "Đối thủ", related: "Gợi ý liên quan", trend: "Trend" };

type SP = { tab?: string; status?: string; cluster?: string; intent?: string; stage?: string; source?: string; q?: string; usage?: string; buyer?: string; service?: string; page?: string; cols?: string };

export default async function KeywordsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const p = await getProject(id);
  const tab = sp.tab === "clusters" ? "clusters" : sp.tab === "add" ? "add" : sp.tab === "plan" ? "plan" : "list";
  const services = await loadServices(p.id);
  const ai = features.ai;
  const [stats] = await sql`
    select count(*)::int as total,
      count(*) filter (where status = 'approved')::int as approved,
      count(*) filter (where status = 'candidate')::int as candidate,
      count(*) filter (where is_priority)::int as priority,
      coalesce(sum(volume) filter (where status = 'approved'), 0)::int as approved_volume,
      count(*) filter (where volume is null and status <> 'rejected')::int as no_volume
    from keywords where project_id = ${p.id}`;
  const [cst] = await sql`select count(*)::int as n, count(*) filter (where landing_exists)::int as with_landing from clusters where project_id = ${p.id}`;
  const dfs = features.dataforseo;
  const base = `/p/${p.id}/keywords`;

  return (
    <>
      <PageHead
        title="Từ khóa"
        sub={`${p.domain} · đo tại ${p.country}, ${p.language_code}, ${p.device}`}
        actions={
          <>
            <JobButton pid={p.id} type="keywords.qualify" label="Lọc theo dịch vụ" disabled={!ai} why="Cần kết nối AI ở trang Mô hình AI" hint="AI bỏ từ không đúng dịch vụ của khách và gợi ý từ nên dùng" />
            <JobButton pid={p.id} type="keywords.expand" label="Tìm thêm từ khóa" disabled={!dfs} hint="Lấy thêm từ liên quan, từ đối thủ đang có và từ Search Console" />
            <JobButton pid={p.id} type="keywords.metrics" label="Lấy lượt tìm, độ khó" disabled={!dfs} hint="Cập nhật lượt tìm mỗi tháng và độ khó cho các từ còn thiếu" />
            <JobButton pid={p.id} type="keywords.cluster" label="Gom cụm" hint={dfs ? "Gom các từ có cùng kết quả Google vào một cụm, mỗi cụm một trang" : "Gom các từ gần nghĩa vào một cụm, mỗi cụm một trang"} />
          </>
        }
      />
      <JobStatus projectId={p.id} types={["keywords.qualify", "keywords.expand", "keywords.metrics", "keywords.cluster", "keywords.gsc_import"]} />
      {!dfs && (
        <div className="mb">
          <NeedsSetup what="DataForSEO">
            Mở rộng từ khóa, volume, độ khó và gom cụm theo SERP đang tắt. Vẫn nhập tay, nhập CSV, duyệt và gom cụm theo từ ngữ được.
          </NeedsSetup>
        </div>
      )}
      <div className="grid grid-4 mb">
        <Stat label="Tổng từ khóa" value={fmtNum(stats.total)} hint={`${fmtNum(stats.candidate)} ứng viên chờ duyệt`} />
        <Stat label="Đã duyệt (đo thứ hạng)" value={fmtNum(stats.approved)} hint={`${fmtNum(stats.priority)} từ ưu tiên đo hằng ngày`} />
        <Stat label="Cụm chủ đề" value={fmtNum(cst.n)} hint={`${fmtNum(cst.with_landing)} cụm đã có trang đích`} />
        <Stat label="Volume bộ đã duyệt" value={fmtNum(stats.approved_volume)} hint={stats.no_volume ? `${fmtNum(stats.no_volume)} từ chưa có số liệu` : "lượt tìm mỗi tháng"} />
      </div>

      <ServicesCard pid={p.id} services={services} ai={ai} />
      <div className="tabs">
        <Link href={base} className={tab === "list" ? "active" : ""}>Duyệt từ khóa</Link>
        <Link href={`${base}?tab=clusters`} className={tab === "clusters" ? "active" : ""}>Cụm và trang đích</Link>
        <Link href={`${base}?tab=plan`} className={tab === "plan" ? "active" : ""}>Kế hoạch</Link>
        <Link href={`${base}?tab=add`} className={tab === "add" ? "active" : ""}>Thêm từ khóa</Link>
      </div>

      {tab === "list" && <KeywordList pid={p.id} sp={sp} services={(services?.items ?? []).map((s) => s.name)} />}
      {tab === "plan" && <PlanView pid={p.id} services={services} />}
      {tab === "clusters" && <ClusterView pid={p.id} />}
      {tab === "add" && <AddPanel pid={p.id} dfs={dfs} google={features.google && Boolean(p.gsc_property)} />}

    </>
  );
}

function JobButton({ pid, type, label, disabled, primary, why, hint }: { pid: number; type: string; label: string; disabled?: boolean; primary?: boolean; why?: string; hint?: string }) {
  return (
    <form action={startJob} className="inline-form" title={hint}>
      <input type="hidden" name="projectId" value={pid} />
      <input type="hidden" name="type" value={type} />
      {disabled ? (
        <button className="btn" disabled title={why ?? "Cần cấu hình DataForSEO"}>{label}</button>
      ) : (
        <SubmitButton className={primary ? "btn primary" : "btn"}>{label}</SubmitButton>
      )}
    </form>
  );
}

const PER = 50;
const STATUS_TABS = [
  { key: "candidate", label: "Chờ duyệt" },
  { key: "approved", label: "Đã duyệt" },
  { key: "rejected", label: "Đã bỏ" },
  { key: "all", label: "Tất cả" },
] as const;

async function KeywordList({ pid, sp, services }: { pid: number; sp: SP; services: string[] }) {
  const [cnt] = await sql`
    select count(*) filter (where status = 'candidate')::int as candidate, count(*) filter (where status = 'approved')::int as approved,
      count(*) filter (where status = 'rejected')::int as rejected, count(*)::int as "all"
    from keywords where project_id = ${pid}`;
  // Mặc định mở danh sách còn việc phải làm: từ chờ duyệt; hết thì xem từ đã duyệt
  const status = STATUS_TABS.some((s) => s.key === sp.status) ? sp.status! : cnt.candidate ? "candidate" : "approved";
  const clusterId = sp.cluster ? Number(sp.cluster) : null;
  const q = (sp.q ?? "").trim().toLowerCase();
  const page = Math.max(1, Number(sp.page) || 1);
  const full = sp.cols === "all";
  const where = sql`
    where k.project_id = ${pid}
      ${status === "all" ? sql`` : sql`and k.status = ${status}`}
      ${clusterId ? sql`and k.cluster_id = ${clusterId}` : sql``}
      ${sp.intent ? sql`and k.intent = ${sp.intent}` : sql``}
      ${sp.stage ? sql`and k.stage = ${sp.stage}` : sql``}
      ${sp.source ? sql`and k.source = ${sp.source}` : sql``}
      ${sp.usage ? (sp.usage === "none" ? sql`and k.usage is null` : sql`and k.usage = ${sp.usage}`) : sql``}
      ${sp.buyer ? sql`and k.buyer = ${sp.buyer}` : sql``}
      ${sp.service ? sql`and k.service = ${sp.service}` : sql``}
      ${q ? sql`and k.keyword like ${"%" + q + "%"}` : sql``}`;
  const [{ n: total }] = await sql`select count(*)::int as n from keywords k ${where}`;
  const rows = await sql`
    select k.*, c.name as cluster_name from keywords k left join clusters c on c.id = k.cluster_id
    ${where}
    order by k.priority_score desc nulls last, k.volume desc nulls last, k.keyword
    limit ${PER} offset ${(page - 1) * PER}`;
  const clusters = await sql`select id, name from clusters where project_id = ${pid} order by name`;
  const more = Boolean(sp.cluster || sp.intent || sp.stage || sp.source || sp.buyer);
  // Giữ bộ lọc khi đổi tab, trang, cột
  const link = (o: Partial<Record<keyof SP, string | undefined>>) => {
    const s = new URLSearchParams();
    const m = { ...sp, tab: "list", status, ...o } as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(m)) if (v) s.set(k, v);
    return `?${s}`;
  };
  const pages = Math.max(1, Math.ceil(total / PER));

  return (
    <Card>
      <div className="tabs" style={{ marginBottom: 12 }}>
        {STATUS_TABS.map((s) => (
          <Link key={s.key} href={link({ status: s.key, page: undefined })} className={status === s.key ? "active" : ""}>{s.label} ({fmtNum(cnt[s.key])})</Link>
        ))}
      </div>
      <form method="get" className="row mb">
        <input type="hidden" name="tab" value="list" />
        <input type="hidden" name="status" value={status} />
        {full && <input type="hidden" name="cols" value="all" />}
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Tìm từ khóa" style={{ maxWidth: 220 }} />
        {services.length > 0 && (
          <select name="service" defaultValue={sp.service ?? ""} style={{ maxWidth: 220 }}>
            <option value="">Mọi dịch vụ</option>
            {services.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <select name="usage" defaultValue={sp.usage ?? ""} style={{ maxWidth: 170 }}>
          <option value="">Dùng cho: tất cả</option>
          {Object.entries(USAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          <option value="none">Chưa chấm</option>
        </select>
        <details className="filters-more" open={more}>
          <summary className="small">Lọc thêm</summary>
          <div className="row mt-s">
            <select name="cluster" defaultValue={sp.cluster ?? ""} style={{ maxWidth: 200 }}>
              <option value="">Mọi cụm</option>
              {clusters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select name="buyer" defaultValue={sp.buyer ?? ""} style={{ maxWidth: 170 }}>
              <option value="">Mọi nhu cầu</option>
              {Object.entries(BUYER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select name="intent" defaultValue={sp.intent ?? ""} style={{ maxWidth: 140 }}>
              <option value="">Mọi intent</option>
              {Object.entries(INTENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select name="stage" defaultValue={sp.stage ?? ""} style={{ maxWidth: 160 }}>
              <option value="">Mọi giai đoạn</option>
              {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select name="source" defaultValue={sp.source ?? ""} style={{ maxWidth: 170 }}>
              <option value="">Mọi nguồn</option>
              {Object.entries(SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </details>
        <button className="btn">Lọc</button>
        {(q || sp.service || sp.usage || more) && <Link className="small" href={`?tab=list&status=${status}`}>Bỏ lọc</Link>}
      </form>

      {rows.length === 0 ? (
        <Empty>{cnt.all ? "Không có từ khóa nào khớp." : 'Chưa có từ khóa. Thêm ở tab "Thêm từ khóa".'}</Empty>
      ) : (
        <form action={bulkKeywords}>
          <input type="hidden" name="projectId" value={pid} />
          <div className="row mb">
            <CheckAll name="ids" />
            <span className="small muted">Với các dòng đã chọn:</span>
            <button className="btn sm primary" name="op" value="approve">Duyệt</button>
            <button className="btn sm" name="op" value="reject">Bỏ</button>
            <details className="inline-more">
              <summary className="btn sm">Thêm thao tác</summary>
              <div className="row mt-s">
                <button className="btn sm" name="op" value="candidate">Đưa về chờ duyệt</button>
                <button className="btn sm" name="op" value="priority">Đo thứ hạng hằng ngày</button>
                <button className="btn sm" name="op" value="unpriority">Thôi đo hằng ngày</button>
                <button className="btn sm danger" name="op" value="delete">Xóa hẳn</button>
              </div>
            </details>
            <span className="small faint" style={{ marginLeft: "auto" }}>
              {fmtNum(total)} từ · <Link href={link({ cols: full ? undefined : "all" })}>{full ? "Ẩn bớt cột" : "Hiện đủ cột"}</Link>
            </span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th></th><th>Từ khóa</th><th className="num" title="Số lượt tìm trên Google mỗi tháng">Lượt tìm/tháng</th><th className="num" title="0 đến 100, càng cao càng khó lên top">Độ khó</th>
                  <th>Dịch vụ</th><th>Dùng cho</th>
                  {full && <><th className="num">CPC</th><th>Nhu cầu</th><th>Intent</th><th>Giai đoạn</th><th>Nguồn</th><th className="num">Điểm ưu tiên</th></>}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((k) => (
                  <tr key={k.id}>
                    <td><input type="checkbox" name="ids" value={k.id} style={{ width: "auto" }} /></td>
                    <td>
                      {k.keyword} {k.is_priority && <Badge tone="info">đo hằng ngày</Badge>}
                      {(() => {
                        // Cụm chỉ có mỗi từ này thì tên cụm trùng từ khóa, không cần nhắc lại
                        const cl = k.cluster_name && k.cluster_name !== k.keyword ? k.cluster_name : null;
                        if (!cl && !k.target_url) return null;
                        return (
                          <div className="small faint truncate" style={{ maxWidth: 360 }}>
                            {cl && <>Cụm <Link href={link({ cluster: String(k.cluster_id), page: undefined })}>{cl}</Link></>}
                            {cl && k.target_url && " · "}
                            {k.target_url && shortUrl(k.target_url)}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="num">{fmtNum(k.volume)}</td>
                    <td className="num">{k.difficulty == null ? "–" : fmtNum(k.difficulty)}</td>
                    <td className="small" style={{ maxWidth: 200 }}>{k.service ?? (k.fit ? <span className="faint">{FIT_LABEL[k.fit as Fit]}</span> : "–")}</td>
                    <td className="small" title={k.qualify_note ?? ""}>{USAGE_LABEL[k.usage as Usage] ?? "–"}</td>
                    {full && (
                      <>
                        <td className="num">{k.cpc == null ? "–" : num(k.cpc).toFixed(2)}</td>
                        <td className="small">{BUYER_LABEL[k.buyer as Buyer] ?? "–"}</td>
                        <td className="small">{INTENT_LABEL[k.intent as Intent] ?? "–"}</td>
                        <td className="small">{STAGE_LABEL[k.stage as Stage] ?? "–"}</td>
                        <td className="small faint">{SOURCE_LABEL[k.source] ?? k.source}</td>
                        <td className="num">{fmtNum(k.priority_score)}</td>
                      </>
                    )}
                    <td className="nowrap right">
                      {k.status === "candidate" ? (
                        <>
                          <button className="btn sm primary" name="one" value={`approve:${k.id}`}>Duyệt</button>{" "}
                          <button className="btn sm" name="one" value={`reject:${k.id}`}>Bỏ</button>
                        </>
                      ) : k.status === "approved" ? (
                        <><StatusBadge status="approved" /> <button className="btn sm" name="one" value={`candidate:${k.id}`} title="Đưa về chờ duyệt">Hoàn tác</button></>
                      ) : (
                        <><StatusBadge status={k.status} /> <button className="btn sm" name="one" value={`candidate:${k.id}`} title="Đưa về chờ duyệt">Khôi phục</button></>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="row mt">
              {page > 1 && <Link className="btn sm" href={link({ page: String(page - 1) })}>Trang trước</Link>}
              <span className="small muted">Trang {page}/{pages}</span>
              {page < pages && <Link className="btn sm" href={link({ page: String(page + 1) })}>Trang sau</Link>}
            </div>
          )}
        </form>
      )}
    </Card>
  );
}

async function ClusterView({ pid }: { pid: number }) {
  const clusters = await sql`
    select c.*, count(k.id)::int as n, coalesce(sum(k.volume),0)::int as vol,
      count(k.id) filter (where k.status = 'approved')::int as approved,
      count(k.id) filter (where k.status = 'candidate')::int as candidate,
      (array_agg(k.keyword order by k.volume desc nulls last))[1:8] as sample
    from clusters c left join keywords k on k.cluster_id = c.id and k.status <> 'rejected'
    where c.project_id = ${pid}
    group by c.id order by approved desc, vol desc, n desc`;
  const [run] = await sql`select id, finished_at from crawl_runs where project_id = ${pid} and status = 'done' order by id desc limit 1`;

  return (
    <Card
      title={`${clusters.length} cụm`}
      actions={
        <form action={detectLandingAction} className="inline-form">
          <input type="hidden" name="projectId" value={pid} />
          <SubmitButton className="btn sm">Dò lại trang đích</SubmitButton>
        </form>
      }
    >
      {!run && <div className="notice warn mb">Chưa có lần audit nào xong, nên chưa dò được trang đích có sẵn trên site.</div>}
      {clusters.length === 0 ? (
        <Empty>Chưa có cụm. Bấm "Gom cụm" ở đầu trang sau khi đã có từ khóa.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Cụm</th><th className="num">Từ khóa</th><th className="num">Volume</th><th>Giai đoạn</th><th>Loại trang và trang đích</th><th></th></tr>
            </thead>
            <tbody>
              {clusters.map((c) => (
                <tr key={c.id}>
                  <td style={{ maxWidth: 320 }}>
                    <Link href={`?tab=list&cluster=${c.id}`}><strong>{c.name}</strong></Link>
                    <div className="small faint">{(c.sample ?? []).filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="num">
                    {c.n}
                    <div className="small faint">{c.approved} duyệt</div>
                  </td>
                  <td className="num">{fmtNum(c.vol)}</td>
                  <td className="small">{STAGE_LABEL[c.stage as Stage] ?? "–"}</td>
                  <td style={{ minWidth: 380 }}>
                    <form action={updateCluster} className="row" style={{ flexWrap: "nowrap" }}>
                      <input type="hidden" name="projectId" value={pid} />
                      <input type="hidden" name="clusterId" value={c.id} />
                      <select name="page_type" defaultValue={c.page_type ?? ""} style={{ maxWidth: 150 }}>
                        <option value="">Chưa chọn</option>
                        {Object.entries(PAGE_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      <input name="landing_url" defaultValue={c.landing_url ?? ""} placeholder="URL trang đích" />
                      <SubmitButton className="btn sm">Lưu</SubmitButton>
                    </form>
                    <div className="small mt" style={{ marginTop: 4 }}>
                      {c.landing_exists ? <Badge tone="good">Đã có trang</Badge> : <Badge tone="warn">Cần tạo mới</Badge>}{" "}
                      {c.landing_manual && <span className="faint">nhập tay</span>}
                      {PAGE_TYPE_LABEL[c.page_type as PageType] && <span className="faint"> · {PAGE_TYPE_LABEL[c.page_type as PageType]}</span>}
                    </div>
                  </td>
                  <td>
                    {c.candidate > 0 && (
                      <form action={approveCluster} className="inline-form">
                        <input type="hidden" name="projectId" value={pid} />
                        <input type="hidden" name="clusterId" value={c.id} />
                        <SubmitButton className="btn sm">Duyệt cả cụm</SubmitButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AddPanel({ pid, dfs, google }: { pid: number; dfs: boolean; google: boolean }) {
  return (
    <div className="grid grid-2">
      <Card title="Nhập tay">
        <form action={addKeywords}>
          <input type="hidden" name="projectId" value={pid} />
          <div className="field">
            <label>Mỗi dòng một từ khóa</label>
            <textarea name="keywords" rows={8} placeholder={"thành lập công ty\ndịch vụ thành lập công ty\nthủ tục thành lập công ty có vốn nước ngoài"} />
            <div className="help">5 đến 20 từ khóa gốc là đủ để mở rộng.</div>
          </div>
          <div className="field row"><input type="checkbox" name="approve" id="ap1" style={{ width: "auto" }} /><label htmlFor="ap1" style={{ margin: 0 }}>Duyệt luôn (đưa vào đo thứ hạng)</label></div>
          <SubmitButton>Thêm</SubmitButton>
        </form>
      </Card>
      <Card title="Nhập CSV">
        <form action={importCsv}>
          <input type="hidden" name="projectId" value={pid} />
          <div className="field">
            <label>Dán nội dung CSV hoặc chọn file</label>
            <textarea name="csv" rows={6} placeholder={"keyword,volume,target_url\nthành lập công ty,2400,https://example.com/dich-vu/thanh-lap-cong-ty"} />
            <div className="help">Cột: từ khóa, volume (không bắt buộc), URL trang đích (không bắt buộc). Chấp nhận dấu phẩy, chấm phẩy hoặc tab.</div>
          </div>
          <div className="field"><input type="file" name="file" accept=".csv,.tsv,.txt" /></div>
          <div className="field row"><input type="checkbox" name="approve" id="ap2" style={{ width: "auto" }} /><label htmlFor="ap2" style={{ margin: 0 }}>Duyệt luôn (dùng khi đã có bộ từ khóa chốt với khách, để đo baseline ngay)</label></div>
          <SubmitButton>Nhập</SubmitButton>
        </form>
      </Card>
      <Card title="Mở rộng từ khóa gốc">
        <form action={startJob}>
          <input type="hidden" name="projectId" value={pid} />
          <input type="hidden" name="type" value="keywords.expand" />
          <div className="field">
            <label>Từ khóa gốc (để trống thì dùng các từ nhập tay)</label>
            <textarea name="seeds" rows={4} />
            <div className="help">Lấy gợi ý liên quan cho từng từ gốc, từ khóa đối thủ đang xếp hạng, từ khóa site đang có thứ hạng và truy vấn Search Console.</div>
          </div>
          {dfs ? <SubmitButton>Mở rộng</SubmitButton> : <button className="btn" disabled>Cần DataForSEO</button>}
        </form>
      </Card>
      <Card title="Nhập từ Search Console">
        <p className="small muted">Lấy truy vấn có từ 20 lượt hiển thị trong 28 ngày gần nhất, đưa vào danh sách ứng viên.</p>
        <form action={startJob}>
          <input type="hidden" name="projectId" value={pid} />
          <input type="hidden" name="type" value="keywords.gsc_import" />
          {google ? <SubmitButton>Nhập truy vấn</SubmitButton> : <button className="btn" disabled>Cần service account và Search Console property</button>}
        </form>
      </Card>
    </div>
  );
}
