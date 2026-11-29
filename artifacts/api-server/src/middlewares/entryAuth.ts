import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { db, usersTable, userLeagueAccessTable, userActivityTable, seasonsTable, matchesTable, goalsTable, playerStatsTable } from "@workspace/db";
import { eq, lt } from "drizzle-orm";
import { maybeSendSharedLoginAlert, isInternalActivity } from "../lib/sharedLoginAlert";
import { logger } from "../lib/logger";
import { seasonGrantAllows, seasonGrantModules, type SeasonModuleAccess } from "@workspace/api-zod";

// ── App auth ──────────────────────────────────────────────────────────────────
// Stateless signed-cookie session: token = "<expiryMs>.<userId>.<hmac>", signed
// with SESSION_SECRET so it works identically on Replit dev and Railway (no
// session store needed). The user's role/access is looked up in the DB on each
// request, so revoking access or deleting a user takes effect immediately.
//
// Access model:
//   superadmin — sees and can write everything, manages users ("god access")
//   per-league — user_league_access rows: role "admin" (write) or "viewer"
// League scoping is enforced centrally here: requests carrying a seasonId or
// leagueId param are rejected when the user has no access to that league.

const COOKIE_NAME = "bufc_session";
const SESSION_DAYS = 30;

export type SessionRole = "admin" | "viewer";

export interface LeagueGrant {
  role: SessionRole; // legacy; kept for display/back-compat
  modules: Set<string>;
  /** The user's own club in this league; null = league default focus club. */
  club: string | null;
  seasonModules?: SeasonModuleAccess;
}

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  isSuperadmin: boolean;
  /** leagueId → grant */
  leagues: Map<number, LeagueGrant>;
}

// ── Per-account activity log (shared-login detection) ────────────────────────
// One row per (user, device) per hour at most. "Device" = hash of user-agent +
// IP; the throttle map is in-memory, so a restart just costs one extra row.
const ACTIVITY_THROTTLE_MS = 60 * 60 * 1000; // 1 hour
const ACTIVITY_KEEP_DAYS = 90;
const lastActivityWrite = new Map<string, number>(); // `${userId}:${deviceHash}` → ms
let lastActivityPrune = 0;

export function clientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "unknown";
}

