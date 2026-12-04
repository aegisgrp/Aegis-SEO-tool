import { Sidebar } from "@/components/Sidebar";
import { listProjects } from "@/lib/projects";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const projects = await listProjects();
  return (
    <div className="shell">
      <Sidebar projects={projects.map((p) => ({ id: p.id, name: p.name }))} />
      <main className="main">{children}</main>
    </div>
  );
}
