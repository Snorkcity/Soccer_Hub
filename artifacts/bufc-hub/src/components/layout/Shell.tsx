import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Activity, BarChart3, BookHeart, BookOpen, Bot, ClipboardList, Edit3, Home, Menu, Navigation2, PanelLeftClose, PanelLeftOpen, TrendingUp as TrendingUp2, Trophy, UserRound, Users, Video, X, BookText } from "lucide-react";
import { useLeagueModules } from "@/hooks/useLeagueModules";
import { useActiveLeague } from "@/contexts/LeagueContext";
import { CompetitionPicker, SeasonPicker } from "@/components/layout/ContextPicker";
import { CoachAssistantOverlay } from "@/components/assistant/CoachAssistantOverlay";
import { useAssistant } from "@/contexts/AssistantContext";
const clubLogo = `${import.meta.env.BASE_URL}club-crest.png`;

// `module` gates a module-locked item to the ACTIVE league. `moduleAnywhere`
// gates a paid add-on tool shown when the user has it in ANY league (the tools
// aren't league-scoped). `superadmin` gates the Users page.
type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  module?: string;
  moduleAnywhere?: string;
  superadmin?: boolean;
};

// The sidebar tells the weekly coaching story: look at what happened
// (Analyse), decide what to do about it (Prepare), capture what was learned
// (Reflect). Admin lives quietly at the bottom. A section with no visible
// items disappears entirely, so trimmed-down customer configs stay tidy.
const navSections: { heading: string | null; items: NavItem[] }[] = [
  {
    heading: null,
    items: [{ href: "/", label: "Hub", icon: Home }],
  },
  {
    heading: "Analyse",
    items: [
      { href: "/season-stats", label: "Season Stats", icon: BarChart3, module: "season-stats" },
      { href: "/matches", label: "Matches", icon: ClipboardList, module: "season-stats" },
      { href: "/veo", label: "Veo Insights", icon: Video, module: "veo" },
      { href: "/gps", label: "GPS Insights", icon: Navigation2, module: "gps" },
      { href: "/season-report", label: "Season Report", icon: TrendingUp2, module: "season-report" },
      { href: "/testing", label: "Testing", icon: Activity, module: "testing" },
    ],
  },
  {
    heading: "Prepare",
    items: [
      { href: "/match-prep", label: "Match Prep", icon: Trophy, module: "match-prep" },
      { href: "/sessions", label: "Session Planner", icon: ClipboardList, moduleAnywhere: "session-planner" },
      { href: "/library", label: "Session Library", icon: BookOpen, moduleAnywhere: "session-planner" },
    ],
  },
  {
    heading: "Reflect",
    items: [
      { href: "/reflections", label: "Reflections", icon: BookHeart, module: "reflections" },
      { href: "/assistant", label: "Coach Assistant", icon: Bot, moduleAnywhere: "assistant" },
    ],
  },
  {
    heading: "Admin",
    items: [
      { href: "/data-entry", label: "Data Entry", icon: Edit3, module: "data-entry" },
      { href: "/curriculum", label: "Curriculum", icon: BookText, superadmin: true },
      { href: "/users", label: "Users", icon: Users, superadmin: true },
    ],
  },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { isSuperadmin, hasModule, hasModuleAnywhere } = useLeagueModules();
  const { activeLeagueId, leagueOptions, viewingTeamLabel } = useActiveLeague();
  const activeLeagueName = leagueOptions.find(l => l.id === activeLeagueId)?.name ?? null;
  // Module items follow the ACTIVE league (picked on the Hub) — switching league
  // changes which pages appear. Fall back to any-league while it's still loading.
  const itemVisible = (item: NavItem) => {
    if (item.superadmin) return isSuperadmin;
    // Hide module items until the active league is known — briefly showing too
    // few is safer than flashing pages the user can't actually open.
    if (item.module) {
      return activeLeagueId != null && hasModule(activeLeagueId, item.module);
    }
    if (item.moduleAnywhere) return isSuperadmin || hasModuleAnywhere(item.moduleAnywhere);
    return true;
  };
  const visibleSections = navSections
    .map((s) => ({ ...s, items: s.items.filter(itemVisible) }))
    .filter((s) => s.items.length > 0);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  // On wide screens the open assistant sits beside the page instead of over it.
  const { isVisible: assistantOpen } = useAssistant();
  const makeRoomForAssistant = assistantOpen && !location.startsWith("/assistant");
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Every page shares this scroller; navigating starts the next page at the top.
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
      contentRef.current.scrollLeft = 0;
    }
  }, [location]);

  return (
    <div
      data-testid="app-shell"
      className={`flex h-dvh flex-col overflow-hidden bg-background transition-[padding] duration-300 ease-out md:flex-row ${
        makeRoomForAssistant ? "lg:pr-[360px] xl:pr-[420px]" : ""
      }`}
    >
      {/* Sidebar */}
      <aside
        className={`w-full min-h-0 max-h-full shrink-0 border-b border-border bg-card bg-gradient-to-b from-primary/[0.08] via-primary/[0.03] to-transparent md:border-b-0 md:border-r flex flex-col z-20 transition-[width] duration-200 ease-in-out ${
          collapsed ? "md:w-16" : "md:w-64"
        }`}
      >
        <div className={`flex h-14 shrink-0 items-center md:h-20 border-b border-border ${collapsed ? "md:justify-center md:px-0 px-4 gap-3" : "px-4 gap-3"}`}>
          <img src={clubLogo} alt="BUFC Logo" className="w-9 h-9 md:w-10 md:h-10 object-contain drop-shadow-md shrink-0" />
          <div className={collapsed ? "md:hidden" : ""}>
            <h1 className="text-base md:text-lg font-bold uppercase tracking-wider text-foreground leading-tight">BUFC</h1>
            <p className="text-[10px] md:text-xs text-primary font-medium uppercase tracking-widest leading-none">Performance Hub</p>
          </div>
          {/* Hamburger — mobile only */}
          <button
            onClick={() => setMobileOpen(v => !v)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            className="ml-auto flex md:hidden items-center justify-center h-10 w-10 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          {/* Collapse toggle — desktop only */}
          <button
            onClick={() => setCollapsed(v => !v)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`hidden md:flex items-center justify-center h-8 w-8 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors ${
              collapsed ? "md:hidden" : "md:ml-auto"
            }`}
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>

        {/* Expand button shown when collapsed (desktop) */}
        {collapsed && (
          <button
            onClick={() => setCollapsed(false)}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="hidden md:flex shrink-0 items-center justify-center h-9 mx-2 mt-2 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}

        <nav className={`min-h-0 flex-1 overflow-auto overscroll-contain p-3 md:p-4 ${mobileOpen ? "block" : "hidden md:block"}`}>
          {visibleSections.map((section, si) => (
            <div key={section.heading ?? "top"} className={si > 0 ? "mt-4" : ""}>
              {section.heading && (
                <p
                  className={`px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60 ${
                    collapsed ? "md:hidden" : ""
                  }`}
                >
                  {section.heading}
                </p>
              )}
              {/* Collapsed rail: a thin divider stands in for the heading. */}
              {section.heading && collapsed && <div className="hidden md:block mx-3 mb-2 border-t border-border" />}
              <div className="space-y-1">
                {section.items.map((item) => {
                  const isActive = location === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      data-testid={`nav-${item.href.replace(/^\/+/, "").replace(/[^a-z0-9-]/gi, "-") || "home"}`}
                      title={collapsed ? item.label : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-3 rounded-md py-3 md:py-2.5 text-sm font-medium transition-colors ${
                        collapsed ? "md:justify-center md:px-0 px-3" : "px-3"
                      } ${
                        isActive
                          ? "bg-primary/10 text-primary"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <item.icon className={`h-4 w-4 shrink-0 ${isActive ? "text-primary" : "text-muted-foreground"}`} />
                      <span className={collapsed ? "md:hidden" : ""}>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className={`shrink-0 border-t border-border p-3 md:p-4 ${mobileOpen ? "block" : "hidden md:block"}`}>
          <Link
            href="/account"
            data-testid="nav-account"
            title={collapsed ? "My Account" : undefined}
            onClick={() => setMobileOpen(false)}
            className={`flex items-center gap-3 rounded-md py-3 md:py-2.5 text-sm font-medium transition-colors ${
              collapsed ? "md:justify-center md:px-0 px-3" : "px-3"
            } ${
              location === "/account"
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <UserRound className="h-4 w-4 shrink-0" />
            <span className={collapsed ? "md:hidden" : ""}>My Account</span>
          </Link>
        </div>

        {/* Build stamp — quick "has my deploy landed?" check. Dev just says
            dev; prod shows when the running bundle was built (+ commit id). */}
        <div
          className={`hidden shrink-0 md:block border-t border-border px-3 py-2 text-[10px] leading-tight text-muted-foreground/70 ${collapsed ? "text-center" : ""}`}
          title={import.meta.env.DEV ? "Development preview" : `Built ${__BUILD_TIME__}${__GIT_SHA__ ? ` · commit ${__GIT_SHA__}` : ""}`}
        >
          {import.meta.env.DEV ? (
            <span>dev</span>
          ) : (
            <span className={collapsed ? "md:hidden" : ""}>
              Updated{" "}
              {new Date(__BUILD_TIME__).toLocaleString("en-AU", {
                day: "numeric",
                month: "short",
                hour: "numeric",
                minute: "2-digit",
              })}
              {__GIT_SHA__ ? ` · ${__GIT_SHA__}` : ""}
            </span>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-h-0 min-w-0 flex-1 flex flex-col overflow-hidden relative">
        {/* Top decoration line */}
        <div className="h-1 w-full bg-gradient-to-r from-primary/80 to-transparent absolute top-0 left-0 z-10" />
        {/* "Where am I?" strip — league (and team when the page is team-scoped).
            Most users have one team, but clubs with 1sts/Reserves/23s need this. */}
        {activeLeagueName && (
          <div
            className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-card/60 px-4 md:px-8 py-1.5 text-xs text-muted-foreground"
            aria-label="Current competition and season"
            data-testid="strip-viewing-context"
          >
            <span className="uppercase tracking-wide text-[10px]">Viewing</span>
            <SeasonPicker />
            <span className="text-muted-foreground/60">|</span>
            <CompetitionPicker />
            {viewingTeamLabel && (
              <>
                <span className="text-muted-foreground/60">·</span>
                <span className="font-medium text-primary">{viewingTeamLabel}</span>
              </>
            )}
          </div>
        )}
        <div ref={contentRef} data-testid="page-scroll" className="min-h-0 flex-1 overflow-auto overscroll-contain p-4 md:p-8 flex flex-col [--analysis-scroll-padding:1rem] md:[--analysis-scroll-padding:2rem]">
          {/* Hub pages go full-bleed (edge-to-edge hex canvas); everything
              else stays in the usual centred column. */}
          {location === "/" || location.startsWith("/hub/") ? (
            <div className="flex flex-1 flex-col">{children}</div>
          ) : location.startsWith("/assistant") ? (
            // The chat fills the screen and scrolls itself, so its buttons stay put.
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
          ) : (
            // A view with a very wide table marks itself to use the whole screen.
            <div className="mx-auto w-full max-w-7xl has-[[data-wide-content]]:max-w-none">{children}</div>
          )}
        </div>
      </main>

      <CoachAssistantOverlay />
    </div>
  );
}
