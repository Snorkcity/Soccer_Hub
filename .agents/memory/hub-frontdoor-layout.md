---
name: Hub front-door full-bleed layout
description: How the Hub landing + group pages achieve edge-to-edge hex background inside Shell
---
Shell wraps every page in a centred `mx-auto max-w-7xl` box inside the scroll div. Hub pages (`/` and `/hub/:groupId`) are special-cased in Shell to get a `flex flex-1 flex-col` wrapper instead, and the page root uses `-m-4 md:-m-8 flex-1` so the hex SVG canvas stretches edge-to-edge and full height on any screen.

**Why:** percentage min-heights (`min-h-full`, `min-h-[calc(100%+...)]`) silently fail here — the intermediate wrapper isn't height-stretched, so the hex stopped partway down on tall/wide desktops. Only the flex chain (scroll div `flex flex-col` → wrapper `flex-1` → page `flex-1`) is reliable.

**How to apply:** any future full-bleed page must be added to Shell's full-bleed location check AND use `flex-1` + negative margins on its root. Shared Hub group config (pages, hrefs, descriptions, icons, gating fields, HexPattern, makePageVisible) lives in `src/lib/hubGroups.tsx` — gating must keep mirroring Shell's `itemVisible`.

## Analysis navigation scrolling scope

Keep the shared viewport-constrained scrolling behaviour on every Hub page: the left navigation stays still while the page content scrolls independently.

**Why:** the coach explicitly requested this across all pages after noticing the navigation scrolling away on Veo Insights. A minimum-height-only shell grows with the charts instead of containing their scroll.

**How to apply:** verify actual scrolling, not just initial screenshots. Preserve the full-bleed flex chain, allow long menus to scroll independently, keep My Account accessible and reset content scrolling on route changes. Chart jump controls must sit below the navigation's measured wrapped height on phones as well as desktops.
