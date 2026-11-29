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