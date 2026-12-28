"use client";
import { useMemo, useState } from "react";
import type { Decision, Section } from "@/lib/approval/types";

export type PublicItem = {
  id: number;
  section: Section;
  kind: string;
  title: string;
  body: any;
  decision: Decision | null;
  comment: string | null;
};

const LABEL: Record<Decision, string> = { approve: "Duyệt", revise: "Cần sửa", reject: "Bỏ" };
const TONE: Record<Decision, string> = { approve: "var(--good)", revise: "var(--warn)", reject: "var(--bad)" };

const pathOf = (u: string) => {
  try {
    const x = new URL(u);
    return decodeURI(x.pathname + x.search) || "/";
  } catch {
    return u;
  }
};

function WebDetail({ it }: { it: PublicItem }) {
  const b = it.body ?? {};
  return (
    <>
      {b.why && <p className="small muted" style={{ margin: "4px 0" }}>{b.why}</p>}
      {b.text && <p className="small" style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{b.text}</p>}
      {b.rows?.length > 0 && (
        <details className="mt-s">
          <summary className="small">Xem {b.rows.length} trang: tiêu đề hiện tại và tiêu đề đề xuất</summary>
          <div className="table-wrap mt-s">
            <table className="compact">
              <thead><tr><th>Trang</th><th>Người dùng hay tìm</th><th>Hiện tại</th><th>Đề xuất</th></tr></thead>
              <tbody>
                {b.rows.map((r: any) => (
                  <tr key={r.url}>
                    <td className="small">{pathOf(r.url)}</td>
                    <td className="small">{r.query ?? "–"}</td>
                    <td className="small faint">{r.oldTitle ?? "–"}</td>
                    <td className="small"><strong>{r.title}</strong><div className="faint">{r.meta}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {b.pages?.length > 0 && (
        <details className="mt-s">
          <summary className="small">Xem {b.pages.length} trang liên quan</summary>
          <ul className="small">{b.pages.map((x: any) => <li key={x.url}>{pathOf(x.url)}{x.detail ? `: ${x.detail}` : ""}</li>)}</ul>
        </details>
      )}
      {b.list?.length > 0 && (
        <details className="mt-s">
          <summary className="small">Xem {b.list.length} việc</summary>
          <ul className="small">{b.list.map((x: any) => <li key={x.title}>{x.title}</li>)}</ul>
        </details>
      )}
    </>
  );
}

function TopicDetail({ it }: { it: PublicItem }) {
  const b = it.body ?? {};
  return (
    <div className="small" style={{ marginTop: 4 }}>
      <div><span className="faint">Từ khóa chính:</span> {b.mainKeyword}{b.volume ? ` (${Number(b.volume).toLocaleString("vi-VN")} lượt tìm/tháng)` : ""}</div>
      {b.subKeywords?.length > 0 && <div><span className="faint">Từ khóa phụ:</span> {b.subKeywords.join(", ")}</div>}
      {b.seoTitle && <div><span className="faint">Tiêu đề trên Google:</span> {b.seoTitle}</div>}
      {b.angle && <div><span className="faint">Hướng viết:</span> {b.angle}</div>}
    </div>
  );
}

export function ApprovalForm({ token, items: initial, locked, submittedAt, clientName }: { token: string; items: PublicItem[]; locked: boolean; submittedAt: string | null; clientName: string | null }) {
  const [items, setItems] = useState(initial);
  const [saving, setSaving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(clientName ?? "");
  const [sent, setSent] = useState<string | null>(submittedAt);
  const answered = items.filter((i) => i.decision).length;

  const post = async (body: object) => {
    const res = await fetch(`/api/public/duyet/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({ ok: false, error: "Không lưu được, thử lại." }));
    if (!j.ok) throw new Error(j.error ?? "Không lưu được, thử lại.");
  };

  const save = async (it: PublicItem, decision: Decision | null, comment: string | null) => {
    setSaving(it.id);
    setError(null);
    try {
      await post({ action: "decide", itemId: it.id, decision, comment });
      setItems((list) => list.map((x) => (x.id === it.id ? { ...x, decision, comment } : x)));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(null);
    }
  };

  const approveRest = async (section: Section) => {
    for (const it of items.filter((i) => i.section === section && !i.decision)) await save(it, "approve", it.comment);
  };

  const sections = useMemo(() => (["web", "content"] as Section[]).map((s) => ({ s, list: items.filter((i) => i.section === s) })).filter((x) => x.list.length), [items]);

  return (
    <>
      {error && <div className="notice bad mb">{error}</div>}
      {sections.map(({ s, list }) => (
        <section key={s} className="card mb">
          <div className="card-head">
            <h2 style={{ fontSize: 17 }}>{s === "web" ? "1. Sửa các trang đang có trên website" : "2. Chủ đề bài viết mới"}</h2>
            {!locked && list.some((i) => !i.decision) && <button type="button" className="btn sm" onClick={() => approveRest(s)}>Duyệt tất cả mục chưa chọn</button>}
          </div>
          {s === "content" && <p className="small muted" style={{ marginTop: -6 }}>Aegis đưa chủ đề và từ khóa. Bên anh/chị viết nội dung để đảm bảo đúng chuyên môn. Muốn đổi chủ đề, bấm Cần sửa và ghi chủ đề mong muốn.</p>}
          <div className="rec-list">
            {list.map((it, n) => (
              <ItemRow key={it.id} n={n + 1} it={it} locked={locked} busy={saving === it.id} onSave={save} />
            ))}
          </div>
        </section>
      ))}
      <section className="card">
        {locked ? (
          <p className="small">Đề xuất đã được chốt. Cảm ơn anh/chị.</p>
        ) : (
          <>
            <p className="small">Đã trả lời {answered}/{items.length} mục. Lựa chọn được lưu ngay khi bấm.</p>
            <div className="row mt-s">
              <input placeholder="Tên người duyệt (không bắt buộc)" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} style={{ maxWidth: 280 }} />
              <button
                type="button"
                className="btn primary"
                onClick={async () => {
                  setError(null);
                  try {
                    await post({ action: "submit", name });
                    setSent(new Date().toISOString());
                  } catch (e: any) {
                    setError(e.message);
                  }
                }}
              >
                Gửi phản hồi cho Aegis
              </button>
            </div>
            {sent && <p className="small mt-s" style={{ color: "var(--good)" }}>Đã gửi phản hồi lúc {new Date(sent).toLocaleString("vi-VN")}. Anh/chị vẫn sửa được cho tới khi Aegis chốt.</p>}
          </>
        )}
      </section>
    </>
  );
}

function ItemRow({ n, it, locked, busy, onSave }: { n: number; it: PublicItem; locked: boolean; busy: boolean; onSave: (it: PublicItem, d: Decision | null, c: string | null) => void }) {
  const [comment, setComment] = useState(it.comment ?? "");
  const [open, setOpen] = useState(Boolean(it.comment) || it.decision === "revise");
  return (
    <div className="rec">
      <div className="row between" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <strong>{n}. {it.title}</strong>
          {it.section === "web" ? <WebDetail it={it} /> : <TopicDetail it={it} />}
        </div>
        <div className="row" style={{ flex: "none" }}>
          {(["approve", "revise", "reject"] as Decision[]).map((d) => (
            <button
              key={d}
              type="button"
              disabled={locked || busy}
              className="btn sm"
              style={it.decision === d ? { background: TONE[d], borderColor: TONE[d], color: "#fff" } : undefined}
              onClick={() => {
                if (d === "revise") setOpen(true);
                onSave(it, it.decision === d ? null : d, comment);
              }}
            >
              {LABEL[d]}
            </button>
          ))}
          {!open && !locked && <button type="button" className="btn sm" onClick={() => setOpen(true)}>Góp ý</button>}
        </div>
      </div>
      {open && (
        <div className="mt-s">
          <textarea
            value={comment}
            disabled={locked}
            onChange={(e) => setComment(e.target.value)}
            onBlur={() => comment !== (it.comment ?? "") && onSave(it, it.decision, comment)}
            maxLength={2000}
            placeholder={it.section === "content" ? "Ví dụ: đổi sang chủ đề thủ tục ly hôn đơn phương" : "Góp ý cho mục này"}
            style={{ width: "100%", minHeight: 60 }}
          />
          {busy && <span className="small faint">Đang lưu...</span>}
        </div>
      )}
    </div>
  );
}
