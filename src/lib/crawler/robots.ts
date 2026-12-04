import { fetchUrl } from "../connectors/http";

export type RobotsGroup = { agents: string[]; allow: string[]; disallow: string[] };
export type Robots = {
  found: boolean;
  status: number;
  raw: string;
  groups: RobotsGroup[];
  sitemaps: string[];
};

export function parseRobots(raw: string): Omit<Robots, "found" | "status" | "raw"> {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let cur: RobotsGroup | null = null;
  let lastWasAgent = false;
  for (const line0 of raw.split(/\r?\n/)) {
    const line = line0.replace(/#.*$/, "").trim();
    if (!line) continue;
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], allow: [], disallow: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === "sitemap") sitemaps.push(val);
    else if (cur && key === "disallow") cur.disallow.push(val);
    else if (cur && key === "allow") cur.allow.push(val);
  }
  return { groups, sitemaps };
}

function groupFor(robots: Pick<Robots, "groups">, agent: string): RobotsGroup | null {
  const a = agent.toLowerCase();
  let best: RobotsGroup | null = null;
  let bestLen = -1;
  for (const g of robots.groups) {
    for (const ag of g.agents) {
      if (ag === "*" && bestLen < 0) {
        best = g;
        bestLen = 0;
      } else if (ag !== "*" && a.includes(ag) && ag.length > bestLen) {
        best = g;
        bestLen = ag.length;
      }
    }
  }
  return best;
}

function ruleMatches(rule: string, path: string): boolean {
  if (!rule) return false;
  const anchored = rule.endsWith("$");
  const body = (anchored ? rule.slice(0, -1) : rule).split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp("^" + body + (anchored ? "$" : "")).test(path);
}

/** true nếu agent được phép truy cập path. Quy tắc dài nhất thắng; allow thắng khi bằng nhau. */
export function isAllowed(robots: Pick<Robots, "groups">, agent: string, url: string): boolean {
  const g = groupFor(robots, agent);
  if (!g) return true;
  const u = new URL(url);
  const path = u.pathname + u.search;
  let verdict = true;
  let len = -1;
  for (const r of g.disallow) if (ruleMatches(r, path) && r.length > len) ((verdict = false), (len = r.length));
  for (const r of g.allow) if (ruleMatches(r, path) && r.length >= len) ((verdict = true), (len = r.length));
  return verdict;
}

export async function fetchRobots(origin: string): Promise<Robots> {
  const r = await fetchUrl(new URL("/robots.txt", origin).toString(), { timeoutMs: 15000 });
  if (r.status !== 200 || /<html/i.test(r.body.slice(0, 500))) {
    return { found: false, status: r.status, raw: "", groups: [], sitemaps: [] };
  }
  return { found: true, status: r.status, raw: r.body.slice(0, 100000), ...parseRobots(r.body) };
}

export const AI_BOTS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "PerplexityBot", "Google-Extended", "CCBot", "Applebot-Extended"];
