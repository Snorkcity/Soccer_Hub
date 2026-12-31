import { TRAINING_SESSION_TYPES, type TrainingSessionTypeId } from "@workspace/api-zod";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function SessionTypeSelect({ value, onChange, disabled, testId }: {
  value: TrainingSessionTypeId | null; onChange: (v: TrainingSessionTypeId) => void; disabled?: boolean; testId: string;
}) {
  return (
    <Select value={value ?? ""} onValueChange={v => onChange(v as TrainingSessionTypeId)} disabled={disabled}>
      <SelectTrigger data-testid={testId} aria-label="Session type"><SelectValue placeholder="Choose session type" /></SelectTrigger>
      <SelectContent>{TRAINING_SESSION_TYPES.map(t => <SelectItem key={t.id} value={t.id}>{t.label} · {t.minutes} min</SelectItem>)}</SelectContent>
    </Select>
  );
}
