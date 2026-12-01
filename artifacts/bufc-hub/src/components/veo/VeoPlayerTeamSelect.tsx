import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useUpdateVeoRecordingSettings, type VeoPlayerRecord, type VeoRecordingSettings } from "@workspace/api-client-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { invalidateVeoQueries } from "./VeoRecordingTypeControl";

const SOURCE = "__source__";

export function VeoPlayerTeamSelect({ leagueId, veoId, year, row, settings, onSaved }: {
  leagueId: number; veoId: number; year?: string; row: VeoPlayerRecord;
  settings: VeoRecordingSettings | undefined; onSaved: (message: string) => void;
}) {
  const qc = useQueryClient();
  const mutation = useUpdateVeoRecordingSettings();
  const [error, setError] = useState<string | null>(null);
  if (!settings?.canEdit) return null;
  const correction = settings.teamOverrides?.find(o => o.identityKey === row.identityKey);
  return (
    <div className="space-y-1" onClick={event => event.stopPropagation()}>
      <div className="flex items-center gap-1">
        <Select value={correction?.side ?? SOURCE} disabled={mutation.isPending} onValueChange={value => {
          setError(null);
          const teamSide = value === SOURCE ? null : value as "own" | "opponent";
          mutation.mutate({ data: { leagueId, veoId, ...(year ? { year } : {}), identityKey: row.identityKey, teamSide } }, {
            onSuccess: () => {
              onSaved(teamSide === null
                ? "Team correction cleared. The original Veo / official assignment is used again."
                : `Player moved to ${teamSide === "opponent" ? "the opponent" : "our team"} for this recording only. Use the team filters to find them.`);
              void invalidateVeoQueries(qc);
            },
            onError: error => setError(error instanceof Error ? error.message : "Could not save the team correction."),
          });
        }}>
          <SelectTrigger className="h-8 w-[170px] bg-background text-xs"
            aria-label={`Correct team for ${row.identity.hubPlayerName || `shirt ${row.identity.jerseyNumber ?? "unknown"}`}`}
            data-testid={`select-team-${row.identityKey}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SOURCE}>Team: Veo / official</SelectItem>
            <SelectItem value="own">Team: Our team</SelectItem>
            <SelectItem value="opponent">Team: Opponent</SelectItem>
          </SelectContent>
        </Select>
        {mutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>
      {error && <p className="max-w-[190px] text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
