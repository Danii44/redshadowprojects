interface TeamAvatarStackProps {
  members: string[];
}

export function TeamAvatarStack({ members }: TeamAvatarStackProps) {
  return (
    <div className="flex -space-x-1" role="img" aria-label={`${members.length} team members`}>
      {members.slice(0, 3).map((initials, idx) => (
        <span
          key={`${initials}-${idx}`}
          className="grid h-6 w-6 place-items-center rounded-full border-2 border-card bg-strong text-[8.5px] font-semibold text-on-strong"
        >
          {initials}
        </span>
      ))}
      {members.length > 3 && (
        <span className="grid h-6 w-6 place-items-center rounded-full border-2 border-card bg-muted text-[8.5px] font-semibold text-secondary-foreground">
          +{members.length - 3}
        </span>
      )}
    </div>
  );
}
