"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

type Item = { href: string; label: string; also?: string[] };
type Group = { title?: string; items: Item[] };

// Menu đi theo thứ tự công việc: đánh giá, lên kế hoạch, thực hiện, thiết lập.
const CLIENT: Group[] = [
  { items: [{ href: "", label: "Tổng quan" }] },
  {
    title: "Đánh giá",
    items: [
      { href: "/audit", label: "Website" },
      { href: "/brand", label: "Thương hiệu và MXH" },
      { href: "/keywords", label: "Từ khóa" },
      { href: "/rank", label: "Thứ hạng và KPI" },
      { href: "/authority", label: "Backlink" },
    ],
  },
  {
    title: "Kế hoạch",
    items: [
      { href: "/roadmap", label: "Đề xuất và lộ trình", also: ["/improve"] },
      { href: "/proposal", label: "Proposal" },
    ],
  },
  {
    title: "Thực hiện",
    items: [
      { href: "/content", label: "Nội dung" },
      { href: "/trends", label: "Trend" },
      { href: "/reports", label: "Báo cáo tháng" },
    ],
  },
  {
    title: "Thiết lập",
    items: [
      { href: "/requests", label: "Cần từ khách hàng", also: ["/google"] },
      { href: "/settings", label: "Cài đặt" },
    ],
  },
];

const PROSPECT: Group[] = [
  { items: [{ href: "", label: "Tổng quan" }] },
  { title: "Đánh giá", items: [{ href: "/audit", label: "Website" }, { href: "/brand", label: "Thương hiệu và MXH" }] },
  { title: "Kế hoạch", items: [{ href: "/roadmap", label: "Đề xuất và lộ trình", also: ["/improve"] }, { href: "/proposal", label: "Proposal" }] },
  { title: "Thiết lập", items: [{ href: "/settings", label: "Cài đặt" }] },
];

const ADMIN = [
  { href: "/jobs", label: "Việc đang chạy" },
  { href: "/usage", label: "Chi phí API" },
  { href: "/setup", label: "Kết nối dữ liệu" },
  { href: "/agency", label: "Thông tin agency" },
  { href: "/users", label: "Người dùng" },
];

export function Sidebar({ projects, user, hidden = [] }: { projects: { id: number; name: string; stage: string }[]; user?: { name: string; email: string } | null; hidden?: string[] }) {
  const path = usePathname();
  const router = useRouter();
  const m = path.match(/^\/p\/(\d+)/);
  const pid = m ? Number(m[1]) : null;
  const current = projects.find((p) => p.id === pid);
  const isActive = (x: Item) => (x.href === "" ? path === `/p/${pid}` : [x.href, ...(x.also ?? [])].some((h) => path.startsWith(`/p/${pid}${h}`)));
  const groups = (current?.stage === "prospect" ? PROSPECT : CLIENT).map((g) => ({ ...g, items: g.items.filter((x) => !hidden.includes(x.href)) })).filter((g) => g.items.length);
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
              {g.title && <div className="section">{g.title}</div>}
              {g.items.map((x) => (
                <Link key={x.href} href={`/p/${pid}${x.href}`} className={isActive(x) ? "active" : ""}>
                  {x.label}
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
