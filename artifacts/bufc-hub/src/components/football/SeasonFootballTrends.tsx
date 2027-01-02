// Season Report — Player view: match-by-match season story in charts.
// Observed values only: nulls stay gaps (no connectNulls, no zero-fill, no
// interpolation), counts and metres never share an axis. Per 90 is an optional view per chart.
import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts';
import type { FootballSeasonPlayer } from '@workspace/api-client-react';
import { ChartExplainer } from '@/components/ChartExplainer';
import { JumpNav } from '@/components/football/ReportSections';
import { buildFootballSeasonTrends, per90, PER90_MIN_MINUTES, type FootballTrendGroup, type FootballTrendPoint } from '@/lib/footballSeasonTrends';

const COLORS = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))'];
const DASH = ['', '6 4', '2 3'];
const DAY = 86_400_000;
const fmtDate = (t: number, year = false) => new Date(t).toLocaleDateString('en-AU', {
  timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}),
});
const fmtVal = (v: number, unit: FootballTrendGroup['unit']) =>
  unit === 'metres' ? `${Number.isInteger(v) ? v : v.toFixed(1)} m` : `${Number.isInteger(v) ? v : v.toFixed(1)}`;

function ticksFor(ts: number[]) {
  const uniq = [...new Set(ts)];
  if (uniq.length <= 6) return uniq;
  const step = (uniq.length - 1) / 5;
  return Array.from({ length: 6 }, (_, i) => uniq[Math.round(i * step)]);
}

export function SeasonFootballTrends({ player, totalMatches }: { player: FootballSeasonPlayer; totalMatches: number }) {
  const { points, groups, undatedMatches } = useMemo(() => buildFootballSeasonTrends(player), [player]);
  const dates = points.map(p => p.timestamp);
  const sharedDates = points.length - new Set(dates).size;
  const withData = groups.filter(g => g.hasData);
  const empty = groups.filter(g => !g.hasData);

  return (
    <section className="space-y-4 min-w-0" data-testid="section-player-trends" aria-label={`${player.name} season trends`}>
      <header className="rounded-lg border bg-muted/30 p-4">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-primary">Season story</p>
        <h3 className="mt-1 text-xl font-semibold break-words" data-testid="text-trends-player">{player.name}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Each point is one recorded match, placed on its real date. Gaps mean the value was not recorded, not zero.
        </p>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Stat label="Dated matches charted" value={points.length} testId="text-trends-dated" />
          <Stat label="Matches in scope" value={totalMatches} testId="text-trends-scope" />
          {undatedMatches > 0 && <Stat label="Undated, not charted" value={undatedMatches} testId="text-trends-undated" />}
          {points.length > 0 && (
            <div><dt className="text-xs text-muted-foreground">Span</dt>
              <dd className="font-mono tabular-nums" data-testid="text-trends-span">
                {fmtDate(dates[0], true)}{dates.length > 1 && dates[dates.length - 1] !== dates[0] ? ` – ${fmtDate(dates[dates.length - 1], true)}` : ''}
              </dd></div>
          )}
        </dl>
        {undatedMatches > 0 && (
          <p className="mt-2 text-xs text-muted-foreground" data-testid="text-trends-undated-note">
            {undatedMatches} match{undatedMatches === 1 ? ' has' : 'es have'} no calendar date, so {undatedMatches === 1 ? 'it is' : 'they are'} left out of the timeline rather than placed at a guessed position. See the match history table.
          </p>
        )}
        {sharedDates > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            Some matches share a date; their points sit on the same vertical line. The tooltip lists each match on that date separately.
          </p>
        )}
        {points.length === 1 && (
          <p className="mt-1 text-xs text-muted-foreground">Only one dated match: the charts are a snapshot, not a trend.</p>
        )}
      </header>

      {withData.length > 1 && <JumpNav items={withData.map(group => ({
        id: `sr-player-${group.key}`,
        label: ({
          attacking: 'Attacking', attempts: 'Box shots', passing: 'Passing',
          forward: 'Forward passes', penetration: 'Final third', defending: 'Defending',
          duels: 'Duels', direction: 'Direction', distance: 'Pass length',
        } as Record<string, string>)[group.key] ?? group.title,
      }))} />}

      {points.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground" data-testid="text-trends-empty">
          No dated match records for this player, so there is no season timeline to draw.
        </p>
      ) : withData.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground" data-testid="text-trends-no-values">
          {points.length} dated match{points.length === 1 ? '' : 'es'} found, but none record a chartable value for these metrics.
        </p>
      ) : (
        <ol className="space-y-4">
          {withData.map((g, i) => (
            <li key={g.key}><TrendChart group={g} points={points} index={i + 1} totalMatches={totalMatches} undated={undatedMatches} /></li>
          ))}
        </ol>
      )}

      {points.length > 0 && empty.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="text-trends-unrecorded">
          Not recorded in any dated match: {empty.map(g => g.title.toLowerCase()).join('; ')}.
        </p>
      )}
    </section>
  );
}

