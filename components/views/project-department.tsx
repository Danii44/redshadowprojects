import type { Team } from "@/lib/types";

export function ProjectDepartment({
  teams, value, onChange,
}: {
  teams: Team[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (!teams.length) return null;
  return (
    <label className="text-xs font-semibold text-muted-foreground">
      Project department
      <select
        className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground focus:border-red"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Use team assignments</option>
        {value && !teams.some(t => t.id === value) && (
          <option value={value}>Keep current department</option>
        )}
        {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </label>
  );
}
