---
name: Football Match Report
description: Season Stats "Match Report" tab — /analytics/match-report endpoint, score orientation gotcha, insight conventions
---

# Football Match Report

## Match-first product direction

Matches is the shared home for individual games across the selected competition, not a GPS-only or Veo-only report area. Default to the authenticated coach's own club, while allowing research into every recorded club's games, recent lineups and form scorers.

**Why:** the coach approved this as a long-missing part of the app: they want to research opposition with their own eyes, while Belconnen's games have deeper GPS/Veo evidence. They should not need Opponent Insights just to find their own results.

**How to apply:** reuse the existing football/scouting report and source-selection rules rather than creating a competing report. Keep source-specific tools specialised. Recorded squad usage is evidence, not a predicted lineup; incomplete data must remain explicit.

Open individual matches as full-width reading views, with a way back to the match list rather than permanently reserving a list column beside the report.

**Why:** the coach found the report squeezed down the right side and asked to improve its display. Keep the approved general tablet text size unchanged.

Put Recorded squad immediately above Player statistics at the bottom of the match report; keep the remaining sections in their existing order.

**Why:** the coach explicitly requested this reading order, superseding the earlier choice to promote player statistics near the top.

- Server-computed: GET /analytics/match-report (teamId, seasonId, matchRowId = matches row id) in `artifacts/api-server/src/routes/analytics.ts`; UI is `artifacts/bufc-hub/src/components/MatchReportTab.tsx`, 4th tab in SeasonStats.
- **half_score / full_score are stored HOME–AWAY, not us–them.** Derive orientation by matching full_score against goalsScored/goalsConceded, flip the half score the same way; skip HT insights when ambiguous. Getting this wrong produced "came from 1–6 down to win" on an 8–1 away win.
- **Why:** match_id encodes home/away (R17-TUG-BEL = away), the scores follow the fixture, but goalsScored/Conceded are already us-centric.
- Season-to-date context deliberately uses matchDate <= this match's date for league tally/ladder ("after this round" — same-day fixtures across the league included). Our own team ordering tie-breaks by row id.
- Conceded goal rows show opponent scorer if recorded, else scorerTeam club name; own goals in our favour keep scorer "OG" with no note.
- Insight/notes conventions Scott saw and liked: brace/hat-trick, "N for the season", league scorer rank (from league_goals, OG excluded), clean-sheet streak with named started back line (position ∈ GK/CB/LB/RB/LWB/RWB/DM), HT swing, win/unbeaten streaks, ladder line.
- GPS block: match GPS by team_id + season YEAR (text) + round IN [R#, R#-1sts], split_name='game'. Do NOT filter by gps_sessions.league_id — historical uploads carry league stamp 1 while newer seasons use their own league ids. gps_player_positions IS keyed by canonical names (aliases resolve raw→canonical first).
- Previous meetings + passes-per-shot insight live in the same endpoint; meeting summary must count draws separately (w/d/l), not just wins/losses.
- Save/download/email mirrors the GPS report trio: saved rows in `match_reports` (league-private, writes module-scoped to data-entry; reads open to league members), dark PPTX in `matchReportPptx.ts` (same palette as teamGpsMatchReport). Coach emails share the `gps_coach_emails` table under squad bucket "Football" but via football-own endpoints `/match-report-coach-emails` + `/match-report-email` (data-entry gated, admin-only) so clubs without the GPS module can still email — don't route football emails through the gps-prefixed endpoints.
- Dribl-era matches (R16+ in season 4) have no possession/shots/passes — tiles with null values are filtered out server-side; don't "fix" that by zero-filling.
- **Scouting variant (Opponent Insights → Match Report sub-tab):** slimmed per-club report from league tables only (no GPS/possession); reuses the same response shape (tiles empty, gps/ballUse null) and the same dark PPTX deck via a `subjectClub` variant. Scouting semantics FLIP: their high scoring share = threat (amber/red), their high conceding share = our opening (green). Half-time score is oriented to the subject club, same as the scoreline.

- Report goals carry optional typeLabel; goalDna.dayInsights (max 3, team route only): partnerships/streaks/head-to-head DNA mix — new optional fields stay OUT of yaml required for saved-jsonb back-compat. Season-mix benchmark box is its own bottom card.
