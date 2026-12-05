"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const MODULES = [
  { href: "", label: "Tổng quan" },
  { href: "/audit", label: "Site Audit" },
  { href: "/roadmap", label: "Roadmap" },
  { href: "/improve", label: "Đề xuất sửa web" },
  { href: "/keywords", label: "Từ khóa" },
  { href: "/rank", label: "Thứ hạng và KPI" },
  { href: "/trends", label: "Trend Radar" },
  { href: "/content", label: "Content Studio" },
  { href: "/authority", label: "Authority" },
  { href: "/reports", label: "Báo cáo" },
  { href: "/google", label: "Kết nối Google" },
  { href: "/settings", label: "Cài đặt project" },
];

export function Sidebar({ projects, user }: { projects: { id: number; name: string }[]; user?: { name: string; email: string } | null }) {
  const path = usePathname();
  const router = useRouter();
  const m = path.match(/^\/p\/(\d+)/);
  const pid = m ? Number(m[1]) : null;
  const current = projects.find((p) => p.id === pid);
  const isActive = (href: string) => (href === "" ? path === `/p/${pid}` : path.startsWith(`/p/${pid}${href}`));

  return (
    <aside className="sidebar">
      <Link href="/" className="brand">SEO Workbench</Link>
      <div className="section">Project</div>
      <div style={{ padding: "0 6px 6px" }}>
        <select
          value={pid ?? ""}
          onChange={(e) => router.push(e.target.value ? `/p/${e.target.value}` : "/")}
          style={{ background: "#2e2c29", color: "#fff", borderColor: "#3a3834" }}
        >
          <option value="">Chọn project...</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>
      {current && (
        <nav>
          {MODULES.map((x) => (
            <Link key={x.href} href={`/p/${pid}${x.href}`} className={isActive(x.href) ? "active" : ""}>
              {x.label}
            </Link>
          ))}
        </nav>
      )}
      <div className="section">Chung</div>
      <Link href="/" className={path === "/" ? "active" : ""}>Danh sách project</Link>
      <Link href="/toolbox" className={path.startsWith("/toolbox") ? "active" : ""}>Toolbox</Link>
      <Link href="/jobs" className={path.startsWith("/jobs") ? "active" : ""}>Hàng đợi job</Link>
      <Link href="/usage" className={path.startsWith("/usage") ? "active" : ""}>Chi phí API</Link>
      <Link href="/setup" className={path.startsWith("/setup") ? "active" : ""}>Kết nối dữ liệu</Link>
      <Link href="/users" className={path.startsWith("/users") ? "active" : ""}>Người dùng</Link>
      {user && (
        <form method="post" action="/api/auth/logout" className="user">
          <div>{user.name}</div>
          <button type="submit">Đăng xuất</button>
        </form>
      )}
    </aside>
  );
}
