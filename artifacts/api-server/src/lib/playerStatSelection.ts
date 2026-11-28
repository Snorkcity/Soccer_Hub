import { createHash } from "node:crypto";
import type { matchesTable } from "@workspace/db";

export type PlayerSourceSettings = NonNullable<typeof matchesTable.$inferSelect.playerSourceSettings>;
export const METRICS = [
  ["minutesPlayed", "Playing time", "min"], ["goals", "Goals", ""], ["assists", "Assists", ""],
  ["passes", "Passes", ""], ["passesSuccessful", "Completed passes", ""], ["passSuccess", "Pass success", "%"],
  ["distanceMetres", "Distance", "m"], ["topSpeedKmh", "Top speed", "km/h"],
  ["avgSpeedKmh", "Average speed", "km/h"], ["sprints", "Veo sprint count", ""],
  ["hir", "Veo high-intensity runs", ""], ["sprintDistanceMetres", "GPS sprint distance", "m"],
  ["playerLoad", "GPS player load", ""],
] as const;
export type MetricKey = typeof METRICS[number][0];
export type SourceChoice = "auto" | "veo" | "off";
export type MetricValues = Partial<Record<MetricKey, number | null>>;
export const nameKey = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
export const revisionOf = (settings: PlayerSourceSettings | null) =>
  createHash("sha256").update(JSON.stringify(settings ?? {})).digest("hex").slice(0, 24);
export const selectionRevision = (settings: PlayerSourceSettings, evidence: unknown) =>
  `${revisionOf(settings)}:${createHash("sha256").update(JSON.stringify(evidence)).digest("hex").slice(0, 24)}`;

export function selectPlayerMetrics(input: {
  settings: PlayerSourceSettings; rosterPlayerId: number; recording: string; jersey: number | null;
  official: MetricValues; gps: MetricValues; veo: MetricValues;
}) {
  const player = input.settings.players?.[String(input.rosterPlayerId)];
  return METRICS.map(([key, label, unit]) => {
    const officialValue = input.official[key] ?? null;
    const gpsValue = input.gps[key] ?? null;
    const veoValue = input.veo[key] ?? null;
    const choice = player?.choices?.[key] ?? "auto";
    const enabled = choice === "veo" || (choice === "auto" && !!input.settings.enabled);
    const needsConfirmation = key === "goals" || key === "assists";
    const confirmation = player?.confirmed?.[key];
    const confirmed = !!confirmation && confirmation.value === veoValue
      && confirmation.recording === input.recording && confirmation.jersey === input.jersey;
    // Never replace a confirmed zero; a missing candidate is null, not zero.
    const source = officialValue != null ? "official" as const
      : gpsValue != null ? "gps" as const
      : enabled && veoValue != null && (!needsConfirmation || confirmed)
        ? (needsConfirmation ? "veo_confirmed" as const : "veo" as const)
        : "missing" as const;
    return {
      key, label, unit, choice,
      value: source === "official" ? officialValue : source === "gps" ? gpsValue
        : source === "veo" || source === "veo_confirmed" ? veoValue : null,
      source, officialValue, gpsValue, veoValue,
      needsReview: needsConfirmation && officialValue == null && veoValue != null && !confirmed,
    };
  });
}
