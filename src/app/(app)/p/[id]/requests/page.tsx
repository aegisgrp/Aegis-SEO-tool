import Link from "next/link";
import { sql } from "@/lib/db";
import { getProject } from "@/lib/projects";
import { getAgency } from "@/lib/settings";
import { serviceAccountEmail } from "@/lib/connectors/google";
import { siteHost } from "@/lib/google-connect";
import { REQUESTS, REQUEST_GROUPS, requestMessage, combinedMessage, type RequestCtx, type RequestGroup } from "@/lib/client-requests";
import { loadRequestStates } from "@/lib/next-steps";
import { PageHead, Card, Badge, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { CopyButton } from "@/components/CopyButton";
import { setRequestStatus } from "./actions";

const LABEL: Record<string, [string, "good" | "warn" | "info" | undefined]> = {
  todo: ["Chưa gửi", "warn"],
  sent: ["Đã gửi, chờ khách", "info"],
  received: ["Đã có", "good"],
  skipped: ["Không cần", undefined],
};

export default async function Requests({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProject(id);
  const agency = await getAgency();
  const profiles = await sql`select platform, url from social_profiles where project_id = ${p.id} and status = 'confirmed' and not is_competitor order by platform`.catch(() => []);
  const ctx: RequestCtx = {
    brand: p.brand_name || p.name.replace(/\s*\(.*\)$/, ""),
    host: siteHost(p.domain),
    agency,
    saEmail: serviceAccountEmail() || "[email kỹ thuật của hệ thống, xem trang Kết nối dữ liệu]",
    profiles: profiles.map((x) => ({ platform: x.platform as string, url: x.url as string })),
  };
  const states = await loadRequestStates(p);
  const todo = REQUESTS.filter((r) => states.get(r.id)!.status === "todo");
  const missing = [!agency.access_email && !agency.email && "email nhận quyền", !agency.social_account && "tài khoản Facebook/LinkedIn nhận quyền"].filter(Boolean);

  return (
    <>
      <PageHead title="Cần từ khách hàng" sub="Mọi thứ cần khách cung cấp. Mỗi mục có sẵn tin nhắn hướng dẫn, chỉ cần sao chép và gửi qua Zalo hoặc email." />
      {missing.length > 0 && (
        <div className="notice warn mb">
          Tin nhắn mẫu đang thiếu {missing.join(" và ")}. <Link href="/agency">Điền ở trang Thông tin agency</Link> để tin nhắn đầy đủ.
        </div>
      )}
      <Card title={todo.length ? `Gửi một lần cho gọn: còn ${todo.length} mục chưa gửi` : "Đã gửi hết các yêu cầu"} className="mb">
        {todo.length > 0 ? (
          <>
            <p className="small muted">Tin nhắn dưới đây gộp tất cả mục "Chưa gửi". Mục nào không cần cho khách này thì bấm "Không cần" ở bên dưới, tin nhắn sẽ tự bỏ mục đó.</p>
            <details>
              <summary className="small">Xem tin nhắn gộp ({todo.map((t) => t.title).join("; ")})</summary>
              <pre className="msg mt">{combinedMessage(todo, ctx)}</pre>
            </details>
            <div className="row mt">
              <CopyButton text={combinedMessage(todo, ctx)} label="Sao chép tin nhắn gộp" className="btn primary" />
              <form action={setRequestStatus} className="inline-form">
                <input type="hidden" name="pid" value={p.id} />
                <input type="hidden" name="status" value="sent" />
                {todo.map((t) => <input key={t.id} type="hidden" name="kind" value={t.id} />)}
                <SubmitButton className="btn">Đánh dấu tất cả là đã gửi</SubmitButton>
              </form>
            </div>
          </>
        ) : (
          <p className="faint">Khi khách phản hồi, bấm "Đã nhận" ở từng mục.</p>
        )}
      </Card>

      {(Object.keys(REQUEST_GROUPS) as RequestGroup[]).map((g) => (
        <Card key={g} title={REQUEST_GROUPS[g]} className="mb">
          <div className="req-list">
            {REQUESTS.filter((r) => r.group === g).map((r) => {
              const st = states.get(r.id)!;
              const [label, tone] = LABEL[st.status];
              const msg = requestMessage(r, ctx);
              return (
                <div key={r.id} className="req">
                  <div className="row between">
                    <strong>{r.title}</strong>
                    <span className="row">
                      {st.auto ? <Badge tone="good">Đã có (tool tự nhận)</Badge> : <Badge tone={tone}>{label}</Badge>}
                      {st.updated_at && !st.auto && <span className="small faint">{fmtDate(st.updated_at)}</span>}
                    </span>
                  </div>
                  <div className="small muted">{r.why}</div>
                  {!st.auto && (
                    <>
                      <details>
                        <summary className="small">Xem tin nhắn mẫu</summary>
                        <pre className="msg mt">{msg}</pre>
                      </details>
                      <div className="row mt-s">
                        <CopyButton text={msg} label="Sao chép tin nhắn" className="btn sm primary" />
                        {r.tool && <Link className="btn sm" href={r.tool.href(p.id)}>{r.tool.label}</Link>}
                        {(["sent", "received", "skipped", "todo"] as const).filter((s) => s !== st.status).map((s) => (
                          <form key={s} action={setRequestStatus} className="inline-form">
                            <input type="hidden" name="pid" value={p.id} />
                            <input type="hidden" name="kind" value={r.id} />
                            <input type="hidden" name="status" value={s} />
                            <SubmitButton className="btn sm">{s === "sent" ? "Đã gửi" : s === "received" ? "Đã nhận" : s === "skipped" ? "Không cần" : "Đặt lại"}</SubmitButton>
                          </form>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      ))}
    </>
  );
}
