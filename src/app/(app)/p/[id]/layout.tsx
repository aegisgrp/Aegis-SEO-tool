import { getProject } from "@/lib/projects";
import { hiddenPages } from "@/lib/menu-hidden";
import { ProjectTabs } from "@/components/ProjectTabs";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [p, hidden] = await Promise.all([getProject(id), hiddenPages()]);
  return (
    <>
      <ProjectTabs pid={p.id} prospect={p.stage === "prospect"} hidden={hidden} />
      {children}
    </>
  );
}
