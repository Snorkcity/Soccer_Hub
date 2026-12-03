import type { ParsedPlayer } from "./veoAnalytics2Parser";
import type { VeoGoalSequence } from "./veoGoalSequences";
import { canonicalShirtNumber } from "./veoAnalytics2Store";

/** Resolve against this recording only; shared/ambiguous shirts must not guess a name. */
export function nameVeoGoalSequence(goal: VeoGoalSequence, players: ParsedPlayer[]) {
  const name = (team: "Own" | "Opponent" | null, jersey: string | null) => {
    const shirt = canonicalShirtNumber(jersey);
    if (!team || !shirt) return null;
    const side = team === "Own" ? "own" : "opponent";
    const candidates = players.filter(p => p.team.side === side
      && canonicalShirtNumber(p.identity.jerseyNumber) === shirt);
    if (candidates.length !== 1) return null;
    const identity = candidates[0].identity;
    return identity.identityStatus === "resolved" ? identity.hubPlayerName : null;
  };
  const action = (value: VeoGoalSequence["lastActionOwn"]) => value
    ? { ...value, playerName: name(value.team, value.jersey) } : null;
  return {
    ...goal,
    scorerName: name(goal.scoringTeam, goal.scorerJersey),
    assistSuggestionName: name(goal.scoringTeam, goal.assistSuggestionJersey),
    lastActionOwn: action(goal.lastActionOwn),
    lastActionOpponent: action(goal.lastActionOpponent),
  };
}
