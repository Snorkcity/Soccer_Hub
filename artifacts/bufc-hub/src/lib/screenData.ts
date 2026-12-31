/**
 * Turns what the current page has loaded into compact text for the Coach
 * Assistant. It only ever reads data this signed-in user's browser already
 * fetched, so it cannot widen anyone's access.
 */
import { canonicalGpsMatchSplit, matchPeriodRows } from "@workspace/api-zod";

type Row = Record<string, unknown>;

const SKIP_QUERY = /\/(assistant|auth|users?|me|account|curriculum)\b|e-?mail|recipient|invite/i;
const SKIP_KEY = /e-?mail|password|token|secret|phone|address|dob|birth|hash|cookie|avatar|logo|image|svg|url/i;
const PARENT_LABEL = /date|name|title|round|type|opponent|year/i;
const EMAIL = /[^\s@|,;<>]+@[^\s@|,;<>]+\.[a-z]{2,}/gi;

export const SCREEN_TEXT_LIMIT = 18_000;
// Kept modest: very large requests hit the AI service's per-minute limit.
export const SCREEN_DATA_LIMIT = 55_000;
// Internal row numbers tell the coach nothing and crowd out real values.
const NOISE_KEY = /^(id|playerId|teamId|leagueId|seasonId|rosterId)$/;
const PLAYER_COLUMN = /(^|\.)(playerName|player|scorer|name)$/i;

const isObject = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const clean = (s: string) => s.replace(EMAIL, "[email]");

function cell(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "number") return String(Math.round(v * 100) / 100);
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return clean(s).replace(/[\n|]+/g, " ").slice(0, 300);
}

/**
 * GPS rows use storage names. Give them the names and units the charts use, and
 * add a whole-match row where only halves or thirds were recorded.
 */
