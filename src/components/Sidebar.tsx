"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ADMIN_MENU, visibleMenu, pageOf, sectionOf } from "@/lib/menu";

const ADMIN = ADMIN_MENU.map((a) => ({ href: a.path, label: a.label }));

export function Sidebar({ projects, user, hidden = [] }: { projects: { id: number; name: string; stage: string }[]; user?: { name: string; email: string } | null; hidden?: string[] }) {
  const path = usePathname();
  const router = useRouter();
  const m = path.match(/^\/p\/(\d+)/);
  const pid = m ? Number(m[1]) : null;
  const current = projects.find((p) => p.id === pid);
  // Mục đang mở: mục chứa trang hiện tại (kể cả khi đang ở tab thứ hai của mục)
  const sub = pid ? path.slice(`/p/${pid}`.length) : "";
  const open = sectionOf(pageOf(sub));
  const groups = visibleMenu(current?.stage === "prospect", hidden);
  const clients = projects.filter((p) => p.stage !== "prospect");
  const prospects = projects.filter((p) => p.stage === "prospect");

  return (
    <aside className="sidebar">
      <Link href="/" className="brand">SEO Workbench</Link>
      <div style={{ padding: "0 6px 6px" }}>
        <select
          value={pid ?? ""}
          onChange={(e) => router.push(e.target.value ? `/p/${e.target.value}` : "/")}
          style={{ background: "#2e2c29", color: "#fff", borderColor: "#3a3834" }}
        >
          <option value="">Chọn project...</option>
          {clients.length > 0 && <optgroup label="Khách đang làm">{clients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
          {prospects.length > 0 && <optgroup label="Khách tiềm năng">{prospects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
        </select>
      </div>
      {current && (
        <nav>
          {groups.map((g, i) => (
            <div key={i}>
              {g.group && <div className="section">{g.group}</div>}
              {g.items.map((s) => (
                <Link key={s.label} href={`/p/${pid}${s.tabs[0].path}`} className={open?.label === s.label ? "active" : ""}>
                  {s.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      )}
      <div className="section">Chung</div>
      <Link href="/" className={path === "/" ? "active" : ""}>Tất cả project</Link>
      <Link href="/toolbox" className={path.startsWith("/toolbox") ? "active" : ""}>Công cụ nhanh</Link>
      <details className="admin" open={ADMIN.some((a) => path.startsWith(a.href))}>
        <summary>Quản trị</summary>
        {ADMIN.map((a) => (
          <Link key={a.href} href={a.href} className={path.startsWith(a.href) ? "active" : ""}>{a.label}</Link>
        ))}
      </details>
      {user && (
        <form method="post" action="/api/auth/logout" className="user">
          <div>{user.name}</div>
          <button type="submit">Đăng xuất</button>
        </form>
      )}
    </aside>
  );
}
