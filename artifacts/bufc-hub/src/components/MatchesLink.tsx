import { Link } from "wouter";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveLeague } from "@/contexts/LeagueContext";
import { useLeagueModules } from "@/hooks/useLeagueModules";

export function MatchesLink({ matchRowId, club, matchId }: {
  matchRowId?: number | null; club?: string; matchId?: string;
}) {
  const { activeLeagueId } = useActiveLeague();
  const { hasModule } = useLeagueModules();
  if (activeLeagueId == null || !hasModule(activeLeagueId, "season-stats")) return null;
  const params = new URLSearchParams();
  if (matchRowId != null) params.set("matchRowId", String(matchRowId));
  if (club) params.set("club", club);
  if (matchId) params.set("matchId", matchId);
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={`/matches${params.size ? `?${params}` : ""}`}>
        <ClipboardList className="mr-2 h-4 w-4" />Matches &amp; reports
      </Link>
    </Button>
  );
}
