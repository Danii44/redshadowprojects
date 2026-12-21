import React from "react";
import { CheckCircle2 } from "lucide-react";

interface ToastProps {
  message: string | null;
}

export function Toast({ message }: ToastProps) {
  if (!message) return null;

  return (
    <div key={message} role="status" aria-live="polite" aria-atomic="true"
      className="portal-confirm pointer-events-none fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-4 right-4 z-[100] sm:left-auto sm:right-6 sm:max-w-md">
      <div className="flex items-center gap-2.5 rounded-2xl border border-border bg-strong px-4 py-3 text-sm font-medium text-on-strong shadow-xl">
        <CheckCircle2 className="h-4 w-4 text-green shrink-0" />
        <span>{message}</span>
      </div>
    </div>
  );
}
