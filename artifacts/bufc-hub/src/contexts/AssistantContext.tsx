import React, { createContext, useContext, useState, useRef, useEffect, ReactNode } from 'react';
import { useLocation } from 'wouter';
import { 
  useListAssistantMatches,
  getListAssistantMatchesQueryKey,
  useListVeoMatches,
  useListSeasons,
  getListVeoMatchesQueryKey,
  getDefaultHeaders,
  type AssistantMatchOption,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { screenSnapshot } from '@/lib/screenData';
import { useActiveLeague } from '@/contexts/LeagueContext';
import { useLeagueModules } from '@/hooks/useLeagueModules';

type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

function getSpeechRecognition(): SpeechRec | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

export interface Msg {
  role: "user" | "assistant";
  content: string;
  sources?: string[];
}

export interface MatchContext {
  leagueId: number;
  matchRowId?: number;
  veoId?: number;
  label: string;
  opponent: string | null;
}

export type AssistantPageKey =
  | "home"
  | "group-home"
  | "season-stats"
  | "football-match-report"
  | "season-report"
  | "gps-insights"
  | "veo-season-team"
  | "veo-season-players"
  | "veo-match-team"
  | "veo-match-players"
  | "athletic-testing"
  | "practice-library"
  | "diagram-review"
  | "session-builder"
  | "session-editor"
  | "reflection-journal"
  | "reflection-cycle"
  | "match-prep"
  | "coach-assistant"
  | "data-entry"
  | "user-management"
  | "account";

function pageKeyForLocation(location: string): AssistantPageKey {
  if (location === "/") return "home";
  if (location.startsWith("/hub/")) return "group-home";
  if (location === "/season-stats") return "season-stats";
  if (location === "/season-report") return "season-report";
  if (location === "/gps") return "gps-insights";
  if (location === "/veo") return "veo-season-team";
  if (location === "/testing") return "athletic-testing";
  if (location === "/library/review") return "diagram-review";
  if (location === "/library") return "practice-library";
  if (/^\/sessions\/[^/]+$/.test(location)) return "session-editor";
  if (location === "/sessions") return "session-builder";
  if (/^\/reflections\/[^/]+$/.test(location)) return "reflection-cycle";
  if (location === "/reflections") return "reflection-journal";
  if (location === "/match-prep") return "match-prep";
  if (location === "/assistant") return "coach-assistant";
  if (location === "/data-entry") return "data-entry";
  if (location === "/users") return "user-management";
  return "account";
}

/** Pages whose contents are never handed to the assistant. */
export const canReadPage = (page: AssistantPageKey) =>
  page !== "account" && page !== "user-management" && page !== "coach-assistant";

export const SUGGESTIONS_DEFAULT = [
  "What should we train this week?",
  "Build a match plan for our next opponent",
  "Write a half-time team talk",
  "Pick an approved pre-match warm-up",
];

export function suggestionsForMatch(opponent: string | null): string[] {
  const opp = opponent ?? "the opponent";
  return [
    `What should we train before ${opp}?`,
    `Build a match plan for ${opp}`,
    "Write a half-time team talk for this match",
    `Pick an approved pre-match warm-up for ${opp}`,
  ];
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export function matchLabel(m: AssistantMatchOption): string {
  const date = fmtDate(m.matchDate);
  return `${m.matchId} · ${m.opponent}${date ? ` · ${date}` : ""}`;
}

interface AssistantContextValue {
  messages: Msg[];
  setMessages: React.Dispatch<React.SetStateAction<Msg[]>>;
  returnPathRef: React.RefObject<string>;
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  busy: boolean;
  error: string | null;
  listening: boolean;
  matchContext: MatchContext | null;
  setMatchContext: React.Dispatch<React.SetStateAction<MatchContext | null>>;
  pageMatchContext: MatchContext | null;
  setPageMatchContext: React.Dispatch<React.SetStateAction<MatchContext | null>>;
  activeMatchContext: MatchContext | null;
  pageContext: AssistantPageKey;
  setPageContextOverride: React.Dispatch<React.SetStateAction<AssistantPageKey | null>>;
  speechSupported: boolean;
  send: (text?: string) => Promise<void>;
  toggleMic: () => void;
  reset: () => void;
  abort: () => void;

  assistantLeagues: Array<{ id: number; name: string }>;
  availableMatches: AssistantMatchOption[];
  matchListLoading: boolean;
  selectorLeagueId: number | null;
  setSelectorLeagueId: React.Dispatch<React.SetStateAction<number | null>>;
  effectiveSelectorLeagueId: number | null;
  selectorOpen: boolean;
  setSelectorOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleSelectMatch: (matchRowId: number) => void;
  
  isVisible: boolean;
  setVisible: React.Dispatch<React.SetStateAction<boolean>>;
}

const AssistantContext = createContext<AssistantContextValue | null>(null);

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const queryClient = useQueryClient();
  const { activeLeagueId, leagueOptions } = useActiveLeague();
  const { hasModule, isSuperadmin } = useLeagueModules();
  const { data: seasons } = useListSeasons();
  
  const [isVisible, setVisible] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  const [speechSupported] = useState(() =>
    typeof window !== "undefined" &&
    Boolean((window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition),
  );

  const [matchContext, setMatchContext] = useState<MatchContext | null>(null);
  const [pageMatchContext, setPageMatchContext] = useState<MatchContext | null>(null);
  const [pageContextOverride, setPageContextOverride] = useState<AssistantPageKey | null>(null);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [selectorLeagueId, setSelectorLeagueId] = useState<number | null>(null);

  // Search params handling on navigation
  const [qpLeagueId, setQpLeagueId] = useState<number | null>(null);
  const [qpVeoId, setQpVeoId] = useState<number | null>(null);
  const [qpMatchRowId, setQpMatchRowId] = useState<number | null>(null);
  const [qpResolved, setQpResolved] = useState(true);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const lId = Number(searchParams.get("leagueId"));
    const vId = Number(searchParams.get("veoId"));
    const mId = Number(searchParams.get("matchRowId"));
    
    if (lId > 0 && (vId > 0 || mId > 0)) {
      setQpLeagueId(lId);
      setQpVeoId(vId > 0 ? vId : null);
      setQpMatchRowId(mId > 0 ? mId : null);
      setQpResolved(false);
      setSelectorLeagueId(lId);
    } else {
      setQpLeagueId(null);
      setQpVeoId(null);
      setQpMatchRowId(null);
      setQpResolved(true);
    }
  }, [location]);

  const hasQp = qpLeagueId !== null && (qpVeoId !== null || qpMatchRowId !== null) && !qpResolved;
  const assistantLeagues = leagueOptions.filter((league) => isSuperadmin || hasModule(league.id, "assistant"));

  const effectiveSelectorLeagueId = selectorLeagueId ??
    (assistantLeagues.some((league) => league.id === activeLeagueId) ? activeLeagueId : (assistantLeagues[0]?.id ?? null));
  const activeMatchContext = matchContext ?? pageMatchContext;
  const pageContext = pageContextOverride ?? pageKeyForLocation(location);

  // Where the full-screen assistant goes back to.
  const returnPathRef = useRef("/");
  useEffect(() => {
    if (!location.startsWith('/assistant')) returnPathRef.current = location + window.location.search;
  });

  const previousLocationRef = useRef(location);
  useEffect(() => {
    if (previousLocationRef.current !== location) {
      setMatchContext(null);
      previousLocationRef.current = location;
    }
  }, [location]);

  const matchListParams = { leagueId: effectiveSelectorLeagueId ?? 0 };
  const matchListEnabled = effectiveSelectorLeagueId != null && (selectorOpen || hasQp);
  const { data: matchListData, isLoading: matchListLoading } = useListAssistantMatches(matchListParams, {
    query: {
      enabled: matchListEnabled,
      queryKey: getListAssistantMatchesQueryKey(matchListParams),
    },
  });
  const availableMatches = matchListData?.matches ?? [];

  // Legacy Veo-only links can still target an unlinked recording. The main
  // selector uses official Hub matches; this query is only for resolving an
  // older ?leagueId=&veoId= URL when no Hub link exists yet.
  const legacyVeoParams = { leagueId: qpLeagueId ?? 0 };
  const { data: legacyVeoData, isLoading: legacyVeoLoading } = useListVeoMatches(legacyVeoParams, {
    query: {
      enabled: hasQp && qpVeoId != null,
      queryKey: getListVeoMatchesQueryKey(legacyVeoParams),
    },
  });

  // Resolve match context from query params
  useEffect(() => {
    if (qpResolved || qpLeagueId === null || (qpVeoId === null && qpMatchRowId === null)) return;
    
    if (matchListData && effectiveSelectorLeagueId === qpLeagueId) {
      const found = availableMatches.find((match) =>
        (qpMatchRowId != null && match.id === qpMatchRowId) ||
        (qpVeoId != null && match.veoId === qpVeoId),
      );
      if (found) {
        setMatchContext({
          leagueId: qpLeagueId,
          matchRowId: found.id,
          veoId: found.veoId ?? undefined,
          label: matchLabel(found),
          opponent: found.opponent,
        });
        setQpResolved(true);
        const url = new URL(window.location.href);
        url.search = '';
        window.history.replaceState({}, '', url.toString());
      } else if (qpVeoId != null && legacyVeoData) {
        const legacy = legacyVeoData.matches.find((match) => match.id === qpVeoId);
        if (legacy) {
          const opponent = legacy.hubOpponent ?? legacy.opponent ?? "Unknown opponent";
          setMatchContext({
            leagueId: qpLeagueId,
            veoId: qpVeoId,
            label: `${legacy.matchCode ? `${legacy.matchCode} · ` : ""}${opponent}${legacy.startsAt ? ` · ${fmtDate(legacy.startsAt)}` : ""}`,
            opponent,
          });
        }
        setQpResolved(true);
        const url = new URL(window.location.href);
        url.search = '';
        window.history.replaceState({}, '', url.toString());
      } else if (!matchListLoading && (qpVeoId == null || !legacyVeoLoading)) {
        setQpResolved(true);
      }
    }
  }, [
    availableMatches,
    effectiveSelectorLeagueId,
    legacyVeoData,
    legacyVeoLoading,
    matchListData,
    matchListLoading,
    qpLeagueId,
    qpMatchRowId,
    qpResolved,
    qpVeoId,
  ]);

  function handleSelectMatch(matchRowId: number) {
    const found = availableMatches.find((match) => match.id === matchRowId);
    if (!found || effectiveSelectorLeagueId == null) return;
    setMatchContext({
      leagueId: effectiveSelectorLeagueId,
      matchRowId,
      veoId: found.veoId ?? undefined,
      label: matchLabel(found),
      opponent: found.opponent,
    });
    setSelectorOpen(false);
  }

  function toggleMic() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = getSpeechRecognition();
    if (!rec) return;
    recRef.current = rec;
    rec.lang = "en-AU";
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      let text = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) text += e.results[i][0].transcript;
      }
      if (text) setInput((prev) => (prev ? prev.replace(/\s+$/, "") + " " : "") + text.trim());
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  }

  useEffect(() => () => recRef.current?.stop(), []);
  useEffect(() => () => abortRef.current?.abort(), []);

  function reset() {
    abortRef.current?.abort();
    setMessages([]);
    setError(null);
  }

  function abort() {
    abortRef.current?.abort();
    setBusy(false);
  }

  async function send(text?: string) {
    const content = (text ?? input).trim();
    if (!content || busy) return;
    setInput("");
    setError(null);
    const history = [...messages, { role: "user" as const, content }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setBusy(true);

    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const body: Record<string, unknown> = {
        messages: history.slice(-16).map(({ role, content: c }) => ({ role, content: c })),
        mobile: window.matchMedia("(max-width: 767px)").matches,
      };
      const leagueContextId = activeMatchContext?.leagueId ?? effectiveSelectorLeagueId;
      if (leagueContextId != null) {
        const leagueSeasons = (seasons ?? []).filter((season) => season.leagueId === leagueContextId);
        const activeSeason = leagueSeasons.find((season) => season.isActive) ?? leagueSeasons[0];
        body.context = {
          leagueId: leagueContextId,
          ...(activeSeason ? { seasonId: activeSeason.id } : {}),
          page: pageContext,
          ...(activeMatchContext?.matchRowId != null ? { matchRowId: activeMatchContext.matchRowId } : {}),
          ...(activeMatchContext?.veoId != null ? { veoId: activeMatchContext.veoId } : {}),
        };
      }
      // Read the page at the moment of asking, so filters and tabs are current.
      // Only when it belongs to the league the question is scoped to.
      if (leagueContextId != null && leagueContextId === activeLeagueId && canReadPage(pageContext)) {
        const visible = [...document.querySelectorAll<HTMLElement>('main, [role="dialog"]')]
          .map((element) => element.innerText).join("\n");
        const queries = queryClient.getQueryCache().findAll({ type: "active" })
          .map((query) => ({ key: query.queryKey, data: query.state.data }));
        body.screen = screenSnapshot(visible, queries, pageContext);
      }
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getDefaultHeaders() },
        body: JSON.stringify(body),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error ?? "The assistant is unavailable right now — please try again.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let acc = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = JSON.parse(line.slice(6)) as {
            content?: string; error?: string; done?: boolean; sources?: string[];
          };
          if (payload.error) throw new Error(payload.error);
          if (payload.content) {
            acc += payload.content;
            const snapshot = acc;
            setMessages((m) => {
              const copy = [...m];
              copy[copy.length - 1] = { role: "assistant", content: snapshot };
              return copy;
            });
          }
          if (payload.done && payload.sources) {
            const sources = payload.sources;
            setMessages((m) => {
              const copy = [...m];
              copy[copy.length - 1] = { ...copy[copy.length - 1], sources };
              return copy;
            });
          }
        }
      }
      if (!acc) throw new Error("The assistant didn't return an answer — please try again.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setError((e as Error).message);
        setMessages((m) => (m[m.length - 1]?.content === "" ? m.slice(0, -1) : m));
      }
    } finally {
      setBusy(false);
    }
  }

  const value = {
    returnPathRef,
    messages, setMessages,
    input, setInput,
    busy, error, listening,
    matchContext, setMatchContext,
    pageMatchContext, setPageMatchContext, activeMatchContext,
    pageContext, setPageContextOverride,
    speechSupported,
    send, toggleMic, reset, abort,
    assistantLeagues, availableMatches, matchListLoading,
    selectorLeagueId, setSelectorLeagueId, effectiveSelectorLeagueId,
    selectorOpen, setSelectorOpen, handleSelectMatch,
    isVisible, setVisible
  };

  return (
    <AssistantContext.Provider value={value}>
      {children}
    </AssistantContext.Provider>
  );
}

export function useAssistant() {
  const context = useContext(AssistantContext);
  if (!context) {
    throw new Error("useAssistant must be used within an AssistantProvider");
  }
  return context;
}