function labelGps(data: unknown): unknown {
  if (!Array.isArray(data)) return data;
  const rows = data as (Row & { playerName: string; splitName?: string | null })[];
  const matches = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.playerName}|${row.round}|${row.year}|${row.tags}`;
    const list = matches.get(key) ?? [];
    list.push(row);
    matches.set(key, list);
  }
  const derived = [...matches.values()].flatMap(group => {
    if (group.some(r => canonicalGpsMatchSplit(r.splitName) === "game")) return [];
    try {
      return matchPeriodRows(group).filter(r => r.splitName === "game");
    } catch {
      return []; // duplicate or mixed periods: leave the rows as they are
    }
  });
  return [...rows, ...derived].map(({ sprintDistanceM, distanceZone5Km, ...row }) => ({
    ...row,
    "High Speed Metres over 18 km/h": sprintDistanceM,
    "Very High Speed Metres (VHS) over 25 km/h":
      typeof distanceZone5Km === "number" ? distanceZone5Km * 1000 : null,
    "Top Speed km/h": typeof row.topSpeedMs === "number" ? row.topSpeedMs * 3.6 : null,
  }));
}

/** Flattens any response shape into named tables, one per list. */
function collect(path: string, value: unknown, parent: Row, tables: Map<string, Row[]>, depth: number) {
  if (depth > 6 || value == null) return;
  const items = Array.isArray(value) ? value : [value];
  for (const item of items) {
    const row: Row = { ...parent };
    const nested: [string, unknown][] = [];
    if (!isObject(item)) row.value = item;
    else for (const [key, v] of Object.entries(item)) {
      if (SKIP_KEY.test(key) || NOISE_KEY.test(key)) continue;
      if (Array.isArray(v) && v.some(x => typeof x === "object")) nested.push([key, v]);
      else if (isObject(v)) {
        // Small objects (per-row metrics) stay on their row; big ones get a table.
        const parts = Object.entries(v);
        if (parts.every(([, x]) => x == null || typeof x !== "object")) {
          for (const [k, x] of parts) if (!SKIP_KEY.test(k)) row[`${key}.${k}`] = x;
        } else nested.push([key, v]);
      } else row[key] = v;
    }
    if (Object.keys(row).length > Object.keys(parent).length) {
      const list = tables.get(path) ?? [];
      list.push(row);
      tables.set(path, list);
    }
    if (nested.length) {
      const labels: Row = { ...parent };
      if (isObject(item)) for (const [k, v] of Object.entries(item)) {
        if (PARENT_LABEL.test(k) && (typeof v === "string" || typeof v === "number")) labels[`of.${k}`] = v;
      }
      for (const [key, v] of nested) collect(`${path}.${key}`, v, labels, tables, depth + 1);
    }
  }
}

/**
 * Per-player figures calculated from every row, so season-wide questions stay
 * correct when a table is too long to include whole.
 */
function summarise(all: Row[], limit: number): string {
  // Where there are whole-match rows, halves and thirds are only detail.
  const whole = all.filter(r => Object.entries(r).some(([k, v]) => /splitName$/i.test(k) && v === "game"));
  const rows = whole.length ? whole : all;
  const columns = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const player = columns.find(c => PLAYER_COLUMN.test(c) && rows.some(r => typeof r[c] === "string"));
  if (!player) return "";
  // Never pool whole-game rows with halves or thirds.
  const groupBy = [player, ...columns.filter(c => /splitName$|^tags$|^year$|^part$/i.test(c))];
  const numeric = columns.filter(c => rows.some(r => typeof r[c] === "number" && r[c] !== 0));
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = groupBy.map(c => cell(row[c])).join("|");
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const scope = whole.length ? "ALL whole-match rows" : "ALL rows";
  const head = [`Summary of ${scope} by player (complete). Each value is total/highest; for speeds and rates use the highest.`,
    [...groupBy, "rows", ...numeric].join("|")];
  let used = head.join("\n").length;
  const lines: string[] = [];
  for (const [key, list] of groups) {
    const values = numeric.map(c => {
      const v = list.map(r => r[c]).filter((x): x is number => typeof x === "number");
      return v.length ? `${cell(v.reduce((a, b) => a + b, 0))}/${cell(Math.max(...v))}` : "";
    });
    const line = [key, list.length, ...values].join("|");
    if (used + line.length + 1 > limit) break;
    used += line.length + 1;
    lines.push(line);
  }
  if (lines.length < groups.size) head[0] = `Summary by player: INCOMPLETE, ${lines.length} of ${groups.size} groups. Each value is total/highest.`;
  return [...head, ...lines].join("\n");
}

/** One table within its share of the budget; rows matching the screen go first. */
function render(name: string, rows: Row[], screen: string, limit: number): string {
  const columns = [...new Set(rows.flatMap(r => Object.keys(r)))]
    .filter(c => rows.some(r => cell(r[c]) !== ""));
  const constant = rows.length > 1 ? columns.filter(c => rows.every(r => cell(r[c]) === cell(rows[0][c]))) : [];
  const varying = columns.filter(c => !constant.includes(c));
  const relevance = (r: Row) => Object.values(r)
    .filter(v => typeof v === "string" && v.length > 1 && screen.includes(v)).length;
  const ordered = rows.map((r, i) => ({ r, i, score: relevance(r) })).sort((a, b) => b.score - a.score || a.i - b.i);
  const head = [`### ${name}`, ...constant.map(c => `${c} (all rows): ${cell(rows[0][c])}`), varying.join("|")];
  const full = rows.reduce((sum, r) => sum + varying.reduce((n, c) => n + cell(r[c]).length + 1, 0), 0);
  const summary = full + head.join("\n").length > limit ? summarise(rows, Math.floor(limit * 0.9)) : "";
  let used = head.join("\n").length + summary.length + 60;
  const lines: string[] = [];
  for (const { r } of ordered) {
    const line = varying.map(c => cell(r[c])).join("|");
    if (used + line.length + 1 > limit) break;
    used += line.length + 1;
    lines.push(line);
  }
  if (lines.length < rows.length) head.splice(1, 0, `INCOMPLETE: ${lines.length} of ${rows.length} rows included.`);
  return [...(summary ? [`### ${name} — summary`, summary] : []), ...head, ...lines].join("\n");
}

export function screenSnapshot(
  screenText: string, queries: readonly { key: readonly unknown[]; data: unknown }[], page: string,
): string {
  const text = clean(screenText).replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").trim();
  const tables = new Map<string, Row[]>();
  for (const { key, data } of queries) {
    const name = String(key[0] ?? "");
    if (data === undefined || SKIP_QUERY.test(name)) continue;
    const params = isObject(key[1]) ? ` ${JSON.stringify(key[1])}` : "";
    collect(`${name}${params}`, name === "/api/gps-sessions" ? labelGps(data) : data, {}, tables, 0);
  }
  // Small tables first, so what they leave unused flows to the big ones.
  const sized = [...tables].map(([name, rows]) => ({ name, rows, size: JSON.stringify(rows).length }))
    .sort((a, b) => a.size - b.size);
  let remaining = SCREEN_DATA_LIMIT;
  const blocks = sized.map((t, i) => {
    const block = render(t.name, t.rows, text, Math.floor(remaining / (sized.length - i)));
    remaining -= block.length;
    return block;
  });
  const shown = text.length > SCREEN_TEXT_LIMIT ? `${text.slice(0, SCREEN_TEXT_LIMIT)}\nINCOMPLETE: screen text cut off.` : text;
  return `Page: ${page}\n\n## Visible on screen\n${shown}\n\n## Data loaded for this page\n${blocks.join("\n\n")}`;
}