/** Record a per-device activity row, throttled to once an hour per device. */
export async function recordUserActivity(req: Request, userId: number, force = false): Promise<void> {
  const userAgent = (req.headers["user-agent"] ?? "unknown").slice(0, 500);
  const ip = clientIp(req);
  // Internal/test traffic (curl, missing UA, fake test devices, loopback or
  // 10.x addresses) is never recorded — it's not a real device and must not
  // trip the shared-login detection.
  if (isInternalActivity(userAgent, ip)) return;
  const deviceHash = crypto.createHash("sha256").update(`${userAgent}\n${ip}`).digest("hex").slice(0, 16);
  const key = `${userId}:${deviceHash}`;
  const now = Date.now();
  const last = lastActivityWrite.get(key);
  if (!force && last !== undefined && now - last < ACTIVITY_THROTTLE_MS) return;
  lastActivityWrite.set(key, now);
  await db.insert(userActivityTable).values({ userId, deviceHash, userAgent, ip });
  // A new activity row may tip the account into "possibly shared" — check and
  // alert superadmins in the background (never blocks or fails the request).
  void maybeSendSharedLoginAlert(userId).catch((err) => {
    logger.error({ err, userId }, "Shared-login alert check failed");
  });
  // Piggyback pruning on writes, at most once an hour per process.
  if (now - lastActivityPrune > ACTIVITY_THROTTLE_MS) {
    lastActivityPrune = now;
    await db.delete(userActivityTable)
      .where(lt(userActivityTable.seenAt, new Date(now - ACTIVITY_KEEP_DAYS * 24 * 60 * 60 * 1000)));
    // Keep the throttle map from growing forever
    if (lastActivityWrite.size > 5000) {
      for (const [k, v] of lastActivityWrite) if (now - v > ACTIVITY_THROTTLE_MS) lastActivityWrite.delete(k);
    }
  }
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function makeSessionToken(userId: number): string {
  const exp = String(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const payload = `${exp}.${userId}`;
  return `${payload}.${sign(payload)}`;
}

/** Returns the session's userId, or null when the token is missing/invalid/expired. */
export function verifySessionToken(token: string | undefined): number | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [exp, userId, sig] = parts;
  if (!/^\d+$/.test(userId)) return null; // old role-based tokens fail here → re-login
  const expected = sign(`${exp}.${userId}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(exp) <= Date.now()) return null;
  return Number(userId);
}

export function readSessionCookie(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE_NAME) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export function setSessionCookie(res: Response, userId: number): void {
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(makeSessionToken(userId))}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${SESSION_DAYS * 24 * 60 * 60}`,
  ];
  if (process.env.NODE_ENV === "production") attrs.push("Secure");
  res.setHeader("Set-Cookie", attrs.join("; "));
}

export function clearSessionCookie(res: Response): void {
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

/** Loads the session's user (with league access) from the DB, or null. */
export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  const cached = (req as { _sessionUser?: SessionUser | null })._sessionUser;
  if (cached !== undefined) return cached;
  const userId = verifySessionToken(readSessionCookie(req));
  let user: SessionUser | null = null;
  if (userId !== null) {
    const rows = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
    if (rows.length > 0) {
      // "Last login" is really "last seen": sessions live for 30 days, so most
      // visits never hit the login form. Stamp on any authenticated request,
      // throttled to once an hour to avoid a write per request.
      const last = rows[0].lastLoginAt;
      if (!last || Date.now() - last.getTime() > 60 * 60 * 1000) {
        await db.update(usersTable).set({ lastLoginAt: new Date() }).where(eq(usersTable.id, userId));
      }
      // Per-device activity log (shared-login detection) — self-throttled to
      // once an hour per device, so this is a no-op on most requests.
      await recordUserActivity(req, userId);
      const access = await db.select().from(userLeagueAccessTable).where(eq(userLeagueAccessTable.userId, userId));
      user = {
        id: rows[0].id,
        email: rows[0].email,
        name: rows[0].name,
        isSuperadmin: rows[0].isSuperadmin,
        leagues: new Map(access.map((a) => [a.leagueId, {
          role: a.role as SessionRole,
          modules: new Set(seasonGrantModules(Array.isArray(a.modules) ? a.modules : [], a.seasonModules)),
          club: a.club ?? null,
          seasonModules: a.seasonModules ?? null,
        }])),
      };
    }
  }
  (req as { _sessionUser?: SessionUser | null })._sessionUser = user;
  return user;
}

/** Effective app-wide role for back-compat UI checks: admin if the user can enter data anywhere. */
export function effectiveRole(user: SessionUser): SessionRole {
  if (user.isSuperadmin) return "admin";
  for (const g of user.leagues.values()) if (g.modules.has("data-entry")) return "admin";
  return "viewer";
}

export function canSeeLeague(user: SessionUser, leagueId: number): boolean {
  if (user.isSuperadmin) return true;
  const g = user.leagues.get(leagueId);
  return !!g && g.modules.size > 0;
}

export function hasModule(user: SessionUser, leagueId: number, module: string, year?: string): boolean {
  if (user.isSuperadmin) return true;
  const grant = user.leagues.get(leagueId);
  return !!grant && seasonGrantModules([...grant.modules], grant.seasonModules, year).includes(module);
}

export function canSeeYear(user: SessionUser, leagueId: number, year: string, module?: string): boolean {
  if (user.isSuperadmin) return true;
  const grant = user.leagues.get(leagueId);
  return !!grant && canSeeLeague(user, leagueId) && seasonGrantAllows(grant.seasonModules, year)
    && (!module || hasModule(user, leagueId, module, year));
}

export async function canSeeSeason(user: SessionUser, seasonId: number, module?: string): Promise<boolean> {
  const season = await scopeForSeason(seasonId);
  return !!season && canSeeYear(user, season.leagueId, season.year, module);
}

export function hasModuleAnywhere(user: SessionUser, module: string): boolean {
  if (user.isSuperadmin) return true;
  for (const g of user.leagues.values()) if (g.modules.has(module)) return true;
  return false;
}

export function canWriteLeague(user: SessionUser, leagueId: number): boolean {
  if (user.isSuperadmin) return true;
  const g = user.leagues.get(leagueId);
  return !!g && g.modules.size > 0; // per-module write checks happen in requireSession
}

// Route prefix → module that owns it. A request under one of these prefixes
// requires the module ticked for the scoped league (or in at least one league
// when the request carries no league/season scope). Prefixes not listed
// (analytics, teams, seasons, assistant, sessions, practices, …) stay open to
// any league member — Match Prep and the shared tools read from them.
const MODULE_ROUTES: Array<[prefix: string, module: string]> = [
  ["/analytics/season-report", "season-report"],
  ["/entry/athletic-tests", "testing"], // trainer xlsx upload lives under /entry
  ["/entry/gps-sessions", "gps"],       // GPS import lives under /entry too
  ["/entry/gps-uploads", "gps"],        // GPS upload management (list/fix/delete)
  ["/entry/gps-training", "gps"],
  ["/entry", "data-entry"],
  ["/journal/prematch-brief", "match-prep"],   // Match Prep report briefs live
  ["/journal/prematch-talk", "match-prep"],    // Friday team-talk drafting too
  ["/journal/week-ahead-brief", "match-prep"], // under /journal, not /match-prep
  ["/journal/last-meeting", "match-prep"],     // Week Ahead match facts

  ["/sessions", "session-planner"],
  ["/library", "session-planner"],
  ["/assistant", "assistant"],

  ["/gps-sessions", "gps"],
  ["/gps-training", "gps"],
  ["/gps-development", "gps"],
  ["/gps-player-positions", "gps"],
  ["/gps-player-emails", "gps"],  // route additionally enforces admin-only (minors' emails)
  ["/gps-report-email", "gps"],
  ["/gps-match-reports", "gps"],
  ["/gps-coach-emails", "gps"],
  ["/match-report-coach-emails", "data-entry"], // routes additionally enforce admin-only
  ["/match-report-email", "data-entry"],
  ["/athletic-tests", "testing"],
  ["/veo/season-football", "season-report"],
  ["/veo", "veo"], // Veo Insights reads; sync writes ride /entry/veo-sync
  ["/match-prep", "match-prep"],
  ["/journal", "reflections"], // reflection journal routes
];

// Setup-style writes (creating seasons/teams/clubs) belong to Data Entry, but
// their GETs feed every page's dropdowns, so the module applies to writes only.
const WRITE_MODULE_ROUTES: Array<[prefix: string, module: string]> = [
  ["/seasons", "data-entry"],
  ["/teams", "data-entry"],
  ["/clubs", "data-entry"],
  ["/players", "data-entry"],
  ["/matches", "data-entry"],
  ["/goals", "data-entry"],
  ["/player-stats", "data-entry"],
  ["/match-reports", "data-entry"], // saved football reports: any member may read, saving needs Data Entry
];

// Writes open to any signed-in user.
const SHARED_WRITE_PREFIXES = ["/auth"];

export function isSharedWritePath(path: string): boolean {
  return SHARED_WRITE_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));
}

