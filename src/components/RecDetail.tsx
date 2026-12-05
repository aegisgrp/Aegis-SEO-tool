import type { Rec } from "@/lib/recommendations";
import { OWNER_LABEL } from "@/lib/checks/guide";
import { fmtNum, fmtDate, shortUrl } from "./ui";

export const EFFORT_LABEL: Record<string, string> = { S: "Nhỏ", M: "Vừa", L: "Lớn" };
export const impactLabel = (n: number) => (n >= 30 ? "Cao" : n >= 12 ? "Vừa" : "Thấp");
export const impactTone = (n: number) => (n >= 30 ? "bad" : n >= 12 ? "warn" : undefined) as "bad" | "warn" | undefined;

/** So số liệu của trang trước khi làm và sau khi làm 28 ngày. Trả null khi chưa đo. */
export function resultLine(rec: Pick<Rec, "baseline" | "result">): string | null {
  const b = rec.baseline as { clicks?: number; position?: number | null } | null;
  const r = rec.result as { clicks?: number; position?: number | null } | null;
  if (!r || !b || typeof b.clicks !== "number" || typeof r.clicks !== "number") return null;
  const d = r.clicks - b.clicks;
  const pos = b.position != null && r.position != null ? `; vị trí trung bình từ ${fmtNum(b.position, 1)} thành ${fmtNum(r.position, 1)}` : "";
  return `Lượt nhấp 28 ngày từ ${fmtNum(b.clicks)} thành ${fmtNum(r.clicks)} (${d >= 0 ? "+" : ""}${fmtNum(d)})${pos}`;
}

/** Thẻ chi tiết một đề xuất: vì sao, bằng chứng, các bước, cách nghiệm thu, ai làm. */
export function RecDetail({ rec }: { rec: Rec }) {
  const measured = resultLine(rec);
  return (
    <div className="rec-detail">
      {measured ? (
        <section>
          <h4>Kết quả sau khi làm</h4>
          <p><strong>{measured}.</strong></p>
          <p className="small faint">So 28 ngày trước khi làm với 28 ngày sau khi hoàn thành, theo Search Console. Con số còn chịu ảnh hưởng của mùa vụ và biến động chung của thị trường.</p>
        </section>
      ) : rec.status === "done" && rec.baseline && rec.doneAt ? (
        <section>
          <h4>Kết quả sau khi làm</h4>
          <p>Chưa đo. Tool sẽ tự so lại số liệu của trang khi Search Console có đủ 28 ngày sau ngày hoàn thành ({fmtDate(rec.doneAt)}).</p>
        </section>
      ) : null}
      {rec.why && (
        <section>
          <h4>Vì sao nên làm</h4>
          <p>{rec.why}</p>
        </section>
      )}
      {(rec.evidence.length > 0 || rec.examples.length > 0) && (
        <section>
          <h4>Bằng chứng</h4>
          {rec.evidence.length > 0 && (
            <ul>
              {rec.evidence.map((e, i) => <li key={i}>{e.label}: <strong>{e.value}</strong></li>)}
            </ul>
          )}
          {rec.examples.length > 0 && (
            <ul className="small">
              {rec.examples.map((e, i) => (
                <li key={i}>
                  {e.url ? <a href={e.url} target="_blank" rel="noreferrer">{shortUrl(e.url)}</a> : null}
                  {e.note ? <span className="faint">{e.url ? " · " : ""}{e.note}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {rec.steps.length > 0 && (
        <section>
          <h4>Các bước thực hiện {!rec.tailored && rec.source === "audit" && <span className="faint small">(hướng dẫn chung)</span>}</h4>
          {rec.steps.length === 1 ? <p>{rec.steps[0]}</p> : <ol>{rec.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
        </section>
      )}
      {rec.verify && (
        <section>
          <h4>Cách nghiệm thu</h4>
          <p>{rec.verify}</p>
        </section>
      )}
      <section className="rec-facts">
        <span>Người làm: <strong>{OWNER_LABEL[rec.owner]}</strong></span>
        <span>Công sức: <strong>{EFFORT_LABEL[rec.effort] ?? rec.effort}</strong></span>
        <span>Tác động: <strong>{impactLabel(rec.impact)}</strong></span>
        {rec.estGain != null && rec.estGain > 0 && <span>Ước tính: <strong>+{fmtNum(rec.estGain)} lượt nhấp mỗi tháng</strong></span>}
      </section>
      {rec.gainBasis && <p className="small faint">Cách ước tính: {rec.gainBasis}</p>}
    </div>
  );
}
