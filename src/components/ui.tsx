import Link from "next/link";
import { scoreBand } from "@/lib/checks/engine";

// ---------- định dạng ----------
export function fmtNum(n: unknown, digits = 0): string {
  if (n === null || n === undefined || n === "") return "–";
  const v = Number(n);
  if (!Number.isFinite(v)) return "–";
  return v.toLocaleString("vi-VN", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}
export function fmtPct(n: unknown, digits = 0): string {
  if (n === null || n === undefined) return "–";
  return `${fmtNum(Number(n), digits)}%`;
}
export function fmtUsd(n: unknown): string {
  return `${Number(n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} USD`;
}
export function fmtDate(d: unknown, withTime = false): string {
  if (!d) return "–";
  const x = new Date(d as string);
  if (Number.isNaN(x.getTime())) return "–";
  return withTime
    ? x.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : x.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}
export function shortUrl(u: string | null | undefined): string {
  if (!u) return "–";
  try {
    const x = new URL(u);
    return decodeURIComponent(x.pathname + x.search) || "/";
  } catch {
    return u;
  }
}

// ---------- thành phần ----------
export function PageHead({ title, sub, crumbs, actions }: { title: React.ReactNode; sub?: React.ReactNode; crumbs?: { href: string; label: string }[]; actions?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {crumbs && (
          <div className="crumbs">
            {crumbs.map((c, i) => (
              <span key={c.href}>
                {i > 0 && " / "}
                <Link href={c.href}>{c.label}</Link>
              </span>
            ))}
          </div>
        )}
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = "" }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value" style={tone ? { color: `var(--${tone})` } : undefined}>{value}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Badge({ children, tone }: { children: React.ReactNode; tone?: "good" | "warn" | "bad" | "info" }) {
  return <span className={`badge ${tone ?? ""}`}>{children}</span>;
}

export function ScoreBadge({ score }: { score: number | string | null | undefined }) {
  const s = score === null || score === undefined ? null : Number(score);
  const b = scoreBand(s);
  return (
    <span className={`badge ${b.tone === "none" ? "" : b.tone}`}>
      {s === null ? "Chưa chấm" : fmtNum(s, 0)} {s !== null && `· ${b.label}`}
    </span>
  );
}

export function Bar({ value, max = 100, tone }: { value: number | null; max?: number; tone?: "good" | "warn" | "bad" }) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  const t = tone ?? (value === null ? undefined : scoreBand(value).tone === "none" ? undefined : (scoreBand(value).tone as "good" | "warn" | "bad"));
  return (
    <div className="bar">
      <span className={t} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, [string, "bad" | "warn" | "info"]> = { error: ["Lỗi", "bad"], warning: ["Cảnh báo", "warn"], notice: ["Lưu ý", "info"] };
  const [l, t] = map[severity] ?? [severity, "info"];
  return <Badge tone={t}>{l}</Badge>;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [string, "good" | "warn" | "bad" | "info" | undefined]> = {
    queued: ["Chờ", undefined],
    running: ["Đang chạy", "info"],
    done: ["Xong", "good"],
    failed: ["Lỗi", "bad"],
    proposed: ["Chờ duyệt", undefined],
    approved: ["Đã duyệt", "info"],
    in_progress: ["Đang làm", "warn"],
    rejected: ["Bỏ", undefined],
    candidate: ["Ứng viên", undefined],
    draft: ["Nháp", undefined],
    generating: ["Đang tạo", "info"],
    review: ["Chờ lead duyệt", "warn"],
    expert_review: ["Chờ chuyên gia", "warn"],
    published: ["Đã đăng", "good"],
    needs_optimization: ["Cần tối ưu", "bad"],
    new: ["Mới", "info"],
    kept: ["Giữ", "good"],
    dropped: ["Bỏ", undefined],
    live: ["Còn link", "good"],
    missing: ["Mất link", "bad"],
    nofollow: ["Nofollow", "warn"],
    pending: ["Chưa kiểm", undefined],
    error: ["Lỗi", "bad"],
  };
  const [l, t] = map[status] ?? [status, undefined];
  return <Badge tone={t}>{l}</Badge>;
}

/** Thông báo khi tính năng cần cấu hình thêm. */
export function NeedsSetup({ what, children }: { what: string; children?: React.ReactNode }) {
  return (
    <div className="notice warn">
      <strong>Cần cấu hình {what}.</strong> {children ?? "Xem hướng dẫn ở trang Kết nối dữ liệu."}{" "}
      <Link href="/setup">Mở trang Kết nối dữ liệu</Link>
    </div>
  );
}
