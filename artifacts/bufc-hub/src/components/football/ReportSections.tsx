import type { ReactNode } from 'react';

/** Sticky chip row that scrolls to a report section. */
export function JumpNav({ items }: { items: { id: string; label: string }[] }) {
  return (
    <nav aria-label="Jump to section" data-testid="nav-season-report-sections"
      className="sticky top-0 z-20 flex min-w-0 max-w-full gap-1.5 overflow-x-auto bg-background/95 px-1 py-2 backdrop-blur">
      {items.map(i => (
        <button key={i.id} type="button" data-testid={`jump-${i.id}`}
          onClick={() => document.getElementById(i.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="min-h-9 shrink-0 whitespace-nowrap rounded-full border bg-card px-3.5 text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {i.label}
        </button>
      ))}
    </nav>
  );
}

/** Numbered section with a plain source line so every block states its evidence. */
export function ReportSection({ id, eyebrow, title, source, children }: {
  id: string; eyebrow: string; title: string; source?: string; children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-16 space-y-3 pt-2" data-testid={`section-${id}`}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-l-2 border-l-primary pb-1.5 pl-2.5">
        <span className="font-mono text-xs text-primary">{eyebrow}</span>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {source && <span className="text-xs text-muted-foreground">Source: {source}</span>}
      </header>
      {children}
    </section>
  );
}

/** One headline number for overview strips. Dash means no evidence, never zero. */
export function OverviewStat({ label, value, sub, testid }: { label: string; value: ReactNode; sub?: string; testid: string }) {
  return (
    <div className="min-w-0 stat-tile rounded-md border px-3 py-2.5" data-testid={testid}>
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="font-mono text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
