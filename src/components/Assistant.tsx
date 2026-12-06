"use client";
// Trợ lý trong app: khung chat nổi ở góc phải, hỏi cách dùng tool và được trả lời theo đúng project đang mở.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

type Msg = { role: "user" | "assistant"; content: string };
const STORE = "sw-assistant-v1";

// Đường dẫn trong app xuất hiện trong câu trả lời được biến thành link bấm được
const PATH = /(\/p\/\d+(?:\/[a-z-]+)*|\/(?:setup|models|usage|jobs|agency|users|toolbox|projects\/new)\b)/;
const TOKEN = new RegExp(`(\\*\\*[^*\\n]+\\*\\*)|${PATH.source}`, "g");

function rich(line: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of line.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    // Chỉ nhận đường dẫn đứng riêng, không phải một phần của URL bên ngoài
    if (m[2] && at > 0 && /[\w.:/]/.test(line[at - 1])) continue;
    if (at > last) out.push(line.slice(last, at));
    if (m[1]) out.push(<strong key={`${key}-${i++}`}>{m[1].slice(2, -2)}</strong>);
    else out.push(<Link key={`${key}-${i++}`} href={m[2]}>{m[2]}</Link>);
    last = at + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

function Answer({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => {
        if (!line.trim()) return <div key={i} className="asst-gap" />;
        const step = /^\s*(\d+[.)]|[-•])\s+/.exec(line);
        return (
          <div key={i} className={step ? "asst-step" : undefined}>
            {step ? <span className="asst-mark">{step[1] === "•" ? "-" : step[1]}</span> : null}
            <span>{rich(step ? line.slice(step[0].length) : line, String(i))}</span>
          </div>
        );
      })}
    </>
  );
}

function suggestions(path: string): string[] {
  const inProject = /^\/p\/\d+/.test(path);
  if (path.includes("/brand")) return ["Hướng dẫn mình quét thương hiệu từ đầu", "Chọn nhóm đối thủ để so sánh như thế nào?", "Độ phủ dữ liệu và \"chưa chấm\" nghĩa là gì?"];
  if (path.includes("/roadmap")) return ["Duyệt và giao việc ở trang này thế nào?", "\"Tìm cơ hội\" hoạt động ra sao?", "Số ước tính lượt nhấp tính như thế nào?"];
  if (path.includes("/proposal")) return ["Tạo proposal gửi khách như thế nào?", "Sửa bảng giá và tóm tắt ở đâu?", "Vì sao proposal thiếu mục mạng xã hội?"];
  if (path.includes("/google") || path.includes("/requests")) return ["Cách xin quyền Search Console từ khách?", "Khách chưa có GA4 thì làm sao?", "Gửi một tin nhắn gộp cho khách thế nào?"];
  if (inProject) return ["Mình nên làm gì tiếp theo với project này?", "Cách kết nối Search Console cho khách?", "Tạo proposal gửi khách như thế nào?"];
  return ["Bắt đầu với một khách hàng mới thế nào?", "Khách tiềm năng khác khách đang làm ở đâu?", "Nguồn dữ liệu nào đã kết nối?"];
}

export function Assistant() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Chỉ ghi lại hội thoại sau khi đã đọc bản lưu, để lần hiển thị đầu không ghi đè bản lưu bằng danh sách rỗng
  const [ready, setReady] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE) ?? "[]");
      if (Array.isArray(saved)) setMsgs(saved.filter((m) => m && typeof m.content === "string").slice(-30));
    } catch {
      /* bỏ qua dữ liệu hỏng */
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready && !busy) sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-30)));
  }, [msgs, busy, ready]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs, open]);
  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setError(null);
    setInput("");
    const history: Msg[] = [...msgs, { role: "user", content: q.slice(0, 6000) }];
    setMsgs([...history, { role: "assistant", content: "" }]);
    setBusy(true);
    const ctrl = new AbortController();
    abort.current = ctrl;
    let answer = "";
    const show = () => setMsgs([...history, { role: "assistant", content: answer }]);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path, messages: history.filter((m) => m.content).slice(-12) }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? (res.status === 401 ? "Phiên đăng nhập đã hết. Tải lại trang rồi đăng nhập lại." : "Trợ lý chưa trả lời được. Thử lại sau ít phút."));
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const part of parts) {
          if (!part.startsWith("data: ")) continue;
          const ev = JSON.parse(part.slice(6)) as { t?: string; error?: string; done?: boolean };
          if (ev.t) {
            answer += ev.t;
            show();
          }
          if (ev.error) throw new Error(ev.error);
        }
      }
      if (!answer) throw new Error("Trợ lý không trả lời. Thử hỏi lại nhé.");
    } catch (e) {
      if (ctrl.signal.aborted) {
        // Người dùng bấm dừng: giữ phần đã trả lời
        setMsgs(answer ? [...history, { role: "assistant", content: answer }] : history);
      } else {
        setError((e as Error).message);
        setMsgs(answer ? [...history, { role: "assistant", content: answer }] : history);
      }
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  if (!open) {
    return (
      <button type="button" className="asst-fab no-print" onClick={() => setOpen(true)} aria-label="Mở trợ lý hướng dẫn">
        Hỏi trợ lý
      </button>
    );
  }

  return (
    <section className="asst no-print" aria-label="Trợ lý hướng dẫn">
      <header className="asst-head">
        <strong>Trợ lý SEO Workbench</strong>
        <span>
          {msgs.length > 0 && !busy && (
            <button type="button" className="asst-link" onClick={() => { setMsgs([]); setError(null); }}>Xóa hội thoại</button>
          )}
          <button type="button" className="asst-link" onClick={() => setOpen(false)} aria-label="Thu nhỏ trợ lý">Thu nhỏ</button>
        </span>
      </header>

      <div className="asst-body">
        {msgs.length === 0 && (
          <div className="asst-empty">
            <p>Hỏi mình cách dùng tool, bước tiếp theo nên làm, hoặc ý nghĩa của một con số. Mình trả lời theo đúng trang và project bạn đang mở.</p>
            {suggestions(path).map((s) => (
              <button key={s} type="button" className="asst-chip" onClick={() => ask(s)}>{s}</button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`asst-msg ${m.role}`}>
            {m.role === "user" ? m.content : m.content ? <Answer text={m.content} /> : <span className="asst-wait">Đang soạn câu trả lời...</span>}
          </div>
        ))}
        {error && <div className="asst-error">{error}</div>}
        <div ref={bottom} />
      </div>

      <form
        className="asst-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <textarea
          ref={box}
          value={input}
          rows={2}
          maxLength={4000}
          placeholder="Nhập câu hỏi, Enter để gửi"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              ask(input);
            }
          }}
        />
        {busy ? (
          <button type="button" className="btn sm" onClick={() => abort.current?.abort()}>Dừng</button>
        ) : (
          <button type="submit" className="btn sm primary" disabled={!input.trim()}>Gửi</button>
        )}
      </form>
      <p className="asst-note">AI trả lời, có thể sai: kiểm tra lại trước khi làm việc quan trọng. Đừng dán mật khẩu hay khóa API vào đây.</p>
    </section>
  );
}
