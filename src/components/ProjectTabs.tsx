"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { visibleMenu, pageOf } from "@/lib/menu";

/** Thanh tab trên đầu mỗi trang của project: các trang cùng mục, kèm một câu giải thích trang đang mở để làm gì. */
export function ProjectTabs({ pid, prospect, hidden }: { pid: number; prospect: boolean; hidden: string[] }) {
  const path = usePathname();
  const sub = path.slice(`/p/${pid}`.length);
  const page = pageOf(sub);
  if (!page) return null;
  const section = visibleMenu(prospect, hidden)
    .flatMap((g) => g.items)
    .find((s) => s.tabs.some((t) => t.path === page.path));
  const tabs = section?.tabs ?? [];
  // Chỉ mục có nhiều trang mới cần thanh tab. Câu giải thích hiện ở trang chính của tab, không hiện ở trang chi tiết bên trong.
  if (tabs.length < 2) return null;
  const atRoot = sub === page.path;
  return (
    <div className="ptabs no-print">
      <nav className="ptabs-row">
        {tabs.map((t) => (
          <Link key={t.path} href={`/p/${pid}${t.path}`} className={t.path === page.path ? "active" : ""}>
            {t.label}
          </Link>
        ))}
      </nav>
      {atRoot && <p className="ptabs-hint">{page.hint}</p>}
    </div>
  );
}
