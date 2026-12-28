import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAgency } from "@/lib/settings";
import { loadItems, roundByToken } from "@/lib/approval/store";
import { ApprovalForm, type PublicItem } from "../ApprovalForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Duyệt đề xuất SEO", robots: { index: false, follow: false } };

export default async function ClientApproval({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await roundByToken(token);
  if (!r) notFound();
  const agency = await getAgency();
  const items = await loadItems(r.id);
  const brand = r.brand_name || String(r.project_name).replace(/\s*\(.*\)$/, "");
  // Chỉ đưa ra trình duyệt những gì khách cần đọc
  const list: PublicItem[] = items.map((i) => ({ id: i.id, section: i.section, kind: i.kind, title: i.title, body: i.body, decision: i.decision, comment: i.comment }));
  const locked = r.status === "locked";
  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: "24px 20px 60px" }}>
      <div className="mb">
        <div className="faint small">{agency.name || "Aegis"} gửi {brand}</div>
        <h1 style={{ fontSize: 24, margin: "4px 0 6px" }}>{r.title}</h1>
        <p className="muted small" style={{ margin: 0 }}>
          {locked
            ? `Đề xuất đã chốt ngày ${new Date(r.locked_at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}. Trang này chỉ còn để xem lại.`
            : "Với mỗi mục, bấm Duyệt, Cần sửa hoặc Bỏ. Mục nào cần sửa, ghi góp ý ngay ở mục đó: Aegis sửa đúng theo góp ý rồi triển khai luôn, anh/chị không cần duyệt lại. Xong thì bấm Gửi phản hồi ở cuối trang."}
        </p>
      </div>
      <ApprovalForm token={token} items={list} locked={locked} submittedAt={r.client_submitted_at ? new Date(r.client_submitted_at).toISOString() : null} clientName={r.client_name} />
    </main>
  );
}
