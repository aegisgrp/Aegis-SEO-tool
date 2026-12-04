import Link from "next/link";
import { CHECK_MAP, titlePixelWidth } from "@/lib/checks/registry";
import { GROUPS } from "@/lib/checks/types";
import { checkSingleUrl, redirectChain, robotsTest, sitemapCheck, keywordDensity, pageSpeedOne, schemaInspect, schemaTemplate } from "@/lib/toolbox";
import { fetchUrl } from "@/lib/connectors/http";
import { PageHead, Card, Badge, SeverityBadge, fmtNum, shortUrl } from "@/components/ui";

const TOOLS = [
  { id: "page", label: "Kiểm 1 URL" },
  { id: "serp", label: "Xem trước SERP" },
  { id: "schema", label: "Schema" },
  { id: "robots", label: "robots.txt" },
  { id: "sitemap", label: "Sitemap" },
  { id: "redirect", label: "Chuỗi redirect" },
  { id: "hreflang", label: "Hreflang" },
  { id: "density", label: "Mật độ từ khóa" },
  { id: "speed", label: "Tốc độ 1 URL" },
];

type SP = Record<string, string | undefined>;

export default async function Toolbox({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tool = sp.tool ?? "page";
  return (
    <>
      <PageHead title="Toolbox" sub="Công cụ lẻ để xử lý nhanh từng việc. Kiểm 1 URL dùng chung bộ check với Site Audit." />
      <div className="tabs">
        {TOOLS.map((t) => (
          <Link key={t.id} href={`/toolbox?tool=${t.id}`} className={tool === t.id ? "active" : ""}>{t.label}</Link>
        ))}
      </div>
      {tool === "page" && <PageTool sp={sp} />}
      {tool === "serp" && <SerpTool sp={sp} />}
      {tool === "schema" && <SchemaTool sp={sp} />}
      {tool === "robots" && <RobotsTool sp={sp} />}
      {tool === "sitemap" && <SitemapTool sp={sp} />}
      {tool === "redirect" && <RedirectTool sp={sp} />}
      {tool === "hreflang" && <HreflangTool sp={sp} />}
      {tool === "density" && <DensityTool sp={sp} />}
      {tool === "speed" && <SpeedTool sp={sp} />}
    </>
  );
}

function UrlForm({ tool, sp, placeholder = "https://example.com/trang", extra }: { tool: string; sp: SP; placeholder?: string; extra?: React.ReactNode }) {
  return (
    <form className="row mb">
      <input type="hidden" name="tool" value={tool} />
      <input name="url" defaultValue={sp.url} placeholder={placeholder} required style={{ maxWidth: 520 }} />
      {extra}
      <button className="btn primary">Kiểm tra</button>
    </form>
  );
}

async function PageTool({ sp }: { sp: SP }) {
  const r = sp.url ? await checkSingleUrl(sp.url) : null;
  return (
    <Card>
      <UrlForm tool="page" sp={sp} />
      {r && (
        <>
          <div className="grid grid-4 mb">
            <div><div className="small muted">Mã trạng thái</div><strong>{r.fetch.status || r.fetch.error}</strong></div>
            <div><div className="small muted">Thời gian tải HTML</div><strong>{fmtNum(r.fetch.ms)} ms</strong></div>
            <div><div className="small muted">Loại trang</div><strong>{r.pageType}</strong></div>
            <div><div className="small muted">Check đã chạy</div><strong>{r.checked}</strong></div>
          </div>
          {r.data && (
            <table className="mb">
              <tbody>
                <tr><td className="muted" style={{ width: 180 }}>Title</td><td>{r.data.title ?? "–"} <span className="faint small">({r.data.title?.length ?? 0} ký tự, ~{titlePixelWidth(r.data.title ?? "")}px)</span></td></tr>
                <tr><td className="muted">Meta description</td><td>{r.data.metaDescription ?? "–"} <span className="faint small">({r.data.metaDescription?.length ?? 0} ký tự)</span></td></tr>
                <tr><td className="muted">H1</td><td>{r.data.h1.join(" | ") || "–"}</td></tr>
                <tr><td className="muted">Canonical</td><td>{r.data.canonicals.join(", ") || "–"}</td></tr>
                <tr><td className="muted">Robots</td><td>{[r.data.metaRobots, r.fetch.headers["x-robots-tag"]].filter(Boolean).join(", ") || "index, follow (mặc định)"}</td></tr>
                <tr><td className="muted">Số từ</td><td>{fmtNum(r.data.wordCount)}</td></tr>
                <tr><td className="muted">Schema</td><td>{r.data.schemaTypes.join(", ") || "–"}</td></tr>
                <tr><td className="muted">Link nội bộ / ngoài</td><td>{r.data.links.filter((l) => l.internal).length} / {r.data.links.filter((l) => !l.internal).length}</td></tr>
                <tr><td className="muted">Đo lường</td><td>{[r.data.analytics.ga4 && "GA4", r.data.analytics.gtm && "GTM", ...r.data.analytics.others].filter(Boolean).join(", ") || "Không thấy"}</td></tr>
                <tr><td className="muted">Liên hệ</td><td>{[r.data.hasForm && "form", ...r.data.contactLinks].filter(Boolean).join(", ") || "–"}</td></tr>
              </tbody>
            </table>
          )}
          <h3>Vấn đề ({r.issues.length})</h3>
          {r.issues.length === 0 ? <p className="muted">Không phát hiện vấn đề cấp trang.</p> : (
            <table>
              <thead><tr><th>Mức</th><th>Vấn đề</th><th>Nhóm</th><th>Chi tiết</th><th>Cách sửa</th></tr></thead>
              <tbody>
                {r.issues.map((i) => {
                  const c = CHECK_MAP.get(i.check_id)!;
                  return (
                    <tr key={i.check_id}>
                      <td><SeverityBadge severity={c.severity} /></td>
                      <td>{c.title}</td>
                      <td className="small muted">{GROUPS[c.group].label}</td>
                      <td className="small"><code>{JSON.stringify(i.details).slice(0, 200)}</code></td>
                      <td className="small">{c.fix}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </Card>
  );
}

function SerpTool({ sp }: { sp: SP }) {
  const title = sp.title ?? "";
  const desc = sp.desc ?? "";
  const url = sp.url ?? "https://example.com/dich-vu";
  const w = titlePixelWidth(title);
  return (
    <Card>
      <form>
        <input type="hidden" name="tool" value="serp" />
        <div className="field"><label>Title</label><input name="title" defaultValue={title} /></div>
        <div className="field"><label>Meta description</label><textarea name="desc" defaultValue={desc} /></div>
        <div className="field"><label>URL</label><input name="url" defaultValue={url} /></div>
        <button className="btn primary">Xem trước</button>
      </form>
      {(title || desc) && (
        <div className="mt" style={{ maxWidth: 600, fontFamily: "Arial, sans-serif" }}>
          <div className="small" style={{ color: "#202124" }}>{shortUrl(url) === "/" ? url : `${new URL(url).host} › ${shortUrl(url).split("/").filter(Boolean).join(" › ")}`}</div>
          <div style={{ color: "#1a0dab", fontSize: 20, lineHeight: 1.3, overflow: "hidden", whiteSpace: "nowrap", maxWidth: 580, textOverflow: "ellipsis" }}>{title}</div>
          <div style={{ color: "#4d5156", fontSize: 14, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{desc}</div>
          <p className="small mt">
            Title: {title.length} ký tự, khoảng {w}px {w > 580 ? <Badge tone="bad">bị cắt</Badge> : <Badge tone="good">vừa</Badge>} · Mô tả: {desc.length} ký tự {desc.length > 160 ? <Badge tone="warn">dài</Badge> : desc.length < 70 ? <Badge tone="warn">ngắn</Badge> : <Badge tone="good">vừa</Badge>}
          </p>
        </div>
      )}
    </Card>
  );
}

async function SchemaTool({ sp }: { sp: SP }) {
  const res = sp.url ? await schemaInspect(sp.url) : null;
  const kind = sp.kind ?? "";
  const tpl = kind ? schemaTemplate(kind, { ...(sp as Record<string, string>), url: sp.url2 ?? "", crumbs: sp.faq ?? "" }) : null;
  return (
    <div className="grid grid-2">
      <Card title="Kiểm schema">
        <form className="mb">
          <input type="hidden" name="tool" value="schema" />
          <div className="field"><label>URL trang hoặc dán JSON-LD</label><textarea name="url" defaultValue={sp.url} /></div>
          <button className="btn primary">Kiểm tra</button>
        </form>
        {res && (res.length === 0 ? <p className="muted">Không tìm thấy JSON-LD.</p> : res.map((b, i) => (
          <div key={i} className="mb">
            {b.ok ? b.items.map((it, k) => (
              <div key={k}>{it.type} {it.missing.length ? <Badge tone="warn">thiếu {it.missing.join(", ")}</Badge> : <Badge tone="good">đủ trường chính</Badge>}</div>
            )) : <Badge tone="bad">Lỗi cú pháp: {b.error}</Badge>}
          </div>
        )))}
        <p className="small faint">Kiểm cuối cùng bằng Rich Results Test của Google trước khi đăng.</p>
      </Card>
      <Card title="Tạo schema">
        <form>
          <input type="hidden" name="tool" value="schema" />
          <div className="field"><label>Loại</label>
            <select name="kind" defaultValue={kind || "LegalService"}>
              <option value="Organization">Organization</option><option value="LegalService">LegalService</option><option value="LocalBusiness">LocalBusiness</option>
              <option value="Article">Article</option><option value="FAQPage">FAQPage</option><option value="BreadcrumbList">BreadcrumbList</option>
            </select>
          </div>
          <div className="grid grid-2">
            <div className="field"><label>Tên / tiêu đề</label><input name="name" defaultValue={sp.name} /></div>
            <div className="field"><label>URL</label><input name="url2" defaultValue={sp.url2} /></div>
            <div className="field"><label>Điện thoại</label><input name="phone" defaultValue={sp.phone} /></div>
            <div className="field"><label>Địa chỉ</label><input name="address" defaultValue={sp.address} /></div>
            <div className="field"><label>Thành phố</label><input name="city" defaultValue={sp.city} /></div>
            <div className="field"><label>Tác giả (Article)</label><input name="author" defaultValue={sp.author} /></div>
          </div>
          <div className="field"><label>FAQ (mỗi dòng: câu hỏi | trả lời) hoặc Breadcrumb (tên | URL)</label><textarea name="faq" defaultValue={sp.faq} /></div>
          <button className="btn primary">Tạo</button>
        </form>
        {tpl && <pre className="mt">{`<script type="application/ld+json">\n${JSON.stringify(tpl, null, 2)}\n</script>`}</pre>}
      </Card>
    </div>
  );
}

async function RobotsTool({ sp }: { sp: SP }) {
  const r = sp.site ? await robotsTest(sp.site, sp.path || "/", sp.agent || "Googlebot") : null;
  return (
    <Card>
      <form className="mb">
        <input type="hidden" name="tool" value="robots" />
        <div className="grid grid-3">
          <div className="field"><label>Domain (hoặc dán nội dung robots.txt)</label><textarea name="site" defaultValue={sp.site} style={{ minHeight: 40 }} /></div>
          <div className="field"><label>Đường dẫn cần thử</label><input name="path" defaultValue={sp.path ?? "/"} /></div>
          <div className="field"><label>User-agent</label><input name="agent" defaultValue={sp.agent ?? "Googlebot"} /></div>
        </div>
        <button className="btn primary">Kiểm tra</button>
      </form>
      {r && (
        <div className="grid grid-2">
          <div>
            {!r.found && <div className="notice warn mb">Không tìm thấy robots.txt.</div>}
            <table><tbody>{r.verdicts.map((v) => <tr key={v.agent}><td>{v.agent}</td><td>{v.allowed ? <Badge tone="good">Được phép</Badge> : <Badge tone="bad">Bị chặn</Badge>}</td></tr>)}</tbody></table>
            <p className="small mt">Sitemap khai báo: {r.sitemaps.join(", ") || "không có"}</p>
          </div>
          <pre>{r.raw || "(trống)"}</pre>
        </div>
      )}
    </Card>
  );
}

async function SitemapTool({ sp }: { sp: SP }) {
  const r = sp.url ? await sitemapCheck(sp.url) : null;
  return (
    <Card>
      <UrlForm tool="sitemap" sp={sp} placeholder="https://example.com/sitemap.xml" />
      {r && (
        <>
          <p>{r.sm.found ? `Đọc được ${r.sm.urls.length} URL từ ${r.sm.sources.length} sitemap.` : "Không đọc được sitemap."}</p>
          <table className="mb"><tbody>{r.sm.sources.map((s) => <tr key={s.url}><td className="small">{s.url}</td><td>{s.status}</td><td className="num">{s.urls} URL</td><td className="small faint">{s.error}</td></tr>)}</tbody></table>
          <h3>Kiểm mẫu 25 URL đầu</h3>
          <table><tbody>{r.statuses.map((s) => <tr key={s.url}><td className="small">{shortUrl(s.url)}</td><td>{s.status === 200 && !s.redirected ? <Badge tone="good">200</Badge> : <Badge tone="bad">{s.status}{s.redirected ? " redirect" : ""}</Badge>}</td></tr>)}</tbody></table>
        </>
      )}
    </Card>
  );
}

async function RedirectTool({ sp }: { sp: SP }) {
  const r = sp.url ? await redirectChain(sp.url) : null;
  return (
    <Card>
      <UrlForm tool="redirect" sp={sp} placeholder="http://example.com" />
      {r && (
        <>
          <ol>{r.steps.map((s, i) => <li key={i}><Badge tone={s.status >= 400 || s.status === 0 ? "bad" : s.status >= 300 ? "warn" : "good"}>{s.status || "lỗi"}</Badge> {s.url}</li>)}</ol>
          <p className="small muted">{r.steps.length - 1} bước redirect · {r.ms} ms {r.steps.length > 2 && "· Nên rút còn 1 bước."} {r.error && `· ${r.error}`}</p>
        </>
      )}
    </Card>
  );
}

async function HreflangTool({ sp }: { sp: SP }) {
  let rows: { lang: string; href: string; back: boolean | null; status: number }[] = [];
  if (sp.url) {
    const { parsePage } = await import("@/lib/crawler/parse");
    const r = await fetchUrl(sp.url);
    const d = parsePage(r.body, r.finalUrl);
    rows = await Promise.all(
      d.hreflang.map(async (h) => {
        const t = await fetchUrl(h.href);
        const back = t.status === 200 ? parsePage(t.body, t.finalUrl).hreflang.some((x) => x.href.replace(/\/$/, "") === r.finalUrl.replace(/\/$/, "")) : null;
        return { ...h, back, status: t.status };
      }),
    );
  }
  return (
    <Card>
      <UrlForm tool="hreflang" sp={sp} />
      {sp.url && (rows.length === 0 ? <p className="muted">Trang không khai báo hreflang.</p> : (
        <table>
          <thead><tr><th>Mã</th><th>URL</th><th>Mã trạng thái</th><th>Link ngược về trang này</th></tr></thead>
          <tbody>{rows.map((h) => <tr key={h.lang + h.href}><td>{h.lang}</td><td className="small">{h.href}</td><td>{h.status}</td><td>{h.back === null ? "–" : h.back ? <Badge tone="good">Có</Badge> : <Badge tone="bad">Thiếu</Badge>}</td></tr>)}</tbody>
        </table>
      ))}
    </Card>
  );
}

async function DensityTool({ sp }: { sp: SP }) {
  let text = sp.text ?? "";
  if (sp.url && !text) {
    const { parsePage } = await import("@/lib/crawler/parse");
    const r = await fetchUrl(sp.url);
    text = parsePage(r.body, r.finalUrl).textSample;
  }
  const r = sp.kw && text ? keywordDensity(text, sp.kw) : null;
  return (
    <Card>
      <form className="mb">
        <input type="hidden" name="tool" value="density" />
        <div className="grid grid-2">
          <div className="field"><label>Từ khóa</label><input name="kw" defaultValue={sp.kw} required /></div>
          <div className="field"><label>URL (hoặc dán nội dung bên dưới)</label><input name="url" defaultValue={sp.url} /></div>
        </div>
        <div className="field"><label>Nội dung</label><textarea name="text" defaultValue={sp.text} /></div>
        <button className="btn primary">Tính</button>
      </form>
      {r && (
        <>
          <p>
            {r.words} từ · từ khóa xuất hiện {r.count} lần · mật độ <strong>{fmtNum(r.density, 2)}%</strong>{" "}
            {r.density < 1 ? <Badge tone="warn">dưới 1%</Badge> : r.density > 3 ? <Badge tone="warn">trên 3%, dễ bị coi là nhồi từ khóa</Badge> : <Badge tone="good">trong khoảng 1 đến 3%</Badge>}
          </p>
          <p className="small muted">Mật độ chỉ là gợi ý. Ưu tiên viết tự nhiên và phủ đủ ý.</p>
          <h3>Cụm lặp nhiều nhất</h3>
          <table><tbody>{r.top.map(([g, c]) => <tr key={g}><td>{g}</td><td className="num">{c}</td></tr>)}</tbody></table>
        </>
      )}
    </Card>
  );
}

async function SpeedTool({ sp }: { sp: SP }) {
  const r = sp.url ? await pageSpeedOne(sp.url) : null;
  return (
    <Card>
      <UrlForm tool="speed" sp={sp} />
      {r && (
        <table>
          <thead><tr><th></th><th className="num">Điểm</th><th className="num">LCP</th><th className="num">INP</th><th className="num">CLS</th><th>Nguồn</th></tr></thead>
          <tbody>
            {(["mobile", "desktop"] as const).map((k) => {
              const x = r[k];
              return x.error ? (
                <tr key={k}><td>{k}</td><td colSpan={5} className="small" style={{ color: "var(--bad)" }}>{x.error}</td></tr>
              ) : (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="num">{x.perfScore ?? "–"}</td>
                  <td className="num">{x.lcpMs ? `${fmtNum(x.lcpMs / 1000, 1)} s` : "–"}</td>
                  <td className="num">{x.inpMs ? `${x.inpMs} ms` : "–"}</td>
                  <td className="num">{x.cls != null ? fmtNum(x.cls, 2) : "–"}</td>
                  <td className="small">{x.fieldData ? "Người dùng thật (CrUX)" : "Phòng thí nghiệm"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}