function Stat({ label, value, testId }: { label: string; value: number; testId: string }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-mono tabular-nums" data-testid={testId}>{value}</dd></div>;
}

function TrendChart({ group, points, index, totalMatches, undated }: {
  group: FootballTrendGroup; points: FootballTrendPoint[]; index: number; totalMatches: number; undated: number;
}) {
  const metrics = group.metrics;
  const isMetres = group.unit === 'metres';
  const [wantsPer90, setPer90] = useState(false);
  // Pass lengths are already averages, so they have no per-90 view.
  const canPer90 = !isMetres && points.some(p => metrics.some(m => per90(p.values[m.key], p.minutes) != null));
  const rate = wantsPer90 && canPer90;
  const shown = (p: FootballTrendPoint, key: string) => rate ? per90(p.values[key], p.minutes) : p.values[key];
  const leftOut = rate ? points.filter(p => metrics.some(m => p.values[m.key] != null) && metrics.every(m => shown(p, m.key) == null)).length : 0;
  const ts = points.map(p => p.timestamp);
  const min = ts[0], max = ts[ts.length - 1];
  const pad = max === min ? 7 * DAY : Math.max(DAY, (max - min) * 0.03);
  const observed = Math.max(...metrics.map(m => m.observedMatches));
  const sources = [...new Set(metrics.flatMap(m => m.sources))];
  const coverage = metrics.map(m => `${m.label}: ${m.observedMatches} of ${points.length} dated matches`).join('; ');

  const explanation = {
    shows: `${group.title} for this player in each dated match, plotted in date order on a true calendar scale (${isMetres ? 'metres' : rate ? 'actions per 90 minutes' : 'action counts'}). Coverage — ${coverage}. ${totalMatches} matches are in scope${undated ? `; ${undated} undated match${undated === 1 ? ' is' : 'es are'} not charted` : ''}.`,
    read: `Left to right is time; horizontal spacing reflects real gaps between matches. Each dot is one observed match value; lines only join consecutive recorded matches, and a break means the value was missing in between. ${metrics.length > 1 ? 'Line colour and dash pattern identify each metric. ' : ''}Hover or tap a dot for opponent, date, exact value and source.`,
    caution: `${observed <= 1 ? 'A single point is a snapshot, not a trend. ' : observed < 4 ? 'Very few observations: treat any apparent direction as tentative. ' : ''}${isMetres ? 'Averages are per match passes, not distance covered. ' : rate ? `Per 90 = count × 90 ÷ minutes. Minutes are the Hub\'s recorded minutes, otherwise Veo tracked time (an estimate that can be well out). Matches under ${PER90_MIN_MINUTES} minutes or with no minutes are left out. Not adjusted for role or opponent. ` : 'These are raw counts, not adjusted for minutes played, role or opponent. '}Values are observed camera/Hub records (${sources.join(', ') || 'source unknown'}) and can miss or mislabel events. Missing values are not zero, and charting a match does not confirm an appearance.`,
  };

  if (group.key === "forward") explanation.shows += " Progressive passes are completed forward passes gaining more than 20/15/10 m from defensive/middle/attacking starting thirds, on a nominal 105 m pitch. This is not total pass length, a role classification, or proof of a line break.";
  if (group.key === "duels") explanation.caution += " Veo records duel involvements here, not a verified won/lost result.";

  return (
    <article id={`sr-player-${group.key}`} className="scroll-mt-20 rounded-lg border bg-card p-3 sm:p-4 min-w-0" data-testid={`chart-trend-${group.key}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[11px] text-muted-foreground tabular-nums">{String(index).padStart(2, '0')} · {isMetres ? 'metres' : rate ? 'per 90 minutes' : 'counts'}</p>
          <h4 className="text-base font-semibold break-words">{group.title}</h4>
        </div>
        <div className="flex shrink-0 items-start gap-2">
          {!isMetres && (
            <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="group" aria-label={`${group.title} view`}>
              {[false, true].map(v => (
                <button key={String(v)} type="button" aria-pressed={rate === v} disabled={v && !canPer90} onClick={() => setPer90(v)}
                  title={v && !canPer90 ? `Needs a match with at least ${PER90_MIN_MINUTES} recorded minutes` : undefined}
                  data-testid={`button-${v ? 'per90' : 'total'}-${group.key}`}
                  className={`rounded px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 ${rate === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                  {v ? 'Per 90' : 'Total'}
                </button>
              ))}
            </div>
          )}
          <ChartExplainer title={group.title} explanation={explanation} className="-mr-2 -mt-1" />
        </div>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {metrics.map((m, i) => (
          <li key={m.key} className="flex items-center gap-1.5" data-testid={`legend-${group.key}-${m.key}`}>
            <svg width="22" height="8" aria-hidden="true"><line x1="0" y1="4" x2="22" y2="4" stroke={COLORS[i % 3]} strokeWidth="2.5" strokeDasharray={DASH[i % 3]} /></svg>
            <span>{m.label}</span>
            <span className="text-muted-foreground tabular-nums">({m.observedMatches}/{points.length})</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 h-56 sm:h-64 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 12, bottom: 4, left: -8 }}>
            <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="timestamp" type="number" scale="time" domain={[min - pad, max + pad]}
              ticks={ticksFor(ts)} tickFormatter={t => fmtDate(t)} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              stroke="hsl(var(--border))" minTickGap={12} />
            <YAxis allowDecimals={isMetres || rate} domain={[0, 'auto']} width={44}
              tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} stroke="hsl(var(--border))"
              label={isMetres ? { value: 'm', position: 'insideTopLeft', offset: 10, fill: 'hsl(var(--muted-foreground))', fontSize: 11 } : undefined} />
            <Tooltip content={<TrendTooltip group={group} points={points} rate={rate} />} cursor={{ stroke: 'hsl(var(--primary))', strokeOpacity: 0.3 }} />
            {metrics.map((m, i) => (
              <Line key={m.key} dataKey={(p: FootballTrendPoint) => shown(p, m.key)} name={m.label}
                type="linear" connectNulls={false} isAnimationActive={false}
                stroke={COLORS[i % 3]} strokeWidth={2} strokeDasharray={DASH[i % 3]}
                dot={{ r: 4, fill: COLORS[i % 3], strokeWidth: 0 }} activeDot={{ r: 6 }} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {leftOut > 0 && <p className="mt-1 text-xs text-muted-foreground">{leftOut} match{leftOut === 1 ? '' : 'es'} left out: under {PER90_MIN_MINUTES} minutes or no minutes recorded.</p>}
      {observed <= 1 && <p className="mt-1 text-xs text-muted-foreground">One observed match: a snapshot, not a trend.</p>}
    </article>
  );
}

function TrendTooltip({ active, payload, group, points, rate }: TooltipProps<number, string> & { group: FootballTrendGroup; points: FootballTrendPoint[]; rate: boolean }) {
  const p = payload?.[0]?.payload as FootballTrendPoint | undefined;
  if (!active || !p) return null;
  const matches = points.filter(match => match.timestamp === p.timestamp);
  return (
    <div className="max-w-[16rem] rounded-md border bg-popover p-2.5 text-xs shadow-md">
      <p className="text-muted-foreground">{fmtDate(p.timestamp, true)}</p>
      {matches.map(match => <div key={match.key} className="mt-2 border-t pt-2">
      <p className="font-semibold break-words">v {match.opponent}</p>
      <p className="text-muted-foreground">{match.minutes == null ? 'Minutes not recorded'
        : `${Math.round(match.minutes)} min · ${match.minutesSource === 'hub' ? 'Hub record' : 'Veo estimate'}`}</p>
      <ul className="mt-1.5 space-y-1">
        {group.metrics.map((m, i) => {
          const v = match.values[m.key];
          return (
            <li key={m.key}>
              <span className="inline-block h-2 w-2 rounded-full mr-1.5" style={{ background: COLORS[i % 3] }} />
              {m.label}: <span className="font-mono tabular-nums">{v == null ? 'Not recorded' : fmtVal(v, group.unit)}</span>
              {rate && per90(v, match.minutes) != null && <span className="font-mono tabular-nums"> · {per90(v, match.minutes)!.toFixed(1)} per 90</span>}
              {v != null && group.unit === 'actions' && <span className="text-muted-foreground"> actions</span>}
              <div className="pl-3.5 text-[10px] text-muted-foreground break-words">{v == null ? 'No value, not zero' : match.sources[m.key]}</div>
            </li>
          );
        })}
      </ul>
      </div>)}
    </div>
  );
}
