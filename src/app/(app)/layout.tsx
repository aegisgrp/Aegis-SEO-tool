import { Sidebar } from "@/components/Sidebar";
import { listProjects } from "@/lib/projects";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [projects, user] = await Promise.all([listProjects(), currentUser()]);
  return (
    <div className="shell">
      <Sidebar projects={projects.map((p) => ({ id: p.id, name: p.name }))} user={user ? { name: user.name, email: user.email } : null} />
      <main className="main">{children}</main>
    </div>
  );
}
