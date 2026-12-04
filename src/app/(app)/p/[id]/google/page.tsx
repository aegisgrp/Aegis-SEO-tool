import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { features } from "@/lib/env";
import { serviceAccountEmail } from "@/lib/connectors/google";
import { fetchUrl } from "@/lib/connectors/http";
import {
  siteHost,
  listGscSites,
  matchGsc,
  listGa4Properties,
  matchGa4,
  dnsInfo,
  explainGoogleError,
  gscUsersUrl,
  enableApiUrl,
  type GscSite,
  type Ga4Property,
  ga4MeasurementIds,
} from "@/lib/google-connect";
import { SITE_KINDS, detectSiteKind, devMessage, type SiteKind, type TagCheck } from "@/lib/ga4-setup";
import { PageHead, Card, Badge, NeedsSetup } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { CopyButton } from "@/components/CopyButton";
import { useGscProperty, useGa4Property, disconnectGoogle, startVerification, cancelVerification, finishVerification, ga4Tag } from "./actions";

type Tab = "share" | "create";

function msgGsc(domain: string, email: string) {
  return `Chào anh/chị, để Aegis theo dõi và báo cáo hiệu quả SEO của website ${domain}, anh/chị giúp em cấp quyền XEM dữ liệu Google Search Console nhé. Quyền này chỉ để đọc số liệu, không sửa được gì trên website.

Cách làm (khoảng 1 phút):
1. Mở https://search.google.com/search-console bằng tài khoản Google đang quản lý website.
2. Chọn đúng website ${domain} ở ô góc trên bên trái.
3. Bấm Cài đặt (Settings) ở menu trái → Người dùng và quyền (Users and permissions).
4. Bấm nút "Thêm người dùng" (Add user) ở góc phải.
5. Dán email: ${email}
   (đây là tài khoản kỹ thuật của hệ thống báo cáo Aegis)
6. Quyền: chọn "Bị hạn chế" (Restricted) → bấm Thêm.

Lưu ý: chỉ tài khoản có quyền Chủ sở hữu (Owner) mới thấy nút "Thêm người dùng". Xong anh/chị nhắn em một tiếng là được ạ. Cảm ơn anh/chị!`;
}

function msgGa4(domain: string, email: string) {
  return `Chào anh/chị, để Aegis đo lượt truy cập và chuyển đổi từ Google cho website ${domain}, anh/chị giúp em cấp quyền XEM Google Analytics 4 nhé (chỉ đọc số liệu):

1. Mở https://analytics.google.com bằng tài khoản Google đang quản lý Analytics, chọn đúng website ${domain}.
2. Bấm biểu tượng bánh răng "Quản trị" (Admin) ở góc dưới bên trái.
3. Ở cột Thuộc tính (Property), bấm "Quản lý quyền truy cập thuộc tính" (Property access management).
4. Bấm dấu + ở góc trên bên phải → "Thêm người dùng" (Add users).
5. Dán email: ${email}
6. Bỏ chọn "Thông báo cho người dùng mới qua email", vai trò chọn "Người xem" (Viewer) → bấm Thêm.

Xong anh/chị nhắn em là được ạ. Cảm ơn anh/chị!`;
}

function msgDns(host: string, token: string) {
  return `Chào anh/chị, nhờ anh/chị thêm giúp em một bản ghi DNS cho tên miền ${host}. Bản ghi này chỉ dùng để xác minh với Google Search Console, không ảnh hưởng website hay email.

- Loại (Type): TXT
- Tên / Host: @   (một số trang ghi là để trống hoặc ${host})
- Giá trị (Value): ${token}
- TTL: để mặc định

Giữ nguyên các bản ghi TXT đang có, chỉ thêm mới. Thêm xong anh/chị nhắn em, thường 5 đến 30 phút là có hiệu lực. Cảm ơn anh/chị!`;
}

