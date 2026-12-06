import { Sidebar } from "@/components/Sidebar";
import { Assistant } from "@/components/Assistant";
import { chatReady, refreshAiFlag } from "@/lib/ai";
import { listProjects } from "@/lib/projects";
import { currentUser } from "@/lib/session";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Cập nhật cờ "đã có AI" theo cấu hình ở trang Mô hình AI trước khi các trang con hiển thị
  const [projects, user, , assistant] = await Promise.all([listProjects(), currentUser(), refreshAiFlag(), chatReady("assistant.chat")]);
  // Mục menu của tính năng chưa bật (chưa có bảng dữ liệu) thì ẩn
  const [t] = await sql`select to_regclass('brand_scans') as brand, to_regclass('proposals') as proposal`;
  const hidden = [!t.brand && "/brand", !t.proposal && "/proposal"].filter(Boolean) as string[];
  return (
    <div className="shell">
      <Sidebar hidden={hidden} projects={projects.map((p) => ({ id: p.id, name: p.name, stage: p.stage }))} user={user ? { name: user.name, email: user.email } : null} />
      <main className="main">{children}</main>
      {assistant && <Assistant />}
    </div>
  );
}
