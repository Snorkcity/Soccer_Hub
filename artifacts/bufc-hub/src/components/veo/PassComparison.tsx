import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { pairShare } from "./passComparison";

export type PairSide = { value: number | null; display: ReactNode; context?: ReactNode };

export function ComparisonHeading({ children, testid }: { children: ReactNode; testid: string }) {
  return <h5 className="pt-2 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground" data-testid={testid}>{children}</h5>;
}

/** BBC-style paired row: left value | centred label | right value, optional share bar beneath. */
export function PairRow({ id, label, left, right, bar = true, leftColor, rightColor, strong }: {
  id: string; label: string; left: PairSide; right: PairSide; bar?: boolean; leftColor: string; rightColor: string; strong?: boolean;
}) {
  const share = bar ? pairShare(left.value, right.value) : null;
  const num = cn("font-mono tabular-nums", strong ? "text-xl font-bold" : "text-base font-semibold");
  return (
    <div className="border-b border-border/60 py-2 last:border-b-0" data-testid={`row-compare-${id}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-x-3">
        <div className="min-w-0 text-left">
          <div className={num} data-testid={`value-compare-${id}-left`}>{left.display}</div>
          {left.context && <div className="break-words text-[11px] leading-snug text-muted-foreground">{left.context}</div>}
        </div>
        <div className="max-w-[9rem] pt-1 text-center text-xs font-medium leading-tight sm:max-w-[12rem] sm:text-sm">{label}</div>
        <div className="min-w-0 text-right">
          <div className={num} data-testid={`value-compare-${id}-right`}>{right.display}</div>
          {right.context && <div className="break-words text-[11px] leading-snug text-muted-foreground">{right.context}</div>}
        </div>
      </div>
      {bar && (
        share && !share.bothZero ? (
          <div className="mt-1.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true" data-testid={`bar-compare-${id}`}>
            <div className="rounded-l-full" style={{ width: `${share.left}%`, background: leftColor }} />
            <div className="rounded-r-full" style={{ width: `${share.right}%`, background: rightColor }} />
          </div>
        ) : (
          <div className="mt-1.5 h-1.5 rounded-full border border-dashed border-muted-foreground/40" aria-hidden="true" data-testid={`bar-compare-${id}-empty`} />
        )
      )}
    </div>
  );
}
