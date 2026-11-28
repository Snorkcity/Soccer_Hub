import { useState } from "react";
import {
  useUpdateVeoRecordingSettings,
  type VeoRecordingSettings,
  type VeoPlayerRecord,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Check, Loader2, AlertCircle } from "lucide-react";
import { invalidateVeoQueries } from "./VeoRecordingTypeControl";

const CLEAR = "__clear__";

/** Recording-only name assignment for one of our jersey rows. */
export function VeoPlayerAssignSelect({ leagueId, veoId, year, row, settings }: {
  leagueId: number; veoId: number; year?: string; row: VeoPlayerRecord; settings: VeoRecordingSettings | undefined;
}) {
  const qc = useQueryClient();
  const mut = useUpdateVeoRecordingSettings();
  const [status, setStatus] = useState<{ kind: "saved" | "error"; msg: string } | null>(null);

  if (row.team.side === "opponent") return null;
  if (row.team.side === "unassigned") {
    return <span className="text-[11px] text-muted-foreground whitespace-normal" title="Veo could not tell which team this player was on">Team not known, cannot be named</span>;
  }
  if (!settings) return null;
  if (!settings.campaignYear) return <span className="text-[11px] text-muted-foreground whitespace-normal">No confirmed campaign, naming unavailable</span>;
  if (settings.roster.length === 0) return <span className="text-[11px] text-muted-foreground whitespace-normal">No {settings.campaignYear} Firsts/U23 squad to assign from</span>;

  const assignment = settings.assignments.find((a) => a.identityKey === row.identityKey);
  const value = assignment ? String(assignment.rosterPlayerId) : "";

  const save = (v: string) => {
    setStatus(null);
    const rosterPlayerId = v === CLEAR ? null : Number(v);
    mut.mutate(
      { data: { leagueId, veoId, ...(year ? { year } : {}), identityKey: row.identityKey, rosterPlayerId } },
      {
        onSuccess: () => { setStatus({ kind: "saved", msg: rosterPlayerId == null ? "Cleared" : "Saved" }); invalidateVeoQueries(qc); },
        onError: (e) => setStatus({ kind: "error", msg: e instanceof Error && e.message ? e.message : "Not saved" }),
      },
    );
  };

  return (
    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <Select value={value} onValueChange={save} disabled={!settings.canEdit || mut.isPending}>
        <SelectTrigger className="h-8 w-[170px] bg-background text-xs" data-testid={`select-assign-${row.identityKey}`}>
          <SelectValue placeholder={settings.canEdit ? "Name this player" : "Not named"} />
        </SelectTrigger>
        <SelectContent>
          {assignment && <SelectItem value={CLEAR}>Clear (use Veo / official)</SelectItem>}
          {settings.roster.map((p) => (
            <SelectItem key={p.id} value={String(p.id)}>{p.playerName} · {p.squad}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {mut.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      {!mut.isPending && status?.kind === "saved" && <span className="flex items-center gap-0.5 text-[11px] text-green-600 dark:text-green-400"><Check className="h-3 w-3" />{status.msg}</span>}
      {!mut.isPending && status?.kind === "error" && <span className="flex items-center gap-0.5 text-[11px] text-destructive whitespace-normal max-w-[160px]" title={status.msg}><AlertCircle className="h-3 w-3 shrink-0" />{status.msg}</span>}
    </div>
  );
}