function msgMeta(origin: string, tag: string) {
  return `Chào anh/chị, nhờ anh/chị (hoặc đội làm web) chèn giúp em đoạn mã sau vào phần <head> của trang chủ ${origin} để xác minh với Google Search Console. Đoạn mã không hiển thị và không ảnh hưởng giao diện:

${tag}

Nếu website dùng WordPress có plugin Yoast SEO hoặc Rank Math: vào phần cài đặt của plugin, mục "Webmaster Tools" / "Google verification", dán phần mã trong content="...". Xong anh/chị nhắn em ạ. Cảm ơn anh/chị!`;
}

const metaContent = (tag: string) => tag.match(/content="([^"]+)"/)?.[1] ?? tag;

export default async function GoogleConnect({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string; enable?: string; tab?: string; ga?: string; site?: string }> }) {
  const { id } = await params;
  const q = await searchParams;
  const p = await getProject(id);
  const host = siteHost(p.domain);
  const sa = serviceAccountEmail();
  const tab: Tab = q.tab === "create" ? "create" : "share";
  const [extra] = await sql`select google_verify, ga4_measurement_id, ga4_tag_check from projects where id = ${p.id}`;
  const gaNew = q.ga === "new";
  const tagCheck = extra?.ga4_tag_check as TagCheck | null;
  const verify = extra?.google_verify as { method: "DNS_TXT" | "META"; token: string; at: string } | null;

  if (!features.google || !sa) {
    return (
      <>
        <PageHead title="Kết nối Google" sub={`Search Console và GA4 cho ${host}`} />
        <NeedsSetup what="Google service account">Quản trị viên cấu hình một lần cho cả app, sau đó mọi project dùng chung.</NeedsSetup>
      </>
    );
  }

  // Dò property service account đang thấy
  const [gscRes, ga4Res] = await Promise.allSettled([listGscSites(), p.ga4_property ? Promise.resolve([] as Ga4Property[]) : listGa4Properties()]);
  const sites: GscSite[] = gscRes.status === "fulfilled" ? gscRes.value : [];
  const gscErr = gscRes.status === "rejected" ? explainGoogleError(gscRes.reason) : null;
  const ga4Props: Ga4Property[] = ga4Res.status === "fulfilled" ? ga4Res.value : [];
  const ga4Err = ga4Res.status === "rejected" ? explainGoogleError(ga4Res.reason) : null;
  const gscFound = matchGsc(sites, host);
  const gscLive = p.gsc_property ? sites.some((s) => s.siteUrl === p.gsc_property) : false;
  const ga4Found = matchGa4(ga4Props, host);
  const dns = !p.gsc_property || !gscLive ? await dnsInfo(host) : null;

  // Site đã gắn GA4 chưa (theo audit gần nhất)
  const [run] = await sql`select id, pages_crawled from crawl_runs where project_id = ${p.id} and status = 'done' order by id desc limit 1`;
  const [miss] = run
    ? await sql`select count(*)::int n, (array_agg(details))[1] d from issues where run_id = ${run.id} and check_id = 'analytics_missing'`
    : [null];
  const noTag = run && miss && miss.n > 0 && miss.n >= Number(run.pages_crawled) * 0.5;
  const otherTools: string[] = miss?.d?.other_tools ?? [];

  // Trạng thái bản ghi xác minh đang chờ
  let verifyLive: boolean | null = null;
  if (verify?.method === "DNS_TXT" && dns) verifyLive = dns.googleTxt.includes(verify.token);
  if (verify?.method === "META") {
    const r = await fetchUrl(p.domain, { maxBytes: 300000, timeoutMs: 15000 }).catch(() => null);
    verifyLive = r ? r.body.includes(metaContent(verify.token)) : false;
  }

  // Phần gắn mã: hiện ở tab tạo mới và khi đã kết nối GA4
  const showInstall = gaNew || Boolean(p.ga4_property);
  let measurementId: string = extra?.ga4_measurement_id ?? "";
  let detected: SiteKind = "other";
  if (showInstall) {
    const [ids, home] = await Promise.all([
      p.ga4_property ? ga4MeasurementIds(p.ga4_property).catch(() => [] as string[]) : Promise.resolve(ga4Found?.measurementIds ?? []),
      fetchUrl(p.domain, { maxBytes: 600000, timeoutMs: 15000 }).catch(() => null),
    ]);
    measurementId = measurementId || ids[0] || "";
    if (home) detected = detectSiteKind(home.body);
  }
  const siteKind: SiteKind = SITE_KINDS.some((k) => k.id === q.site) ? (q.site as SiteKind) : detected;
  const tagOk = tagCheck?.status === "ok";

  const hidden = <input type="hidden" name="pid" value={p.id} />;

  return (
    <>
      <PageHead
        title="Kết nối Google"
        sub={`Search Console và GA4 cho ${host}`}
        actions={<Link className="btn" href={`/p/${p.id}/google?${new URLSearchParams({ ...(tab === "create" ? { tab } : {}), ...(gaNew ? { ga: "new" } : {}) })}`}>Kiểm tra lại</Link>}
      />
      {q.ok && <div className="notice good mb">{q.ok}</div>}
      {q.err && (
        <div className="notice bad mb">
          {q.err}
          {q.enable && (
            <>
              {" "}Quản trị viên bật API tại <a href={q.enable} target="_blank" rel="noreferrer">đây</a> (một lần cho cả app), chờ 1 đến 2 phút rồi thử lại.
            </>
          )}
        </div>
      )}

      <div className="grid grid-2 mb">
        <div className="card">
          <div className="row between"><strong>Search Console</strong>{p.gsc_property && gscLive ? <Badge tone="good">Đã kết nối</Badge> : p.gsc_property ? <Badge tone="bad">Mất quyền</Badge> : <Badge tone="warn">Chưa kết nối</Badge>}</div>
          <p className="small faint">Lượt hiển thị, lượt nhấp, truy vấn, tình trạng index. Nguồn dữ liệu quan trọng nhất.</p>
        </div>
        <div className="card">
          <div className="row between"><strong>Google Analytics 4</strong>{p.ga4_property ? <Badge tone="good">Đã kết nối</Badge> : noTag && !tagOk ? <Badge tone="bad">Site chưa gắn GA4</Badge> : <Badge tone="warn">Chưa kết nối</Badge>}</div>
          <p className="small faint">Lượt truy cập tự nhiên và chuyển đổi (form, gọi điện).</p>
        </div>
      </div>

      {/* ---------------- Search Console ---------------- */}
      <Card title="1. Search Console">
        {gscErr && <div className="notice bad mb">Không đọc được danh sách Search Console: {gscErr.message}</div>}

        {p.gsc_property && gscLive && (
          <div className="stack">
            <div className="notice good">Đang lấy dữ liệu từ <code>{p.gsc_property}</code>. App tự đồng bộ mỗi ngày.</div>
            <form action={disconnectGoogle} className="row">{hidden}<input type="hidden" name="which" value="gsc" /><SubmitButton className="btn sm danger" confirm="Bỏ kết nối Search Console của project này?">Bỏ kết nối</SubmitButton></form>
          </div>
        )}

        {p.gsc_property && !gscLive && !gscErr && (
          <div className="notice bad mb">
            Đã lưu <code>{p.gsc_property}</code> nhưng app không còn quyền đọc. Có thể khách đã gỡ quyền hoặc property bị nhập sai. Làm lại theo cách 1 hoặc cách 2 bên dưới.
          </div>
        )}

        {(!p.gsc_property || !gscLive) && gscFound && gscFound.siteUrl !== p.gsc_property && (
          <form action={useGscProperty} className="notice good row between mb">
            {hidden}<input type="hidden" name="property" value={gscFound.siteUrl} />
            <span>App đã có quyền vào <code>{gscFound.siteUrl}</code>. Bấm để kết nối.</span>
            <SubmitButton pendingText="Đang kết nối...">Kết nối ngay</SubmitButton>
          </form>
        )}

        {(!p.gsc_property || !gscLive) && !gscFound && (
          <>
            {dns && (
              <div className="notice mb">
                {dns.googleTxt.length > 0 ? (
                  <>Tên miền này <strong>đã có {dns.googleTxt.length} bản ghi xác minh Google</strong>, nên gần như chắc chắn đã có người tạo Search Console. Thử cách 1 trước: hỏi khách hoặc đơn vị làm web cũ ai đang giữ tài khoản. Nếu không ai nhận, dùng cách 2.</>
                ) : (
                  <>Tên miền chưa có bản ghi xác minh Google trên DNS. Khách có thể chưa từng dùng Search Console, nên cách 2 thường nhanh hơn.</>
                )}
              </div>
            )}
            <div className="tabs">
              <Link href={`/p/${p.id}/google`} className={tab === "share" ? "active" : ""}>Cách 1: khách đã có Search Console</Link>
              <Link href={`/p/${p.id}/google?tab=create`} className={tab === "create" ? "active" : ""}>Cách 2: app tự tạo Search Console</Link>
            </div>

            {tab === "share" && (
              <ol className="steps">
                <li>
                  <strong>Gửi tin nhắn này cho khách</strong> (Zalo hoặc email), gửi cho người đang quản lý website.
                  <pre className="msg">{msgGsc(host, sa)}</pre>
                  <CopyButton text={msgGsc(host, sa)} label="Sao chép tin nhắn" className="btn primary sm" />
                </li>
                <li>
                  <strong>Khi khách báo xong, bấm "Kiểm tra lại"</strong> ở góc trên. App tự tìm đúng property và hiện nút "Kết nối ngay".
                </li>
                <li className="faint small">
                  Nếu chính bạn đang có quyền Chủ sở hữu: mở <a href={gscUsersUrl(`sc-domain:${host}`)} target="_blank" rel="noreferrer">trang Người dùng của {host}</a> → Thêm người dùng → dán email <code>{sa}</code> <CopyButton text={sa} label="Chép email" /> → quyền Bị hạn chế.
                </li>
              </ol>
            )}

            {tab === "create" && (
              <div className="stack">
                <p className="small">
                  App xác minh quyền sở hữu tên miền với Google rồi tự tạo Search Console. Cách này không ảnh hưởng website, email hay Search Console cũ (nếu có). Dữ liệu cũ của Google vẫn hiện ra sau khi tạo.
                </p>
                {!verify && (
                  <form action={startVerification} className="stack">
                    {hidden}
                    <label className="choice">
                      <input type="radio" name="method" value="DNS_TXT" defaultChecked />
                      <span><strong>Thêm bản ghi DNS</strong> (khuyên dùng): cần người quản lý tên miền thêm một dòng TXT. Theo dõi được mọi phiên bản của site (www, không www, http, https).</span>
                    </label>
                    <label className="choice">
                      <input type="radio" name="method" value="META" />
                      <span><strong>Chèn thẻ meta vào trang chủ</strong>: cần người quản trị website (WordPress có Yoast hoặc Rank Math làm được trong 1 phút). Chỉ theo dõi {new URL(p.domain).origin}/.</span>
                    </label>
                    <div><SubmitButton pendingText="Đang xin mã...">Lấy mã xác minh</SubmitButton></div>
                  </form>
                )}

                {verify?.method === "DNS_TXT" && dns && (
                  <ol className="steps">
                    <li>
                      <strong>Gửi yêu cầu thêm bản ghi DNS</strong> cho người quản lý tên miền (khách, đội IT hoặc nơi mua tên miền).
                      <table className="table compact mt">
                        <tbody>
                          <tr><td>Loại</td><td><code>TXT</code></td><td></td></tr>
                          <tr><td>Tên / Host</td><td><code>@</code></td><td></td></tr>
                          <tr><td>Giá trị</td><td><code className="wrap">{verify.token}</code></td><td><CopyButton text={verify.token} /></td></tr>
                        </tbody>
                      </table>
                      <p className="small faint">
                        Tên miền đang quản lý DNS tại: <strong>{dns.provider ?? "không rõ"}</strong>
                        {dns.ns.length > 0 && <> (nameserver {dns.ns.slice(0, 2).join(", ")})</>}. Người quản lý đăng nhập trang quản trị của nơi này để thêm bản ghi.
                      </p>
                      <pre className="msg">{msgDns(host, verify.token)}</pre>
                      <CopyButton text={msgDns(host, verify.token)} label="Sao chép tin nhắn" className="btn primary sm" />
                    </li>
                    <li>
                      <strong>Chờ bản ghi có hiệu lực</strong>, bấm "Kiểm tra lại" để xem:{" "}
                      {verifyLive ? <Badge tone="good">Đã thấy bản ghi trên DNS</Badge> : <Badge tone="warn">Chưa thấy bản ghi</Badge>}
                    </li>
                    <li>
                      <strong>Xác minh và tạo Search Console.</strong>
                      <VerifyForm pid={p.id} ready={Boolean(verifyLive)} />
                    </li>
                  </ol>
                )}

                {verify?.method === "META" && (
                  <ol className="steps">
                    <li>
                      <strong>Gửi đoạn mã cho người quản trị website</strong> để chèn vào trang chủ.
                      <pre>{verify.token}</pre>
                      <div className="row"><CopyButton text={verify.token} label="Chép thẻ meta" /><CopyButton text={metaContent(verify.token)} label="Chép mã (cho Yoast/Rank Math)" /></div>
                      <pre className="msg mt">{msgMeta(new URL(p.domain).origin, verify.token)}</pre>
                      <CopyButton text={msgMeta(new URL(p.domain).origin, verify.token)} label="Sao chép tin nhắn" className="btn primary sm" />
                    </li>
                    <li>
                      <strong>Bấm "Kiểm tra lại"</strong> sau khi họ báo xong:{" "}
                      {verifyLive ? <Badge tone="good">Đã thấy mã trên trang chủ</Badge> : <Badge tone="warn">Chưa thấy mã trên trang chủ</Badge>}
                    </li>
                    <li>
                      <strong>Xác minh và tạo Search Console.</strong>
                      <VerifyForm pid={p.id} ready={Boolean(verifyLive)} />
                    </li>
                  </ol>
                )}

                {verify && (
                  <form action={cancelVerification}>{hidden}<SubmitButton className="btn sm">Đổi cách xác minh</SubmitButton></form>
                )}
              </div>
            )}
          </>
        )}
      </Card>

      {/* ---------------- GA4 ---------------- */}
      <div id="ga4" />
      <Card title="2. Google Analytics 4" className="mt">
        {p.ga4_property ? (
          <div className="stack">
            <div className="notice good">Đang lấy dữ liệu từ GA4 property <code>{p.ga4_property}</code>.</div>
            <form action={disconnectGoogle}>{hidden}<input type="hidden" name="which" value="ga4" /><SubmitButton className="btn sm danger" confirm="Bỏ kết nối GA4 của project này?">Bỏ kết nối</SubmitButton></form>
          </div>
        ) : (
          <div className="stack">
            {noTag && !tagOk && (
              <div className="notice bad">
                <strong>Website chưa gắn GA4.</strong> Audit gần nhất thấy {miss.n}/{run.pages_crawled} trang không có mã GA4 hoặc Google Tag Manager
                {otherTools.length > 0 && <> (chỉ có {otherTools.join(", ")})</>}. Việc gắn GA4 đã nằm trong <Link href={`/p/${p.id}/roadmap`}>Roadmap</Link>. Khách chưa có GA4 thì chọn cách 2.
              </div>
            )}
            {ga4Err && (
              <div className="notice warn">
                App chưa tự tìm được property GA4: {ga4Err.message}
                {ga4Err.enableUrl && <> Quản trị viên bật <a href={enableApiUrl("analyticsadmin.googleapis.com")} target="_blank" rel="noreferrer">Google Analytics Admin API</a> một lần cho cả app.</>}
                {" "}Trong lúc chờ, vẫn nhập tay Property ID ở cuối mục này được.
              </div>
            )}
            {ga4Found && (
              <form action={useGa4Property} className="notice good row between">
                {hidden}<input type="hidden" name="property" value={ga4Found.propertyId} />
                <span>App đã có quyền vào GA4 <strong>{ga4Found.displayName}</strong> ({ga4Found.account}, ID {ga4Found.propertyId}). Bấm để kết nối.</span>
                <SubmitButton pendingText="Đang kết nối...">Kết nối ngay</SubmitButton>
              </form>
            )}
            <div className="tabs">
              <Link href={`/p/${p.id}/google#ga4`} className={!gaNew ? "active" : ""}>Cách 1: khách đã có GA4</Link>
              <Link href={`/p/${p.id}/google?ga=new#ga4`} className={gaNew ? "active" : ""}>Cách 2: tạo GA4 mới</Link>
            </div>
            {gaNew && <CreateSteps host={host} origin={new URL(p.domain).origin} sa={sa} name={p.name} found={Boolean(ga4Found)} />}
            {!gaNew && !ga4Found && (
              <ol className="steps">
                <li>
                  <strong>Gửi tin nhắn này cho khách</strong> (người quản lý Google Analytics).
                  <pre className="msg">{msgGa4(host, sa)}</pre>
                  <CopyButton text={msgGa4(host, sa)} label="Sao chép tin nhắn" className="btn primary sm" />
                </li>
                <li><strong>Khi khách báo xong, bấm "Kiểm tra lại".</strong> App tự tìm property có web stream trùng tên miền {host}.</li>
              </ol>
            )}
            {!ga4Found && ga4Props.length > 0 && (
              <details>
                <summary className="small">App đang thấy {ga4Props.length} property GA4 khác, không khớp tên miền. Chọn tay nếu đúng.</summary>
                <form action={useGa4Property} className="row mt">
                  {hidden}
                  <select name="property">{ga4Props.map((g) => <option key={g.propertyId} value={g.propertyId}>{g.displayName} · {g.account} · {g.hosts.join(", ") || "không có web stream"}</option>)}</select>
                  <SubmitButton className="btn sm">Dùng property này</SubmitButton>
                </form>
              </details>
            )}
            <details>
              <summary className="small faint">Nhập tay Property ID</summary>
              <form action={useGa4Property} className="row mt">
                {hidden}
                <input name="property" placeholder="Ví dụ 412345678" inputMode="numeric" />
                <SubmitButton className="btn sm">Lưu</SubmitButton>
              </form>
              <p className="small faint">Property ID là dãy số trong GA4 → Quản trị → Chi tiết thuộc tính.</p>
            </details>
          </div>
        )}
      </Card>

      {showInstall && (
        <Card title="3. Gắn mã GA4 lên website" className="mt" actions={tagOk ? <Badge tone="good">Mã đang hoạt động</Badge> : undefined}>
          <ol className="steps">
            <li>
              <strong>Measurement ID</strong> (dạng G-XXXXXXXXXX).{" "}
              <span className="small faint">App tự điền khi đã được cấp quyền vào GA4. Chưa có thì chép ở GA4 → Quản trị → Luồng dữ liệu → Web.</span>
              <form action={ga4Tag} className="row mt">
                {hidden}<input type="hidden" name="site" value={siteKind} />
                <input name="measurement_id" defaultValue={measurementId} placeholder="G-XXXXXXXXXX" style={{ width: 220 }} />
                <button className="btn sm" type="submit" name="intent" value="save">Lưu mã</button>
              </form>
            </li>
            <li>
              <strong>Gửi hướng dẫn cho người làm web.</strong>{" "}
              <span className="small faint">App đoán website thuộc loại: {SITE_KINDS.find((k) => k.id === detected)!.label}. Sai thì chọn lại.</span>
              <div className="row mt">
                {SITE_KINDS.map((k) => (
                  <Link key={k.id} href={`/p/${p.id}/google?ga=new&site=${k.id}#ga4`} className={`btn sm ${k.id === siteKind ? "primary" : ""}`}>{k.label}</Link>
                ))}
              </div>
              {measurementId ? (
                <>
                  <pre className="msg">{devMessage(siteKind, host, measurementId)}</pre>
                  <CopyButton text={devMessage(siteKind, host, measurementId)} label="Sao chép tin nhắn" className="btn primary sm" />
                </>
              ) : (
                <p className="small faint mt">Điền Measurement ID ở bước 1 để app soạn tin nhắn.</p>
              )}
            </li>
            <li>
              <strong>Họ báo xong thì bấm kiểm tra.</strong>{" "}
              <span className="small faint">App mở website bằng trình duyệt thật, mất khoảng 15 giây. Lượt thử này không tính vào số liệu GA4.</span>
              <form action={ga4Tag} className="mt">
                {hidden}<input type="hidden" name="site" value={siteKind} /><input type="hidden" name="measurement_id" value={measurementId} /><input type="hidden" name="intent" value="check" />
                <SubmitButton pendingText="Đang mở website...">Kiểm tra mã trên website</SubmitButton>
              </form>
              {tagCheck && <CheckResultBox c={tagCheck} />}
            </li>
            <li>
              <strong>Chạy lại audit</strong> ở trang <Link href={`/p/${p.id}`}>Tổng quan</Link> để Roadmap tự đóng việc đã xong. Vài ngày sau, vào GA4 đánh dấu sự kiện gửi form hoặc bấm gọi là <strong>Key event</strong> để app đếm chuyển đổi.
            </li>
          </ol>
        </Card>
      )}

      <details className="mt small faint">
        <summary>Email kỹ thuật của app</summary>
        <p><code>{sa}</code> <CopyButton text={sa} label="Chép" /> Đây là tài khoản dịch vụ Google của Aegis, chỉ đọc số liệu, dùng chung cho mọi khách.</p>
      </details>
    </>
  );
}

