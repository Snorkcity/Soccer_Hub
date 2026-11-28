import { useState } from "react";
import {
  useGetVeoRecordingSettings,
  getGetVeoRecordingSettingsQueryKey,
  useUpdateVeoRecordingSettings,
  type VeoRecordingType,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Check, Loader2, AlertCircle } from "lucide-react";

export const RECORDING_TYPE_LABELS: Record<VeoRecordingType, string> = {
  competitive: "Competitive match",
  friendly: "Friendly",
  training_game: "Training game",
  unclassified: "Unclassified",
};

export function invalidateVeoQueries(qc: ReturnType<typeof useQueryClient>) {
  return qc.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === "string" && ["/api/veo", "/api/analytics", "/api/entry", "/api/player-stats"]
      .some(prefix => (q.queryKey[0] as string).startsWith(prefix)),
  });
}

export function useVeoRecordingSettings(leagueId: number, veoId: number, year?: string) {
  const params = { leagueId, veoId, ...(year ? { year } : {}) };
  return useGetVeoRecordingSettings(params, {
    query: { enabled: leagueId > 0 && veoId > 0, queryKey: getGetVeoRecordingSettingsQueryKey(params) },
  });
}

/** One recording-type control for the selected recording (shared by Team and Players). */
export function VeoRecordingTypeControl({ leagueId, veoId, year }: { leagueId: number; veoId: number; year?: string }) {
  const qc = useQueryClient();
  const { data: settings, isLoading, isError } = useVeoRecordingSettings(leagueId, veoId, year);
  const mut = useUpdateVeoRecordingSettings();
  const [status, setStatus] = useState<{ kind: "saved" | "error"; msg: string } | null>(null);

  const save = (value: string) => {
    setStatus(null);
    mut.mutate(
      { data: { leagueId, veoId, ...(year ? { year } : {}), recordingType: value as VeoRecordingType } },
      {
        onSuccess: () => {
          setStatus({ kind: "saved", msg: "Saved" });
          invalidateVeoQueries(qc);
        },
        onError: (e) => setStatus({ kind: "error", msg: e instanceof Error && e.message ? e.message : "Could not save. Try again." }),
      },
    );
  };

  if (isLoading) return <div className="h-9 w-48 rounded-md bg-muted animate-pulse" />;
  if (isError || !settings) return <span className="text-xs text-muted-foreground">Recording type unavailable</span>;

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="control-recording-type">
      <span className="text-muted-foreground">Recording type</span>
      <Select value={settings.recordingType} onValueChange={save} disabled={!settings.canEdit || mut.isPending}>
        <SelectTrigger className="w-[190px] bg-background" data-testid="select-recording-type"><SelectValue /></SelectTrigger>
        <SelectContent>
          {(Object.keys(RECORDING_TYPE_LABELS) as VeoRecordingType[]).map((t) => (
            <SelectItem key={t} value={t}>{RECORDING_TYPE_LABELS[t]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {mut.isPending && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Saving</span>}
      {!mut.isPending && status?.kind === "saved" && <span className="flex items-center gap-1 text-xs text-green-600 dark:text-green-400"><Check className="h-3 w-3" />{status.msg}</span>}
      {!mut.isPending && status?.kind === "error" && <span className="flex items-center gap-1 text-xs text-destructive"><AlertCircle className="h-3 w-3" />{status.msg}</span>}
      {!settings.canEdit && <span className="text-xs text-muted-foreground">Read-only</span>}
    </div>
  );
}
