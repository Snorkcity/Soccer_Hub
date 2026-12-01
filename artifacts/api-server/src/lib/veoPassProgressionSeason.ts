import type { VeoPassProgression, VeoPassProgressionCounts, VeoSeasonPassProgression, VeoSeasonPassPlayer } from "@workspace/api-zod";
import { emptyPassProgressionCounts } from "./veoPassProgression";

/** Combine event counts; averages are weighted by their real event denominators. */
export function sumPassProgressionCounts(rows: VeoPassProgressionCounts[]): VeoPassProgressionCounts {
  const out = emptyPassProgressionCounts();
  let length = 0, lengthCount = 0, entryLength = 0, entryCount = 0;
  for (const row of rows) {
    for (const key of Object.keys(out) as Array<keyof VeoPassProgressionCounts>) {
      if (key !== "averageLengthMetres" && key !== "averageEntryLengthMetres")
        out[key] = (out[key] ?? 0) + (row[key] ?? 0);
    }
    if (row.averageLengthMetres != null) { length += row.averageLengthMetres * row.located; lengthCount += row.located; }
    if (row.averageEntryLengthMetres != null) { entryLength += row.averageEntryLengthMetres * row.finalThirdEntries; entryCount += row.finalThirdEntries; }
  }
  out.averageLengthMetres = lengthCount ? length / lengthCount : null;
  out.averageEntryLengthMetres = entryCount ? entryLength / entryCount : null;
  // Older stored evidence without the model must not silently become a zero.
  if (rows.some(r => r.progressiveCompleted == null || r.progressiveGainMetres == null)) {
    delete out.progressiveCompleted;
    delete out.progressiveGainMetres;
  }
  return out;
}

export interface SeasonPassEvidence {
  id: number;
  veoMatchId: string;
  opponent: string | null;
  startsAt: string | null;
  title: string | null;
  progression: VeoPassProgression;
  identities: Map<string, { key: string; name: string; linkedIdentity: boolean }>;
}

export function aggregatePassProgressionSeason(
  leagueId: number, year: string, focusTeamName: string, records: SeasonPassEvidence[],
): VeoSeasonPassProgression {
  const available = records.filter(r => r.progression.available);
  const players = new Map<string, VeoSeasonPassPlayer>();
  for (const record of available) {
    for (const player of record.progression.players.filter(p => p.side === "own")) {
      const identity = record.identities.get(player.key);
      const key = identity?.key ?? `own:match:${record.veoMatchId}:${player.key}`;
      let row = players.get(key);
      if (!row) {
        row = { key, name: identity?.name ?? player.name, linkedIdentity: identity?.linkedIdentity ?? false,
          matchCount: 0, counts: emptyPassProgressionCounts(), matches: [] };
        players.set(key, row);
      }
      const existing = row.matches.find(m => m.veoMatchId === record.veoMatchId);
      if (existing) existing.counts = sumPassProgressionCounts([existing.counts, player.counts]);
      else row.matches.push({ id: record.id, veoMatchId: record.veoMatchId, title: record.title,
        opponent: record.opponent, startsAt: record.startsAt, available: true, counts: player.counts });
    }
  }
  for (const row of players.values()) {
    row.counts = sumPassProgressionCounts(row.matches.map(m => m.counts));
    row.matchCount = row.matches.length;
  }
  return {
    leagueId, year, focusTeamName, coverageCount: available.length, totalCount: records.length,
    own: sumPassProgressionCounts(available.map(r => r.progression.own)),
    opponent: sumPassProgressionCounts(available.map(r => r.progression.opponent)),
    unassigned: sumPassProgressionCounts(available.map(r => r.progression.unassigned)),
    matches: records.map(r => ({ id: r.id, veoMatchId: r.veoMatchId, opponent: r.opponent,
      startsAt: r.startsAt, title: r.title, available: r.progression.available, counts: r.progression.own })),
    players: [...players.values()].sort((a, b) => b.counts.finalThirdEntries - a.counts.finalThirdEntries
      || b.counts.completedForward - a.counts.completedForward || a.name.localeCompare(b.name)),
  };
}
