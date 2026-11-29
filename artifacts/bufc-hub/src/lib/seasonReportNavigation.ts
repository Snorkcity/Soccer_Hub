type SeasonScope = { id: number; leagueId: number; year: string };

/** Never send a specialist view to a different competition or campaign. */
export function seasonReportDestination({
  leagueId, year, view, seasons, canAccess,
}: {
  leagueId: number | null;
  year: string | null | undefined;
  view: 'team' | 'player';
  seasons: SeasonScope[];
  canAccess: (leagueId: number, module: 'season-report', year: string) => boolean;
}): string | null {
  if (leagueId == null || !year) return null;
  const season = seasons.find(s => s.leagueId === leagueId && s.year === year);
  if (!season || !canAccess(leagueId, 'season-report', year)) return null;
  return `/season-report?${new URLSearchParams({ view, seasonId: String(season.id) })}`;
}
