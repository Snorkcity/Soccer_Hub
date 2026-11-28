export function hubMatchTypeLabel(type: string | null | undefined): string {
  return type === "training_game" ? "Coach-confirmed training game"
    : type === "friendly" ? "Coach-confirmed friendly" : "Competitive match";
}

export function nonCompetitiveLabel(match: { matchType?: string | null }): string {
  return match.matchType && match.matchType !== "competitive" ? ` · ${hubMatchTypeLabel(match.matchType)}` : "";
}
