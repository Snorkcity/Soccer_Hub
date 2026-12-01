import { useState } from "react";
import { pressureExtent } from "@/lib/pressureScale";

export function usePressureScale(rows: readonly { us?: number | null; them?: number | null }[]) {
  const [full, setFull] = useState(false);
  const extent = full ? Math.max(100, pressureExtent(rows)) : pressureExtent(rows);
  return { full, setFull, extent, ticks: [-extent, -extent / 2, 0, extent / 2, extent] };
}

export function PressureScaleControl({ full, setFull, extent }: {
  full: boolean; setFull: (full: boolean) => void; extent: number;
}) {
  return <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
    <span>Vertical scale ±{extent} pressure units · {full ? "full range" : "fitted to this match"}.
      {" "}Values unchanged; bar heights across matches need the same scale.</span>
    <div className="inline-flex shrink-0 rounded-md border p-0.5" role="group" aria-label="Pressure chart scale">
      {[false, true].map(value => <button key={String(value)} type="button" aria-pressed={full === value}
        className={`rounded px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${full === value ? "bg-secondary text-foreground" : "hover:bg-muted"}`}
        onClick={() => setFull(value)}>{value ? "Full range" : "Match scale"}</button>)}
    </div>
  </div>;
}
