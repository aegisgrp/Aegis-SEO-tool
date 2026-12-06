import { sql, num } from "@/lib/db";
import { env } from "@/lib/env";
import { me } from "@/lib/users";
import { canStoreSecrets } from "@/lib/secrets";
import { PageHead, Card, Badge, fmtDate, fmtNum, fmtUsd } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { AI_TASKS, CONNECTIONS, CONN_IDS, MODELS, routeLabel, routeValue, type ConnId, type Route } from "@/lib/ai/catalog";
import { loadConfig, planRoutes, statuses, type AiConfig, type ConnStatus } from "@/lib/ai/config";
import { codexLoginState } from "@/lib/ai/codex-login";
import { claimOwner, codexLoginCancel, codexLoginStart, codexLogoutAction, removeSecret, saveRoutes, saveSecret, testConn } from "./actions";

export const dynamic = "force-dynamic";

const SOURCE: Record<string, string> = { app: "lưu trong app", env: "đặt trong file .env", cli: "đăng nhập sẵn trên máy này" };

function State({ s, cfg }: { s: ConnStatus; cfg: AiConfig }) {
  const t = cfg.tests[s.id];
  return (
    <div className="small">
      {s.connected ? <Badge tone="good">Đã kết nối</Badge> : <Badge tone="warn">Chưa kết nối</Badge>}
      {s.connected && s.source && <span className="faint"> {SOURCE[s.source]}{s.hint ? `, khóa ${s.hint}` : ""}</span>}
      {t && (
        <div className={t.ok ? "faint mt-s" : "mt-s"} style={t.ok ? undefined : { color: "var(--bad, #b42318)" }}>
          Gọi thử {fmtDate(t.at, true)}: {t.msg}
        </div>
      )}
    </div>
  );
}

function TestButton({ conn }: { conn: ConnId }) {
  return (
    <form action={testConn}>
      <input type="hidden" name="conn" value={conn} />
      <SubmitButton className="btn sm" pendingText="Đang gọi thử...">Kiểm tra</SubmitButton>
    </form>
  );
}

function RemoveButton({ name, label }: { name: string; label: string }) {
  return (
    <form action={removeSecret}>
      <input type="hidden" name="name" value={name} />
      <SubmitButton className="btn sm" confirm={`Gỡ ${label} khỏi app? Các việc đang chạy bằng kết nối này sẽ quay về lựa chọn mặc định.`}>Gỡ</SubmitButton>
    </form>
  );
}

function SecretForm({ name, placeholder, button }: { name: string; placeholder: string; button: string }) {
  return (
    <form action={saveSecret} className="row mt-s" style={{ gap: 8, alignItems: "center" }}>
      <input type="hidden" name="name" value={name} />
      <input type="password" name="value" placeholder={placeholder} autoComplete="off" required style={{ flex: 1, minWidth: 0 }} />
      <SubmitButton className="btn sm primary" pendingText="Đang lưu và gọi thử...">{button}</SubmitButton>
    </form>
  );
}

function Owner({ s, admin, myEmail, ownerOnly }: { s: ConnStatus; admin: boolean; myEmail: string | null; ownerOnly: boolean }) {
  if (!s.connected) return null;
  const mine = s.owner && myEmail && s.owner === myEmail.toLowerCase();
  return (
    <div className="small mt-s">
      {!ownerOnly ? (
        <>{s.owner ? <>Kết nối bởi <strong>{s.owner}</strong>{mine ? " (bạn)" : ""}. </> : null}Mọi tài khoản đăng nhập app đều dùng được gói này.</>
      ) : s.owner ? (
        <>Chủ tài khoản: <strong>{s.owner}</strong>{mine ? " (bạn)" : ""}. Chỉ việc do người này bấm chạy và lịch tự động mới dùng gói này.</>
      ) : (
        <span>Chưa ghi nhận chủ tài khoản, nên ai bấm chạy cũng dùng gói này.</span>
      )}
      {admin && ownerOnly && !mine && (
        <form action={claimOwner} style={{ display: "inline", marginLeft: 8 }}>
          <input type="hidden" name="conn" value={s.id} />
          <SubmitButton className="btn sm">Đây là tài khoản của tôi</SubmitButton>
        </form>
      )}
    </div>
  );
}

