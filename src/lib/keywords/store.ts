import { sql, num } from "../db";
import { classifyIntent, classifyStage, normalizeIntent, priorityScore, type Intent, type Stage } from "./classify";
import { domainRoot, normKeyword } from "./text";

export type KeywordInput = {
  keyword: string;
  source: string;
  volume?: number | null;
  difficulty?: number | null;
  cpc?: number | null;
  trend?: unknown;
  intent?: string | null;
  target_url?: string | null;
  status?: "candidate" | "approved";
};

/** Thương hiệu của project và đối thủ, dùng để nhận diện từ khóa điều hướng. */
export async function brandRoots(projectId: number): Promise<string[]> {
  const [p] = await sql`select domain, brand_name, name from projects where id = ${projectId}`;
  const comps = await sql`select domain from competitors where project_id = ${projectId}`;
  return [domainRoot(p.domain), ...comps.map((c) => domainRoot(c.domain))].filter((x) => x && x.length >= 4);
}

/** Thêm hoặc cập nhật từ khóa. Không đổi trạng thái, nguồn của từ khóa đã có. Trả về số từ mới. */
export async function upsertKeywords(projectId: number, rows: KeywordInput[], limit = 5000): Promise<number> {
  const seen = new Set<string>();
  const clean: KeywordInput[] = [];
  for (const r of rows) {
    const k = normKeyword(r.keyword ?? "");
    if (!k || k.length > 200 || seen.has(k)) continue;
    seen.add(k);
    clean.push({ ...r, keyword: k });
    if (clean.length >= limit) break;
  }
  if (!clean.length) return 0;
  const [before] = await sql`select count(*)::int as n from keywords where project_id = ${projectId}`;
  await sql.begin(async (tx) => {
    for (const r of clean) {
      await tx`
        insert into keywords (project_id, keyword, source, volume, difficulty, cpc, trend, intent, target_url, status)
        values (${projectId}, ${r.keyword}, ${r.source}, ${r.volume ?? null}, ${r.difficulty ?? null}, ${r.cpc ?? null},
          ${r.trend ? tx.json(r.trend as any) : null}, ${normalizeIntent(r.intent)}, ${r.target_url ?? null}, ${r.status ?? "candidate"})
        on conflict (project_id, keyword) do update set
          volume = coalesce(excluded.volume, keywords.volume),
          difficulty = coalesce(excluded.difficulty, keywords.difficulty),
          cpc = coalesce(excluded.cpc, keywords.cpc),
          trend = coalesce(excluded.trend, keywords.trend),
          intent = coalesce(excluded.intent, keywords.intent),
          target_url = coalesce(keywords.target_url, excluded.target_url),
          status = case when excluded.status = 'approved' then 'approved' else keywords.status end`;
    }
  });
  await refreshScores(projectId);
  const [after] = await sql`select count(*)::int as n from keywords where project_id = ${projectId}`;
  return after.n - before.n;
}

/** Điền intent, giai đoạn còn trống và tính lại điểm ưu tiên cho cả project. */
export async function refreshScores(projectId: number) {
  const roots = await brandRoots(projectId);
  const rows = await sql`select id, keyword, intent, stage, volume, difficulty from keywords where project_id = ${projectId}`;
  const ids: number[] = [];
  const intents: string[] = [];
  const stages: string[] = [];
  const scores: number[] = [];
  for (const r of rows) {
    const intent = (r.intent as Intent | null) ?? classifyIntent(r.keyword, roots);
    const stage = (r.stage as Stage | null) ?? classifyStage(r.keyword);
    ids.push(r.id);
    intents.push(intent);
    stages.push(stage);
    scores.push(priorityScore({ intent, stage, volume: r.volume == null ? null : num(r.volume), difficulty: r.difficulty == null ? null : num(r.difficulty) }));
  }
  if (!ids.length) return;
  await sql`
    update keywords k set intent = v.intent, stage = v.stage, priority_score = v.score
    from (select unnest(${ids}::int[]) as id, unnest(${intents}::text[]) as intent, unnest(${stages}::text[]) as stage, unnest(${scores}::numeric[]) as score) v
    where k.id = v.id`;
}

/** Đọc CSV/TSV dán vào: keyword[,volume][,target_url]. Bỏ dòng tiêu đề. */
export function parseKeywordCsv(text: string): KeywordInput[] {
  const out: KeywordInput[] = [];
  const lines = text.replace(/^\ufeff/, "").split(/\r?\n/);
  for (const [i, line0] of lines.entries()) {
    const line = line0.trim();
    if (!line) continue;
    const sep = line.includes("\t") ? "\t" : line.includes(";") && !line.includes(",") ? ";" : ",";
    const cells = splitCsvLine(line, sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
    const kw = cells[0];
    if (!kw) continue;
    if (i === 0 && /^(keyword|keywords|từ khóa|tu khoa|từ khoá|query)$/i.test(kw)) continue;
    let volume: number | null = null;
    let target: string | null = null;
    for (const c of cells.slice(1)) {
      if (/^https?:\/\//i.test(c)) target = c;
      else if (volume === null && /^[\d.,\s]+$/.test(c) && c) volume = Number(c.replace(/[.,\s]/g, "")) || 0;
    }
    out.push({ keyword: kw, volume, target_url: target, source: "csv" });
  }
  return out;
}

function splitCsvLine(line: string, sep: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === sep && !q) {
      cells.push(cur);
      cur = "";
    } else cur += ch;
  }
  cells.push(cur);
  return cells;
}