export function moduleForPath(path: string, isWrite: boolean): string | null {
  const routes = isWrite ? [...MODULE_ROUTES, ...WRITE_MODULE_ROUTES] : MODULE_ROUTES;
  for (const [prefix, module] of routes) {
    if (path === prefix || path.startsWith(prefix + "/") || path.startsWith(prefix + "?")) return module;
  }
  return null;
}

/**
 * Row-level league guard for id-addressed routes (PATCH/DELETE /x/:id), where
 * the request itself carries no leagueId for the central check to see. Load
 * the row's leagueId first, then call this.
 */
export async function mayTouchLeagueRow(req: Request, leagueId: number, module: string): Promise<boolean> {
  const user = await getSessionUser(req);
  if (!user) return false;
  if (user.isSuperadmin) return true;
  // Old league-wide records have no reliable campaign ownership. Do not infer
  // it from a match date or allow a caller-supplied year to relabel a record.
  return user.leagues.get(leagueId)?.seasonModules == null
    && canSeeLeague(user, leagueId) && hasModule(user, leagueId, module);
}

// seasonId → leagueId cache (seasons never change league; tiny table)
const seasonLeague = new Map<number, number>();
const seasonScopes = new Map<number, { leagueId: number; year: string }>();
async function scopeForSeason(seasonId: number) {
  const hit = seasonScopes.get(seasonId);
  if (hit) return hit;
  const [season] = await db.select({ leagueId: seasonsTable.leagueId, year: seasonsTable.year })
    .from(seasonsTable).where(eq(seasonsTable.id, seasonId)).limit(1);
  if (season) seasonScopes.set(seasonId, season);
  return season ?? null;
}
export async function leagueIdForSeason(seasonId: number): Promise<number | null> {
  const hit = seasonLeague.get(seasonId);
  if (hit !== undefined) return hit;
  const rows = await db.select({ leagueId: seasonsTable.leagueId }).from(seasonsTable).where(eq(seasonsTable.id, seasonId)).limit(1);
  if (rows.length === 0) return null;
  seasonLeague.set(seasonId, rows[0].leagueId);
  return rows[0].leagueId;
}

