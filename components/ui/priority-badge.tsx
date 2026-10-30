const PRIORITY_STYLES: Record<string, string> = {
  low: "bg-subtle text-muted-foreground ring-border",
  normal: "bg-blue-soft text-blue ring-blue-border",
  high: "bg-amber-soft text-amber ring-amber-border",
  critical: "bg-red-soft text-red ring-red-border",
  urgent: "bg-red-soft text-red ring-red-border",
};

export function PriorityBadge({ priority = "normal" }: { priority?: string | null }) {
  const normalized = priority?.toLowerCase() || "normal";
  const label = normalized.charAt(0).toUpperCase() + normalized.slice(1);

  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-1 text-[11px] font-semibold ring-1 ring-inset ${PRIORITY_STYLES[normalized] ?? PRIORITY_STYLES.normal}`}
    >
      {label}
    </span>
  );
}