function RouteOptions({ st, apiOnly, current }: { st: Record<ConnId, ConnStatus>; apiOnly?: boolean; current?: Route | null }) {
  return (
    <>
      {CONN_IDS.filter((id) => st[id].connected && (!apiOnly || CONNECTIONS[id].via === "api")).map((id) => {
        const models = [...MODELS[id]];
        for (const extra of [current?.conn === id ? current.model : null, id === "claude-api" ? env.claudeModel : null]) {
          if (extra && !models.some((m) => m.id === extra)) models.push({ id: extra, label: extra });
        }
        return (
          <optgroup key={id} label={CONNECTIONS[id].label}>
            {models.map((m) => (
              <option key={m.id} value={routeValue({ conn: id, model: m.id })}>
                {CONNECTIONS[id].label}: {m.label}{m.note ? ` (${m.note})` : ""}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}

export default async function Models({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const q = await searchParams;
  const user = await me();
  const admin = user?.access.role === "admin";
  const cfg = await loadConfig(true);
  const st = await statuses(cfg);
  const actor = { email: user?.email.toLowerCase() ?? null };
  const login = codexLoginState();
  const onServer = Boolean(env.aiHome);
  const canStore = canStoreSecrets();
  const anyConnected = CONN_IDS.some((id) => st[id].connected);

  const usage = await sql`
    select provider, count(*)::int as calls, coalesce(sum(units), 0)::bigint as tokens, coalesce(sum(cost_usd), 0) as cost
    from api_usage where created_at >= date_trunc('month', now()) and provider = any(${CONN_IDS.map((id) => CONNECTIONS[id].usage)})
    group by 1`;
  const used = (id: ConnId) => usage.find((u) => u.provider === CONNECTIONS[id].usage);

  return (
    <>
      <PageHead title="Mô hình AI" sub="Kết nối Claude và GPT bằng gói đăng ký hoặc API key, rồi chọn model cho từng việc AI trong app." />
      {q.ok && <div className="notice good mb">{q.ok}</div>}
      {q.err && <div className="notice bad mb">{q.err}</div>}
      {!admin && <div className="notice mb">Chỉ quản trị viên mới thay đổi được trang này.</div>}
      <AutoRefresh active={login.status === "waiting"} ms={4000} />

      <div className="grid grid-2 mb">
        <Card title="Claude (Anthropic)">
          <h4 style={{ margin: "0 0 6px" }}>Gói đăng ký Pro hoặc Max</h4>
          <State s={st["claude-sub"]} cfg={cfg} />
          <Owner s={st["claude-sub"]} admin={admin} myEmail={user?.email ?? null} ownerOnly={cfg.ownerOnly} />
          {admin && (
            <>
              <details className="mt-s" open={!st["claude-sub"].connected}>
                <summary className="small">{st["claude-sub"].connected ? "Đổi sang tài khoản khác" : "Cách kết nối"}</summary>
                <ol className="small">
                  <li>Trên máy tính của bạn (đã cài Claude Code), mở terminal và chạy <code>claude setup-token</code>.</li>
                  <li>Trình duyệt mở ra: đăng nhập bằng tài khoản Claude có gói đăng ký của chính bạn.</li>
                  <li>Lệnh in ra một mã bắt đầu bằng <code>sk-ant-oat</code>, có hạn một năm. Sao chép và dán vào ô dưới.</li>
                </ol>
                {canStore ? <SecretForm name="claude-sub" placeholder="sk-ant-oat..." button="Lưu và kiểm tra" /> : <p className="small faint">Máy chủ chưa có AUTH_SECRET nên chưa lưu được trong app. Đặt mã vào file .env với tên CLAUDE_CODE_OAUTH_TOKEN.</p>}
              </details>
              {st["claude-sub"].connected && (
                <div className="row mt-s" style={{ gap: 8 }}>
                  <TestButton conn="claude-sub" />
                  {st["claude-sub"].source === "app" && <RemoveButton name="claude-sub" label="gói đăng ký Claude" />}
                </div>
              )}
            </>
          )}

          <h4 style={{ margin: "18px 0 6px" }}>API key</h4>
          <State s={st["claude-api"]} cfg={cfg} />
          {admin && (
            <>
              <details className="mt-s" open={!st["claude-api"].connected}>
                <summary className="small">{st["claude-api"].connected ? "Đổi key khác" : "Cách kết nối"}</summary>
                <p className="small">Tạo key tại platform.claude.com, mục API Keys, rồi dán vào ô dưới. Tính tiền theo lượng dùng, xem ở trang Chi phí API.</p>
                {canStore ? <SecretForm name="claude-api" placeholder="sk-ant-api..." button="Lưu và kiểm tra" /> : <p className="small faint">Đặt key vào file .env với tên ANTHROPIC_API_KEY.</p>}
              </details>
              {st["claude-api"].connected && (
                <div className="row mt-s" style={{ gap: 8 }}>
                  <TestButton conn="claude-api" />
                  {st["claude-api"].source === "app" && <RemoveButton name="claude-api" label="API key Claude" />}
                </div>
              )}
            </>
          )}
        </Card>

        <Card title="ChatGPT và GPT (OpenAI)">
          <h4 id="gpt" style={{ margin: "0 0 6px" }}>Gói đăng ký Plus, Pro hoặc Business</h4>
          <State s={st["gpt-sub"]} cfg={cfg} />
          <Owner s={st["gpt-sub"]} admin={admin} myEmail={user?.email ?? null} ownerOnly={cfg.ownerOnly} />
          {admin && !onServer && <p className="small faint mt-s">Máy này dùng luôn đăng nhập Codex sẵn có. Muốn đổi tài khoản thì chạy <code>codex login</code> trong terminal.</p>}
          {admin && onServer && login.status === "waiting" && (
            <div className="notice mt-s">
              {login.url && login.code ? (
                <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
                  <li>Mở <a href={login.url} target="_blank" rel="noreferrer">{login.url}</a> và đăng nhập bằng tài khoản ChatGPT của chính bạn.</li>
                  <li>Nhập mã <strong style={{ fontSize: "1.15em", letterSpacing: 1 }}>{login.code}</strong> (hết hạn sau 15 phút).</li>
                  <li>Xong thì trang này tự cập nhật.</li>
                </ol>
              ) : (
                <span className="small">Đang lấy mã đăng nhập...</span>
              )}
              <form action={codexLoginCancel} className="mt-s"><SubmitButton className="btn sm">Hủy</SubmitButton></form>
            </div>
          )}
          {admin && onServer && login.status === "failed" && <div className="notice bad mt-s small">{login.error}</div>}
          {admin && onServer && login.status !== "waiting" && !st["gpt-sub"].connected && (
            <>
              <ol className="small mt-s">
                <li>Trong ChatGPT, vào Settings, mục Security, bật <strong>Device code login</strong> (chỉ cần làm một lần).</li>
                <li>Bấm nút dưới. App hiện một đường link và một mã để bạn đăng nhập trên trang của OpenAI.</li>
              </ol>
              <form action={codexLoginStart}><SubmitButton className="btn sm primary" pendingText="Đang lấy mã...">Đăng nhập bằng ChatGPT</SubmitButton></form>
            </>
          )}
          {admin && st["gpt-sub"].connected && (
            <div className="row mt-s" style={{ gap: 8 }}>
              <TestButton conn="gpt-sub" />
              {onServer && <form action={codexLogoutAction}><SubmitButton className="btn sm" confirm="Đăng xuất gói ChatGPT khỏi máy chủ?">Đăng xuất</SubmitButton></form>}
            </div>
          )}

          <h4 style={{ margin: "18px 0 6px" }}>API key</h4>
          <State s={st["gpt-api"]} cfg={cfg} />
          {admin && (
            <>
              <details className="mt-s" open={!st["gpt-api"].connected}>
                <summary className="small">{st["gpt-api"].connected ? "Đổi key khác" : "Cách kết nối"}</summary>
                <p className="small">Tạo key tại platform.openai.com, mục API keys, rồi dán vào ô dưới. Tính tiền theo lượng dùng, tách khỏi gói ChatGPT.</p>
                {canStore ? <SecretForm name="gpt-api" placeholder="sk-..." button="Lưu và kiểm tra" /> : <p className="small faint">Đặt key vào file .env với tên OPENAI_API_KEY.</p>}
              </details>
              {st["gpt-api"].connected && (
                <div className="row mt-s" style={{ gap: 8 }}>
                  <TestButton conn="gpt-api" />
                  {st["gpt-api"].source === "app" && <RemoveButton name="gpt-api" label="API key OpenAI" />}
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <Card title="Việc nào chạy bằng model nào" className="mb">
        {!anyConnected ? (
          <p className="small">Chưa có kết nối nào. Kết nối ít nhất một mục ở trên, rồi quay lại chọn model cho từng việc. Khi chưa có AI, app vẫn chạy và dùng các mẫu soạn sẵn.</p>
        ) : (
          <form action={saveRoutes}>
            <div className="field" style={{ maxWidth: 520 }}>
              <label>Mặc định cho mọi việc</label>
              <select name="default" defaultValue={cfg.defaultRoute ? routeValue(cfg.defaultRoute) : ""} disabled={!admin}>
                <option value="">Tự chọn: kết nối đầu tiên đang có, ưu tiên API key</option>
                <RouteOptions st={st} current={cfg.defaultRoute} />
              </select>
            </div>
            <table>
              <thead><tr><th>Việc</th><th>Dùng ở</th><th style={{ width: "34%" }}>Chạy bằng</th><th>Thực tế khi bạn bấm chạy</th></tr></thead>
              <tbody>
                {AI_TASKS.map((t) => {
                  const plan = planRoutes(cfg, st, t.id, actor);
                  const real = plan.attempts[0];
                  return (
                    <tr key={t.id}>
                      <td>{t.label}{t.apiOnly && <div className="small faint">{t.apiOnly}</div>}</td>
                      <td className="small">{t.where}</td>
                      <td>
                        <select name={`task:${t.id}`} defaultValue={cfg.routes[t.id] ? routeValue(cfg.routes[t.id]) : ""} disabled={!admin}>
                          <option value="">Theo mặc định</option>
                          <RouteOptions st={st} apiOnly={Boolean(t.apiOnly)} current={cfg.routes[t.id]} />
                        </select>
                      </td>
                      <td className="small">{real ? routeLabel(real) : <span style={{ color: "var(--bad, #b42318)" }}>{plan.blocked ?? "Chưa có kết nối phù hợp"}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="row mt" style={{ gap: 8, alignItems: "center" }}>
              <input type="checkbox" name="fallback" id="fb" defaultChecked={cfg.fallback} disabled={!admin} style={{ width: "auto" }} />
              <label htmlFor="fb" style={{ margin: 0, fontWeight: 400 }}>Khi gói đăng ký báo lỗi hoặc hết hạn mức, tự chạy lại bằng API key (có tính tiền)</label>
            </div>
            <div className="row mt-s" style={{ gap: 8, alignItems: "center" }}>
              <input type="checkbox" name="ownerOnly" id="oo" defaultChecked={cfg.ownerOnly} disabled={!admin} style={{ width: "auto" }} />
              <label htmlFor="oo" style={{ margin: 0, fontWeight: 400 }}>Chỉ chủ tài khoản được dùng gói đăng ký, người khác chạy bằng API key (bật khi có người khác cùng dùng app)</label>
            </div>
            {admin && <div className="mt"><SubmitButton>Lưu</SubmitButton></div>}
          </form>
        )}
      </Card>

      <div className="grid grid-2">
        <Card title="Đã dùng tháng này">
          <table>
            <thead><tr><th>Kết nối</th><th className="num">Số lần gọi</th><th className="num">Token</th><th className="num">Chi phí</th></tr></thead>
            <tbody>
              {CONN_IDS.map((id) => {
                const u = used(id);
                return (
                  <tr key={id}>
                    <td>{CONNECTIONS[id].label}</td>
                    <td className="num">{fmtNum(u?.calls ?? 0)}</td>
                    <td className="num">{fmtNum(num(u?.tokens ?? 0))}</td>
                    <td className="num">{CONNECTIONS[id].via === "sub" ? "trong gói" : fmtUsd(u?.cost ?? 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="small faint mt">Gói đăng ký không tính tiền theo lượt, nhưng dùng chung hạn mức với việc bạn dùng Claude và ChatGPT hằng ngày.</p>
        </Card>
        <Card title="Cần biết về gói đăng ký">
          <ul className="small">
            <li>Gói đăng ký là của một người. {cfg.ownerOnly ? "Đang bật \"chỉ chủ tài khoản\": việc người khác bấm thì chạy bằng API key." : "Hiện mọi tài khoản đăng nhập app đều dùng chung gói, vì các tài khoản đó đều là của bạn. Khi có người khác cùng dùng app, hãy bật ô \"Chỉ chủ tài khoản\" ở bảng trên."}</li>
            <li>App chạy gói đăng ký qua công cụ chính thức của hãng trên máy chủ (Claude Code và Codex). Anthropic và OpenAI không cho app tự gọi thẳng bằng tài khoản gói đăng ký.</li>
            <li>Mỗi lần gọi bằng gói đăng ký chậm hơn API key vài giây đến vài chục giây.</li>
            <li>Điều khoản của hai hãng viết cho việc dùng cá nhân thông thường. Chạy số lượng lớn hoặc để nhiều người dùng chung một gói có thể khiến tài khoản bị giới hạn.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
