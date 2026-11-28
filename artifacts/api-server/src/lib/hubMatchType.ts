/** A coach-entered R-style ID must not make a friendly count for points. */
export function isCompetitiveMatch(match: { matchType?: string | null }) {
  return (match.matchType ?? "competitive") === "competitive";
}
