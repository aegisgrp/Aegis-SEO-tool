import { redirect } from "next/navigation";
import { authConfig, safeNext } from "@/lib/auth";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  denied: "Email này chưa được cấp quyền vào SEO Workbench. Nhờ quản trị viên thêm email vào danh sách.",
  state: "Phiên đăng nhập đã hết hạn, thử lại.",
  token: "Google không xác nhận được tài khoản, thử lại.",
  password: "Sai mật khẩu.",
  name: "Nhập tên của bạn.",
  google_off: "Chưa cấu hình đăng nhập Google.",
  password_off: "Đăng nhập bằng mật khẩu đang tắt.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; err?: string; email?: string }> }) {
  const q = await searchParams;
  const next = safeNext(q.next);
  if (!authConfig.enabled || (await currentUser())) redirect(next);

  return (
    <main className="login-wrap">
      <div className="card login-card">
        <h1>SEO Workbench</h1>
        <p className="faint small">Công cụ SEO nội bộ của Aegis. Chỉ nhân viên được cấp quyền mới vào được.</p>
        {q.err && <div className="notice bad mt">{ERRORS[q.err] ?? "Đăng nhập không thành công."}{q.email && <> ({q.email})</>}</div>}

        {authConfig.google && (
          <a className="btn primary login-google mt" href={`/api/auth/google?next=${encodeURIComponent(next)}`}>
            Đăng nhập bằng Google
          </a>
        )}

        {authConfig.password && (
          <form method="post" action="/api/auth/password" className="mt">
            {authConfig.google && <div className="login-or small faint">hoặc dùng mật khẩu chung</div>}
            <input type="hidden" name="next" value={next} />
            <div className="field"><label>Tên của bạn</label><input name="name" required autoComplete="name" placeholder="Ví dụ: Bảo" /></div>
            <div className="field"><label>Mật khẩu</label><input name="password" type="password" required autoComplete="current-password" /></div>
            <button className="btn primary" type="submit">Đăng nhập</button>
          </form>
        )}

        {!authConfig.google && !authConfig.password && <div className="notice warn mt">Chưa cấu hình cách đăng nhập nào (GOOGLE_OAUTH_* hoặc APP_PASSWORD).</div>}
      </div>
    </main>
  );
}
