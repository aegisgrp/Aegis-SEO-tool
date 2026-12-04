import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { sql } from "@/lib/db";
import type { ReportData } from "@/lib/content/report";
import { ReportView } from "../ReportView";
import { PrintButton } from "../PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Báo cáo SEO", robots: { index: false, follow: false } };

export default async function PublicReport({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,}$/.test(token)) notFound();
  const [r] = await sql`select * from reports where share_token = ${token} and status = 'approved' and (share_expires is null or share_expires > now())`;
  if (!r) notFound();
  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: "24px 20px 60px" }}>
      <div className="row between no-print mb">
        <span className="faint small">Báo cáo chỉ đọc. Link hết hạn ngày {r.share_expires ? new Date(r.share_expires).toLocaleDateString("vi-VN") : "không giới hạn"}.</span>
        <PrintButton />
      </div>
      <ReportView data={r.data as ReportData} summary={r.summary} nextSteps={r.next_steps} approvedBy={r.approved_by} />
    </main>
  );
}
