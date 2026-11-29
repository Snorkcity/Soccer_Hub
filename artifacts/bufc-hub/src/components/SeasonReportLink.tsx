import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useActiveLeague } from '@/contexts/LeagueContext';
import { useLeagueModules } from '@/hooks/useLeagueModules';
import { seasonReportDestination } from '@/lib/seasonReportNavigation';

export function SeasonReportLink({ view = 'team', year, children }: {
  view?: 'team' | 'player'; year?: string; children?: ReactNode;
}) {
  const { activeLeagueId, activeSeason, seasonOptions } = useActiveLeague();
  const { hasModule } = useLeagueModules();
  const href = seasonReportDestination({
    leagueId: activeLeagueId, year: year ?? activeSeason?.year,
    view, seasons: seasonOptions, canAccess: hasModule,
  });
  if (!href) return null;
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={href} data-testid={`link-season-report-${view}`}>
        {children ?? `${view === 'player' ? 'Player' : 'Team'} season report`}
        <ArrowUpRight className="ml-2 h-4 w-4" aria-hidden="true" />
      </Link>
    </Button>
  );
}
