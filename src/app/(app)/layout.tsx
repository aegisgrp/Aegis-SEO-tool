import { Sidebar } from "@/components/Sidebar";
import { Assistant } from "@/components/Assistant";
import { chatReady, refreshAiFlag } from "@/lib/ai";
import { listProjects } from "@/lib/projects";
import { currentUser } from "@/lib/session";
import { hiddenPages } from "@/lib/menu-hidden";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Cập nhật cờ "đã có AI" theo cấu hình ở trang Mô hình AI trước khi các trang con hiển thị
  const [projects, user, , assistant, hidden] = await Promise.all([listProjects(), currentUser(), refreshAiFlag(), chatReady("assistant.chat"), hiddenPages()]);
  return (
    <div className="shell">
      <Sidebar hidden={hidden} projects={projects.map((p) => ({ id: p.id, name: p.name, stage: p.stage }))} user={user ? { name: user.name, email: user.email } : null} />
      <main className="main">{children}</main>
      {assistant && <Assistant />}
    </div>
  );
}
