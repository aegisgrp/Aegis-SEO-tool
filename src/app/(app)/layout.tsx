import { Sidebar } from "@/components/Sidebar";
import { Assistant } from "@/components/Assistant";
import { features } from "@/lib/env";
import { listProjects } from "@/lib/projects";
import { currentUser } from "@/lib/session";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [projects, user] = await Promise.all([listProjects(), currentUser()]);
  // Mục menu của tính năng chưa bật (chưa có bảng dữ liệu) thì ẩn
  const [t] = await sql`select to_regclass('brand_scans') as brand, to_regclass('proposals') as proposal`;
  const hidden = [!t.brand && "/brand", !t.proposal && "/proposal"].filter(Boolean) as string[];
  return (
    <div className="shell">
      <Sidebar hidden={hidden} projects={projects.map((p) => ({ id: p.id, name: p.name, stage: p.stage }))} user={user ? { name: user.name, email: user.email } : null} />
      <main className="main">{children}</main>
      {features.claude && <Assistant />}
    </div>
  );
}
