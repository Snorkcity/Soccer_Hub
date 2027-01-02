import type { FootballSeasonEvidence, FootballPlayerMetric, FootballSeasonPlayer, VeoReportBadge } from "@workspace/api-zod";
import type { FootballFacts } from "./footballReportFacts";

export interface FootballSeasonMatchEvidence {
  key: string;
  opponent: string | null;
  date: string | null;
  badges: VeoReportBadge[];
  facts?: FootballFacts;
  minutes?: Map<string, { value: number; source: "hub" | "veo" }>;
  passSamples?: Map<string, { located: number; finalThirdEntries: number }>;
}

/** Sum only observed player values, and divide only by proven appearances in
 * those same observed matches. A camera row alone never proves an appearance. */
export function aggregateFootballSeason(records: FootballSeasonMatchEvidence[]): FootballSeasonEvidence {
  const players = new Map<string, FootballSeasonPlayer>();
  const appearances = new Map<string, Set<string>>();
  const knownAppearances = new Map<string, boolean>();
  const weighted = new Map<string, { sum: number; samples: number }>();
  for (const record of records) {
    const entries = new Map<string, { name: string; linkedIdentity: boolean; metrics: FootballPlayerMetric[] }>();
    for (const badge of record.badges) {
      for (const p of badge.breakdown?.players ?? []) {
        const row = entries.get(p.key) ?? { name: p.name, linkedIdentity: p.linkedIdentity, metrics: [] };
        const appeared = record.facts?.players.find(f => f.key === p.key)?.appearance === true;
        const isAverage = badge.key === "averageLengthMetres" || badge.key === "averageEntryLengthMetres";
        const samples = isAverage ? record.passSamples?.get(p.key)?.[badge.key === "averageLengthMetres" ? "located" : "finalThirdEntries"] ?? 0 : 0;
        if (isAverage) {
          const key = `${p.key}\0${badge.key}`;
          const accumulated = weighted.get(key) ?? { sum: 0, samples: 0 };
          accumulated.sum += p.value * samples; accumulated.samples += samples; weighted.set(key, accumulated);
        }
        const existing = row.metrics.find(m => m.key === badge.key);
        if (existing) {
          existing.value = (existing.value ?? 0) + p.value;
          existing.perAppearance = appeared ? existing.value : null;
        } else row.metrics.push({ key: badge.key, label: badge.label, value: p.value,
          source: `${badge.source}${isAverage ? ` · ${samples} pass samples` : ""}`, observedMatches: 1, perAppearance: !isAverage && appeared ? p.value : null });
        entries.set(p.key, row);
      }
    }
    for (const p of record.facts?.players ?? []) {
      if (!entries.has(p.key)) entries.set(p.key, { name: p.name, linkedIdentity: p.linkedIdentity, metrics: [] });
      if (p.appearance != null) knownAppearances.set(p.key, true);
      if (p.appearance) {
        const seen = appearances.get(p.key) ?? new Set<string>();
        seen.add(record.key); appearances.set(p.key, seen);
      }
    }
    for (const [key, entry] of entries) {
      const player = players.get(key) ?? { key, name: entry.name, linkedIdentity: entry.linkedIdentity,
        appearances: null, metrics: [], matches: [] };
      const minutes = record.minutes?.get(key);
      player.matches.push({ key: record.key, opponent: record.opponent, date: record.date, metrics: entry.metrics,
        minutes: minutes?.value ?? null, minutesSource: minutes?.source ?? null });
      players.set(key, player);
    }
  }
  for (const p of players.values()) {
    p.appearances = knownAppearances.has(p.key) ? appearances.get(p.key)?.size ?? 0 : null;
    const keys = new Set(records.flatMap(r => r.badges.map(b => b.key)));
    for (const key of keys) {
      const rows = p.matches.flatMap(m => m.metrics.filter(v => v.key === key && v.value != null));
      const label = records.flatMap(r => r.badges).find(b => b.key === key)!.label;
      const observed = rows.length;
      const average = weighted.get(`${p.key}\0${key}`);
      p.metrics.push({ key, label, value: average ? average.samples ? average.sum / average.samples : null
        : observed ? rows.reduce((s, v) => s + v.value!, 0) : null,
        observedMatches: observed,
        // Do not drop unproven-appearance observations from the numerator.
        perAppearance: observed && rows.every(v => v.perAppearance != null)
          ? rows.reduce((s, v) => s + v.value!, 0) / observed : null,
        source: average ? `Veo pass events · weighted by ${average.samples} located pass samples; nominal pitch geometry where provider length is absent.`
          : [...new Set(rows.map(v => v.source))].join(" + ") || "Unavailable" });
    }
    p.matches.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.key.localeCompare(b.key));
  }
  return { totalMatches: records.length, players: [...players.values()].sort((a, b) => a.name.localeCompare(b.name)),
    note: "Confirmed Hub goals and assists take precedence. Veo action summaries and pass events retain separate coverage. Totals include observed values only; unavailable is not zero. Per appearance uses only the same matches with a value and a confirmed Hub appearance, and is unavailable if any observed match lacks that evidence. Per-90 chart views use recorded Hub minutes, otherwise Veo tracked time, which is an estimate. One saved recording per linked match (latest matching recording) is used; shirt-only identities remain match-scoped." };
}
