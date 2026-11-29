---
name: Match-stat provenance
description: Rules for distinguishing official/manual match statistics from Veo backfills.
---

Each persisted possession, shots and passes value carries its own source: `official`, `veo`, or `unknown`.

**Why:** A match can have a mixture of coach-recorded facts and camera-derived estimates. Inferring the origin of older values is unsafe, while overwriting a coach's official entry during a Veo refresh silently damages the record.

**How to apply:** New manual values are official; Veo fills blank values and may refresh only Veo/unknown values. Migrate pre-existing values to unknown. Show the source beside every individual stat in assistant, live report, and exported report copy; derived values show the sources of their inputs.

Veo player summaries, raw event records and classic events are separate evidence sources, not interchangeable totals. Inclusive rich-feed attempts already contain scoring shots; older rich feeds may still omit scoring outcomes.

**Why:** real recordings showed differences between summary interceptions and raw interception records, between player-summed and team pass attempts, and historical shot feeds with no scoring outcomes despite recorded goals.

**How to apply:** keep denominators and sources explicit; verify completeness before showing conversion (missing outcomes are not 0%). Never add goals again to inclusive attempts or use player-summed attempts as the team total. Remove classic scoring-shot duplicates only with exact matching evidence.

For player-season rates, a camera-tagged row alone is not a confirmed appearance. Use the same observed matches for numerator and appearance denominator; do not spread partial camera coverage across every season appearance.

**Why:** doing so would turn missing action evidence into implicit zeroes, or manufacture appearances from incomplete tagging.

**How to apply:** show observed-match coverage for each metric, leave the rate unavailable when any counted observation lacks a confirmed appearance, and weight average pass lengths by actual pass samples rather than appearances.

League and campaign ownership alone must not turn an unlinked recording into evidence for a selected Hub team.

**Why:** a team picker can otherwise relabel the same friendly or training recording under every team and inflate both player totals and coverage.

**How to apply:** require proven team ownership before including unlinked evidence; an explicit provider-team identity can be bridged through a unique linked-match association in the same campaign. Exclude missing or conflicting ownership rather than guessing from the camera, title or shirt numbers.