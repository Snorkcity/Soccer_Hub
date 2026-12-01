/** Symmetric zero-centred scale: never renormalises the underlying pressure. */
export function pressureExtent(rows: readonly { us?: number | null; them?: number | null }[]): number {
  const peak = rows.reduce((max, row) => Math.max(max,
    ...[row.us, row.them].map(v => typeof v === "number" && Number.isFinite(v) ? Math.abs(v) : 0)), 0);
  // Retain a floor so negligible activity is not stretched to fill the plot.
  return Math.max(10, Math.ceil(peak * 1.1 / 5) * 5);
}
