export type GpsMatchSplit = "game" | "1st.half" | "2nd.half" | "1st.third" | "2nd.third" | "3rd.third" | "extra-time";

/** Canonical match splits accepted from Catapult exports; blank means a legacy whole-game row. */
export function canonicalGpsMatchSplit(value: string | null | undefined): GpsMatchSplit | null {
  const split = (value ?? "").trim().toLowerCase().replace(/^(1st|2nd|3rd)[\s._-]+(half|third)$/, "$1.$2");
  if (split === "" || split === "all" || split === "game") return "game";
  if (split === "extra-time" || split === "extra.time" || split === "extra time") return "extra-time";
  if (split === "1st.half" || split === "2nd.half") return split;
  if (split === "1st.third" || split === "2nd.third" || split === "3rd.third") return split;
  return null;
}

export interface GpsPeriodValues {
  game: number | null;
  firstHalf: number | null;
  secondHalf: number | null;
  extraTime: number | null;
}

export interface GpsPeriodSummary {
  regulation: number | null;
  extraTime: number | null;
  match: number | null;
}

/**
 * Whole-game rows are authoritative. Period rows still expose regulation and
 * extra-time detail, and provide the best fallback when a whole-game row is
 * absent.
 */
export function summarizeGpsPeriodValues(
  values: GpsPeriodValues,
  additive: boolean,
): GpsPeriodSummary {
  const combine = (parts: Array<number | null>): number | null => {
    const present = parts.filter((value): value is number => value != null);
    if (present.length === 0) return null;
    return additive
      ? present.reduce((sum, value) => sum + value, 0)
      : Math.max(...present);
  };
  const regulation = combine([values.firstHalf, values.secondHalf]);
  const extraTime = values.extraTime;
  return {
    regulation,
    extraTime,
    match: values.game ?? combine([values.firstHalf, values.secondHalf, values.extraTime]),
  };
}
