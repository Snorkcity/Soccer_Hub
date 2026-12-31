import { useQueryClient } from "@tanstack/react-query";
import { useUpdateGpsTrainingPlan, getListGpsTrainingQueryKey, type TrainingGpsSession } from "@workspace/api-client-react";
import { sameTypeSessions, trainingSessionType, trainingTypeMinutes, type TrainingSessionTypeId } from "@workspace/api-zod";
import { SessionTypeSelect } from "./SessionTypeSelect";

/** Shows what kind of session is on screen, and lets the coach tag or correct it. */
export function SessionTypeBar({ sessions, session, canWrite }: {
  sessions: TrainingGpsSession[]; session: TrainingGpsSession; canWrite: boolean;
}) {
  const qc = useQueryClient();
  const update = useUpdateGpsTrainingPlan();
  const type = trainingSessionType(session.sessionType);
  const others = type ? sameTypeSessions(sessions, session).length - 1 : 0;

  const retag = (sessionType: TrainingSessionTypeId) => {
    if (session.id == null) return;
    // A planned length the coach typed in stays; only the old default moves.
    const plannedMinutes = session.plannedMinutes === trainingTypeMinutes(session.sessionType)
      ? trainingTypeMinutes(sessionType) : session.plannedMinutes;
    update.mutate({ id: session.id, data: {
      leagueId: session.leagueId, year: session.year, expectedVersion: session.version,
      sessionType, plannedMinutes, scheduledStartTime: session.scheduledStartTime, allowances: session.allowances,
    } }, { onSettled: () => qc.invalidateQueries({ queryKey: getListGpsTrainingQueryKey({ leagueId: session.leagueId, year: session.year }) }) });
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card/40 p-3 sm:flex-row sm:items-center" data-testid="bar-session-type">
      <div className="w-full shrink-0 sm:w-72">
        {canWrite && session.id != null
          ? <SessionTypeSelect value={(type?.id ?? null)} onChange={retag} disabled={update.isPending} testId="select-session-type" />
          : <p className="text-sm font-semibold">{type?.label ?? "Session type not set"}</p>}
      </div>
      <div className="min-w-0 text-xs text-muted-foreground" data-testid="text-session-type-note">
        {type ? <>
          <p className="text-foreground">{type.note}</p>
          <p>{others ? `Averages and ranks across sessions use ${type.short} sessions only (${others} other).` : `First ${type.short} session recorded, so there is nothing to compare it with yet.`}</p>
        </> : <p>No session type set, so this session is compared with all sessions.</p>}
        {update.isError && <p role="alert" className="text-destructive">Could not save the type. Try again.</p>}
      </div>
    </div>
  );
}
