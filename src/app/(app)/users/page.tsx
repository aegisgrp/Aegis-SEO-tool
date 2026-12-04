import { sql } from "@/lib/db";
import { authConfig } from "@/lib/auth";
import { me, accessFor } from "@/lib/users";
import { PageHead, Card, Badge, fmtDate } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { addUser, setRole, toggleDisabled, removeUser } from "./actions";

export default async function Users({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const q = await searchParams;
  const user = await me();
  const isAdmin = user?.access.role === "admin";
  const rows = await sql`select * from app_users order by disabled, role, email`;
  const listed = new Set(rows.map((r) => r.email));
  const envAdmins = authConfig.allowedEmails.filter((e) => !listed.has(e));
  const roles = await Promise.all(rows.map((r) => accessFor(r.email)));

  return (
    <>
      <PageHead title="Người dùng" sub="Ai được đăng nhập SEO Workbench" />
      {q.ok && <div className="notice good mb">{q.ok}</div>}
      {q.err && <div className="notice bad mb">{q.err}</div>}

      <div className="grid grid-2 mb">
        <Card title="Quy tắc hiện tại">
          <ul className="small">
            {authConfig.allowedDomains.length > 0 && (
              <li>Mọi email <strong>{authConfig.allowedDomains.map((d) => `@${d}`).join(", ")}</strong> tự vào được với vai trò thành viên. Muốn chặn một người trong số đó thì thêm email của họ rồi bấm Chặn.</li>
            )}
            <li>Email thêm ở trang này đăng nhập bằng nút <strong>Đăng nhập bằng Google</strong>.</li>
            <li>Quản trị viên được thêm, đổi quyền, chặn và xóa người dùng. Thành viên dùng mọi tính năng còn lại.</li>
            {authConfig.password && <li>Mật khẩu chung đang bật: ai có mật khẩu đều vào được với vai trò thành viên.</li>}
          </ul>
        </Card>
        {isAdmin ? (
          <Card title="Thêm người dùng">
            <form action={addUser}>
              <div className="field">
                <label>Email Google (nhiều email cách nhau bằng dấu phẩy)</label>
                <input name="emails" placeholder="ten@gmail.com, ten2@congty.com" required />
              </div>
              <div className="row">
                <select name="role" defaultValue="member" style={{ width: "auto" }}>
                  <option value="member">Thành viên</option>
                  <option value="admin">Quản trị viên</option>
                </select>
                <SubmitButton>Thêm</SubmitButton>
              </div>
              <p className="help small faint mt">
                Nếu app Google đang ở chế độ Testing, email Gmail ngoài công ty còn phải được thêm vào Test users trong Google Cloud (Audience). Ở chế độ In production thì không cần.
              </p>
            </form>
          </Card>
        ) : (
          <Card title="Thêm người dùng"><p className="small faint">Chỉ quản trị viên mới thêm được người dùng.</p></Card>
        )}
      </div>

      <Card title={`Danh sách (${rows.length + envAdmins.length})`}>
        <table>
          <thead>
            <tr><th>Email</th><th>Vai trò</th><th>Lần đăng nhập gần nhất</th><th>Thêm bởi</th>{isAdmin && <th></th>}</tr>
          </thead>
          <tbody>
            {envAdmins.map((e) => (
              <tr key={e}>
                <td>{e}</td>
                <td><Badge tone="info">Quản trị viên</Badge> <span className="small faint">cố định</span></td>
                <td className="faint">Chưa đăng nhập</td>
                <td className="small faint">Cấu hình máy chủ</td>
                {isAdmin && <td></td>}
              </tr>
            ))}
            {rows.map((r, i) => {
              const fixed = authConfig.allowedEmails.includes(r.email);
              const self = r.email === user?.email;
              const role = roles[i].role;
              return (
                <tr key={r.id}>
                  <td>{r.email}{r.name && r.name !== r.email && <div className="small faint">{r.name}</div>}</td>
                  <td>
                    {r.disabled ? <Badge tone="bad">Bị chặn</Badge> : role === "admin" ? <Badge tone="info">Quản trị viên</Badge> : <Badge>Thành viên</Badge>}
                    {fixed && <span className="small faint"> cố định</span>}
                  </td>
                  <td className="small">{r.last_login_at ? fmtDate(r.last_login_at, true) : <span className="faint">Chưa đăng nhập</span>}</td>
                  <td className="small faint">{r.added_by ?? "Tự đăng nhập"}</td>
                  {isAdmin && (
                    <td>
                      {!fixed && !self && (
                        <div className="row">
                          <form action={setRole}>
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="role" value={r.role === "admin" ? "member" : "admin"} />
                            <SubmitButton className="btn sm">{r.role === "admin" ? "Hạ xuống thành viên" : "Cho làm quản trị"}</SubmitButton>
                          </form>
                          <form action={toggleDisabled}>
                            <input type="hidden" name="id" value={r.id} />
                            <SubmitButton className="btn sm">{r.disabled ? "Mở lại" : "Chặn"}</SubmitButton>
                          </form>
                          <form action={removeUser}>
                            <input type="hidden" name="id" value={r.id} />
                            <SubmitButton className="btn sm danger" confirm={`Xóa ${r.email} khỏi danh sách?`}>Xóa</SubmitButton>
                          </form>
                        </div>
                      )}
                      {self && <span className="small faint">Bạn</span>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </>
  );
}