/**
 * Gate the whole /api surface behind a session:
 * - /auth/login|logout|me stay open (must be reachable to bootstrap)
 * - any signed-in user may read, but requests scoped by seasonId/leagueId are
 *   checked against the user's league access (superadmins see everything)
 * - writes require write access: superadmin, or league admin when the request
 *   is league-scoped (unscoped writes require admin somewhere)
 */
export function requireSession(req: Request, res: Response, next: NextFunction): void {
  void (async () => {
    if (req.method === "OPTIONS") return next();
    if (
      req.path === "/auth/login" || req.path === "/auth/logout" || req.path === "/auth/me" ||
      req.path === "/auth/forgot-password" || req.path === "/auth/reset-password"
    ) return next();
    if (req.path === "/healthz") return next(); // deploy health check must stay open

    const user = await getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: "Not authenticated — log in first" });
      return;
    }

    // Central league scoping: any request that names a season or league — in
    // the query string OR the (already-parsed) JSON body — is checked against
    // the user's access. Superadmins skip the check.
    const isWrite = req.method !== "GET" && req.method !== "HEAD";
    const module = moduleForPath(req.path, isWrite);
    if (!user.isSuperadmin) {
      const leagueIds = new Set<number>();
      const campaignScopes: { leagueId: number; year: string }[] = [];
      const yearScopedLeagues = new Set<number>();
      const asId = (v: unknown): number | null => {
        if (typeof v === "number" && Number.isInteger(v)) return v;
        if (typeof v === "string" && /^\d+$/.test(v)) return Number(v);
        return null;
      };
      const body = (req.body ?? {}) as Record<string, unknown>;
      const restricted = [...user.leagues.values()].some(g => g.seasonModules != null);
      const serverFilteredRead = req.method === "GET"
        && ["/athletic-tests", "/veo/report-stats"].includes(req.path);
      // These handlers authorise the persisted league row's season themselves.
      const guardedEntryRow = /^\/entry\/(?:goal|player-stat)\/\d+$/.test(req.path);
      for (const source of [req.query as Record<string, unknown>, body]) {
        const l = asId(source.leagueId);
        if (l !== null) leagueIds.add(l);
        if (l !== null && source.year != null) {
          const year = String(source.year);
          if (!/^\d{4}$/.test(year)) { res.status(400).json({ error: "Invalid campaign year" }); return; }
          campaignScopes.push({ leagueId: l, year });
          yearScopedLeagues.add(l);
        }
        // Secondary league identifiers (e.g. /clubs/copy's sourceLeagueId) are
        // scoped too — reading another league's data needs access to it.
        const src = asId(source.sourceLeagueId);
        if (src !== null) leagueIds.add(src);
        const s = asId(source.seasonId);
        if (s !== null) {
          const season = await scopeForSeason(s);
          if (!season) { res.status(400).json({ error: "Unknown season" }); return; }
          leagueIds.add(season.leagueId);
          yearScopedLeagues.add(season.leagueId);
          campaignScopes.push(season);
        }
      }
      if (restricted) {
        // Row IDs, not extra query parameters supplied by a caller, determine
        // which campaign owns a legacy football record.
        const rowPath = req.path.match(/^\/(matches|goals|player-stats)\/(\d+)$/);
        if (rowPath) {
          const table = rowPath[1] === "matches" ? matchesTable : goalsTable;
          const [row] = rowPath[1] === "player-stats"
            ? await db.select({ seasonId: matchesTable.seasonId }).from(playerStatsTable)
              .innerJoin(matchesTable, eq(playerStatsTable.matchId, matchesTable.id)).where(eq(playerStatsTable.id, Number(rowPath[2]))).limit(1)
            : await db.select({ seasonId: table.seasonId }).from(table).where(eq(table.id, Number(rowPath[2]))).limit(1);
          const season = row?.seasonId != null ? await scopeForSeason(row.seasonId) : null;
          if (!season || !canSeeYear(user, season.leagueId, season.year, module ?? undefined)) {
            res.status(403).json({ error: "No access to this record's campaign" }); return;
          }
          leagueIds.add(season.leagueId);
          campaignScopes.push(season);
          yearScopedLeagues.add(season.leagueId);
        }
      }
      for (const leagueId of leagueIds) {
        if (!canSeeLeague(user, leagueId)) {
          res.status(403).json({ error: "No access to this league" });
          return;
        }
        // These older stores are league-wide and have no trustworthy campaign
        // key. A query-string year cannot turn them into season-owned records.
        const legacyStore = /^\/(?:match-reports|gps-match-reports|match-prep\/reports|journal\/(?:cycles|reflections))(?:\/|$)/.test(req.path);
        if (legacyStore && user.leagues.get(leagueId)?.seasonModules != null) {
          res.status(403).json({ error: "These saved records are not assigned to campaigns. All-seasons access is required." });
          return;
        }
        if (user.leagues.get(leagueId)?.seasonModules != null && module && !yearScopedLeagues.has(leagueId)
          && req.path !== "/gps-player-positions" && !serverFilteredRead) {
          res.status(403).json({ error: "This page or legacy record has no campaign scope. All-seasons access is required." });
          return;
        }
        // Module-owned routes need that module ticked for the scoped league
        if (module && !hasModule(user, leagueId, module)) {
          res.status(403).json({ error: "You don't have access to this page for this league" });
          return;
        }
      }
      for (const scope of campaignScopes) {
        if (!canSeeYear(user, scope.leagueId, scope.year, module ?? undefined)) {
          res.status(403).json({ error: "No access to this campaign or page" });
          return;
        }
      }
      const campaignData = /^\/(?:analytics|matches|goals|player-stats|players|veo|athletic-tests)(?:\/|$)/.test(req.path);
      if (restricted && campaignData && campaignScopes.length === 0 && !serverFilteredRead) {
        res.status(403).json({ error: "Choose an authorised campaign to read this data" });
        return;
      }
      const footballList = /^\/(?:analytics|matches|goals|player-stats)(?:\/|$)/.test(req.path)
        && !/^\/(?:matches|goals|player-stats)\/\d+$/.test(req.path);
      if (restricted && footballList && asId(req.query.seasonId ?? body.seasonId) == null) {
        res.status(403).json({ error: "Choose an authorised season; a year parameter alone does not scope football records" });
        return;
      }
      if (restricted && /^\/players(?:\/|$)/.test(req.path)) {
        res.status(403).json({ error: "This legacy player directory is not assigned to campaigns" }); return;
      }
      if (restricted && module && leagueIds.size === 0
        && !["assistant", "session-planner"].includes(module) && !guardedEntryRow) {
        res.status(403).json({ error: "Choose an authorised competition and campaign" });
        return;
      }
      // Module-owned routes with no league scope: need the module somewhere
      if (module && leagueIds.size === 0 && !hasModuleAnywhere(user, module)) {
        res.status(403).json({ error: "You don't have access to this page" });
        return;
      }
      // Creating a league itself names no existing league — superadmin only.
      if (isWrite && req.path === "/leagues") {
        res.status(403).json({ error: "Only a superadmin can create leagues" });
        return;
      }
    }

    if (req.method === "GET" || req.method === "HEAD") return next();
    // Account self-service is handled (and further checked) in the auth routes.
    if (req.path.startsWith("/auth/")) return next();
    // Module-owned writes were already checked above. Anything else falls
    // back to the legacy safety net: must be able to enter data somewhere.
    if (!module && !isSharedWritePath(req.path) && effectiveRole(user) !== "admin") {
      res.status(403).json({ error: "You don't have access to change this data" });
      return;
    }
    next();
  })().catch(next);
}
