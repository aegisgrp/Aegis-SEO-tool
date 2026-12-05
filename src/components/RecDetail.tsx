import type { Rec } from "@/lib/recommendations";
import { OWNER_LABEL } from "@/lib/checks/guide";
import { fmtNum, shortUrl } from "./ui";

export const EFFORT_LABEL: Record<string, string> = { S: "Nhỏ", M: "Vừa", L: "Lớn" };
export const impactLabel = (n: number) => (n >= 30 ? "Cao" : n >= 12 ? "Vừa" : "Thấp");
export const impactTone = (n: number) => (n >= 30 ? "bad" : n >= 12 ? "warn" : undefined) as "bad" | "warn" | undefined;

/** Thẻ chi tiết một đề xuất: vì sao, bằng chứng, các bước, cách nghiệm thu, ai làm. */
export function RecDetail({ rec }: { rec: Rec }) {
  return (
    <div className="rec-detail">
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
