/** Provider team IDs are not Hub team IDs. Bridge them only through saved,
 * linked matches in the same campaign; conflicting links prove no ownership. */
export function unlinkedFootballRecordingBelongsToTeam(
  source: { teamId: string; campaignYear: string } | null,
  teamId: number,
  year: string,
  linkedProofs: Array<{ teamId: number; campaignYear: string; sourceTeamId: string | null }>,
): boolean {
  if (!source?.teamId || source.campaignYear !== year) return false;
  const owners = new Set(linkedProofs.filter(p => p.campaignYear === year && p.sourceTeamId === source.teamId).map(p => p.teamId));
  return owners.size === 1 && owners.has(teamId);
}
