/** A blank assister is unfinished, not an assertion that a goal was unassisted. */
export function goalEntryCompletion(
  expected: number | null | undefined,
  goals: readonly { scorer?: string | null; assist?: string | null; noAssist?: boolean | null }[],
) {
  const named = (value: string | null | undefined) =>
    !!value?.trim() && !/^(unknown(?: player)?|unresolved|\?|(?:veo\s+)?jersey\s*#?\s*\d+)$/i.test(value.trim());
  const goalsComplete = expected != null && Number.isInteger(expected) && expected >= 0
    && goals.length === expected && goals.every(g => named(g.scorer));
  return {
    goalsComplete,
    assistsComplete: goalsComplete && goals.every(g =>
      g.noAssist === true ? !g.assist?.trim() : named(g.assist)),
  };
}