function VerifyForm({ pid, ready }: { pid: number; ready: boolean }) {
  return (
    <form action={finishVerification} className="stack mt">
      <input type="hidden" name="pid" value={pid} />
      <div className="field">
        <label>Email Aegis được làm chủ sở hữu (không bắt buộc)</label>
        <input name="owners" placeholder="seo@aegisgrp.co, ten.nhanvien@gmail.com" />
        <div className="help">Những email này sẽ thấy property trong giao diện Search Console và có thể thêm người khác. Bỏ trống nếu chỉ cần dữ liệu trong app.</div>
      </div>
      <div>
        <SubmitButton pendingText="Đang xác minh với Google..." className={ready ? "btn primary" : "btn"}>Xác minh và tạo Search Console</SubmitButton>
      </div>
    </form>
  );
}

function CreateSteps({ host, origin, sa, name, found }: { host: string; origin: string; sa: string; name: string; found: boolean }) {
  return (
    <ol className="steps">
      <li>
        <strong>Đăng nhập tài khoản chung của Aegis</strong> (mở cửa sổ ẩn danh để không nhầm Gmail cá nhân), vào{" "}
        <a href="https://analytics.google.com" target="_blank" rel="noreferrer">analytics.google.com</a>.
        <div className="small faint">Lần đầu bấm "Start measuring". Đã có tài khoản thì vào Admin → Create → Account. Mỗi khách một Account riêng.</div>
      </li>
      <li>
        <strong>Điền theo bảng này</strong>, chấp nhận điều khoản của Google.
        <table className="compact mt">
          <tbody>
            <tr><td>Account name</td><td><code>{name.replace(/\s*\(.*\)$/, "")}</code></td><td><CopyButton text={name.replace(/\s*\(.*\)$/, "")} /></td></tr>
            <tr><td>Property name</td><td><code>{host}</code></td><td><CopyButton text={host} /></td></tr>
            <tr><td>Time zone / Currency</td><td>Vietnam / Vietnamese Dong</td><td></td></tr>
            <tr><td>Business objectives</td><td>Generate leads</td><td></td></tr>
            <tr><td>Platform</td><td>Web, giữ Enhanced measurement bật</td><td></td></tr>
            <tr><td>Website URL</td><td><code>{origin}</code></td><td><CopyButton text={origin} /></td></tr>
            <tr><td>Stream name</td><td>Website</td><td></td></tr>
          </tbody>
        </table>
      </li>
      <li>
        <strong>Cho khách làm chủ:</strong> Admin → Account access management → dấu + → thêm email Google của khách, vai trò <strong>Administrator</strong>.
      </li>
      <li>
        <strong>Cho app quyền đọc:</strong> Admin → Property access management → dấu + → dán email dưới, bỏ chọn gửi email thông báo, vai trò <strong>Viewer</strong>.
        <div className="row mt"><code className="wrap">{sa}</code><CopyButton text={sa} label="Chép email" /></div>
      </li>
      <li>
        <strong>Bấm "Kiểm tra lại"</strong> ở góc trên, rồi bấm "Kết nối ngay".{" "}
        {found ? <Badge tone="good">App đã thấy property</Badge> : <Badge tone="warn">App chưa thấy property</Badge>}
      </li>
    </ol>
  );
}

