// Season Report — Player view. Veo-attributed football evidence per player.
// Totals are counts; the charts can optionally show a per-90 rate.
import { useEffect, useMemo, useState } from 'react';
import {
  useGetVeoSeasonFootball, getGetVeoSeasonFootballQueryKey,
  VeoRecordingType, type FootballPlayerMetric,
} from '@workspace/api-client-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { SeasonFootballTrends } from '@/components/football/SeasonFootballTrends';

const TYPE_LABEL: Record<VeoRecordingType, string> = {
  competitive: 'Competitive', friendly: 'Friendly', training_game: 'Training game', unclassified: 'Unclassified',
};
const n = (v: number | null | undefined, d = 1) => (v == null ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(d));
const matchDate = (value: string | null) => {
  const parts = value?.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  return parts ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
    .toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date unknown';
};

export function SeasonFootballPlayers({ leagueId, year, teamId, seasonId }: {
  leagueId: number; year: string; teamId: number; seasonId: number;
}) {
  const [recordingType, setRecordingType] = useState<VeoRecordingType | 'all'>(VeoRecordingType.competitive);
  const [playerKey, setPlayerKey] = useState('');
  useEffect(() => { setPlayerKey(''); }, [leagueId, year, teamId, seasonId, recordingType]);

  const params = { leagueId, year, teamId, seasonId, ...(recordingType === 'all' ? {} : { recordingType }) };
  const { data, isLoading, isError, refetch } = useGetVeoSeasonFootball(params, {
    query: { queryKey: getGetVeoSeasonFootballQueryKey(params) },
  });
  const players = useMemo(() => [...(data?.players ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [data]);
  const player = players.find(p => p.key === playerKey) ?? players[0];

  return (
    <Card data-testid="section-season-players">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Player season</CardTitle>
            <CardDescription className="text-xs">Confirmed Hub goals and assists, plus source-labelled Veo actions. Appearances require a confirmed Hub appearance; camera tagging alone does not prove one.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={recordingType} onValueChange={v => setRecordingType(v as VeoRecordingType | 'all')}>
              <SelectTrigger className="w-40" data-testid="select-recording-type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {Object.values(VeoRecordingType).map(t => <SelectItem key={t} value={t}>{TYPE_LABEL[t]}</SelectItem>)}
              </SelectContent>
            </Select>
            {players.length > 0 && player && (
              <Select value={player.key} onValueChange={setPlayerKey}>
                <SelectTrigger className="w-52" data-testid="select-player"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {players.map(p => <SelectItem key={p.key} value={p.key}>{p.name}{p.linkedIdentity ? '' : ' (unlinked)'}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <div className="space-y-2"><Skeleton className="h-8 w-1/3" /><Skeleton className="h-24 w-full" /><Skeleton className="h-32 w-full" /></div>
        ) : isError ? (
          <div className="rounded-md border border-dashed p-4 text-sm flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground">Player evidence could not be loaded.</span>
            <Button size="sm" variant="outline" onClick={() => refetch()} data-testid="button-retry-players">Retry</Button>
          </div>
        ) : !player ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground" data-testid="text-players-empty">
            No player evidence for {recordingType === 'all' ? 'any' : TYPE_LABEL[recordingType].toLowerCase()} matches this season
            {data ? ` (${data.totalMatches} match${data.totalMatches === 1 ? '' : 'es'} in scope)` : ''}.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span data-testid="text-player-name" className="font-semibold">{player.name}</span>
              <span className="text-muted-foreground">Confirmed appearances: <span className="text-foreground tabular-nums" data-testid="text-appearances">{player.appearances == null ? 'Unknown' : player.appearances}</span> · {data!.totalMatches} matches in scope</span>
              {!player.linkedIdentity && <span className="text-muted-foreground">Veo name not linked to a squad player</span>}
            </div>
            <div className="min-w-0" data-testid="section-player-season-trends">
              <SeasonFootballTrends player={player} totalMatches={data!.totalMatches} />
            </div>
            <details className="rounded-md border p-3" key={`totals-${player.key}`}>
              <summary className="cursor-pointer text-sm font-medium">Season totals and source coverage</summary>
              <div className="mt-3"><MetricTable metrics={player.metrics} totalMatches={data!.totalMatches} /></div>
            </details>
            <details className="rounded-md border p-3" key={`history-${player.key}`}>
              <summary className="cursor-pointer text-sm font-medium mb-1.5">Match history and exact values</summary>
              {player.matches.length === 0 ? (
                <p className="text-xs text-muted-foreground rounded-md border border-dashed p-3">No match-level records.</p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="text-left px-2 py-1.5 font-medium">Match</th>
                        {player.metrics.map(m => <th key={m.key} className="text-right px-2 py-1.5 font-medium whitespace-nowrap">{m.label}</th>)}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {player.matches.map(mt => {
                        const byKey = new Map(mt.metrics.map(m => [m.key, m]));
                        return (
                          <tr key={mt.key} data-testid={`row-match-${mt.key}`}>
                            <td className="px-2 py-1.5 whitespace-nowrap">{mt.opponent ? `v ${mt.opponent}` : 'Opponent unknown'}<div className="text-muted-foreground">{matchDate(mt.date)}</div></td>
                            {player.metrics.map(m => <td key={m.key} className="px-2 py-1.5 text-right tabular-nums"
                              title={byKey.get(m.key)?.source ?? "Not recorded"}>{n(byKey.get(m.key)?.value)}</td>)}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          </>
        )}
        {data?.note && <p className="text-[11px] text-muted-foreground">{data.note}</p>}
      </CardContent>
    </Card>
  );
}

function MetricTable({ metrics, totalMatches }: { metrics: FootballPlayerMetric[]; totalMatches: number }) {
  if (metrics.length === 0) return <p className="text-xs text-muted-foreground rounded-md border border-dashed p-3">No metrics recorded.</p>;
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
      {metrics.map(m => (
        <div key={m.key} className="rounded-md border p-2.5 min-w-0" data-testid={`metric-${m.key}`}>
          <div className="text-xs text-muted-foreground break-words">{m.label}</div>
          <div className="text-lg font-semibold tabular-nums">{m.value == null ? <span className="text-sm text-muted-foreground">No data</span> : n(m.value)}</div>
          <div className="text-[11px] text-muted-foreground tabular-nums">{m.key.startsWith('average') ? 'Pass-weighted average, not per appearance' : `Per appearance: ${m.perAppearance == null ? 'unavailable' : n(m.perAppearance, 2)}`}</div>
          <div className="text-[11px] text-muted-foreground">Coverage: {m.observedMatches} of {totalMatches} matches</div>
          <div className="text-[11px] text-muted-foreground/80 break-words">{m.source}</div>
        </div>
      ))}
    </div>
  );
}
