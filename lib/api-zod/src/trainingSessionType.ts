/** Where a training session sits in the week, so output is read in context. */
export const TRAINING_SESSION_TYPES = [
  { id: "high", label: "High load", short: "High", minutes: 90,
    note: "High-load session: compare its running and high-speed output with other high-load sessions." },
  { id: "normal", label: "Normal session", short: "Normal", minutes: 90,
    note: "Normal session: compare its output with other normal sessions." },
  { id: "md_plus_2", label: "Match day +2", short: "MD+2", minutes: 90,
    note: "Match day +2: lower running and high-speed output is expected two days after a match." },
  { id: "md_minus_2", label: "Match day −2 (match preparation)", short: "MD−2", minutes: 90,
    note: "Match day −2: match preparation, so lower output than a high-load session is expected." },
  { id: "md_minus_1", label: "Match day −1", short: "MD−1", minutes: 60,
    note: "Match day −1: a shorter session with low output is expected before a match." },
] as const;

export type TrainingSessionTypeId = (typeof TRAINING_SESSION_TYPES)[number]["id"];
export const trainingSessionType = (id: string | null | undefined) =>
  TRAINING_SESSION_TYPES.find(t => t.id === id) ?? null;
export const trainingTypeMinutes = (id: string | null | undefined): number => trainingSessionType(id)?.minutes ?? 90;

/** Sessions comparable with `session`: the same type only. An untagged session keeps the whole history. */
export function sameTypeSessions<T extends { sessionType?: string | null }>(
  sessions: readonly T[], session: { sessionType?: string | null } | null | undefined,
): T[] {
  return session?.sessionType ? sessions.filter(s => s.sessionType === session.sessionType) : [...sessions];
}

/**
 * Suggest a type from the days either side of known matches. High load and
 * normal sessions cannot be inferred from dates, so they are never suggested.
 */
export function suggestTrainingType(
  date: string, matches: readonly { date: string; opponent: string }[],
): { type: TrainingSessionTypeId; reason: string } | null {
  const day = (v: string) => Date.parse(`${v.replace(/\//g, "-").slice(0, 10)}T00:00:00Z`) / 86400000;
  const rules: [TrainingSessionTypeId, number][] = [["md_minus_1", 1], ["md_plus_2", -2], ["md_minus_2", 2]];
  for (const [type, offset] of rules) {
    const match = matches.find(m => day(m.date) - day(date) === offset);
    if (!match) continue;
    const when = new Date(day(match.date) * 86400000)
      .toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
    const gap = `${Math.abs(offset)} day${Math.abs(offset) === 1 ? "" : "s"} ${offset < 0 ? "after" : "before"}`;
    return { type, reason: `${gap} the ${when} match v ${match.opponent}` };
  }
  return null;
}