function CheckResultBox({ c }: { c: TagCheck }) {
  const when = new Date(c.at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const view: Record<TagCheck["status"], { tone: string; text: string }> = {
    ok: { tone: "good", text: `Mã ${c.expected ?? c.sentIds[0]} đang gửi dữ liệu. Đã gắn đúng.` },
    wrong_id: { tone: "bad", text: `Website đang gửi dữ liệu cho mã khác: ${c.sentIds.join(", ")}, không phải ${c.expected}. Hỏi người làm web, hoặc khách đã có GA4 cũ.` },
    code_only: { tone: "warn", text: "Thấy mã trong trang nhưng chưa gửi dữ liệu. Thường do chờ khách bấm đồng ý cookie, hoặc mã gắn sai chỗ." },
    missing: { tone: "bad", text: c.gtm.length ? `Chưa thấy GA4. Website có Tag Manager ${c.gtm.join(", ")} nhưng container chưa gửi GA4: kiểm tra đã bấm Publish chưa.` : "Chưa thấy GA4 trên trang chủ. Người làm web có thể chưa đưa bản mới lên." },
    error: { tone: "bad", text: `Không kiểm tra được: ${c.error}` },
  };
  return (
    <div className={`notice ${view[c.status].tone} mt`}>
      {view[c.status].text}
      {c.status === "ok" && c.pageViews > 1 && <div><strong>Cảnh báo:</strong> một lần tải trang gửi {c.pageViews} lượt xem. Có thể mã bị gắn hai nơi, số liệu sẽ đếm đôi.</div>}
      {c.status === "ok" && c.sentIds.length > 1 && <div className="small">Trang còn gửi cho mã khác: {c.sentIds.filter((x) => x !== (c.expected ?? c.sentIds[0])).join(", ")}.</div>}
      <div className="small faint">Kiểm tra lúc {when}</div>
    </div>
  );
}
