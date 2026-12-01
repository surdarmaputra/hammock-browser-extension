import type { ReactNode } from "react";

import { cn } from "./cn";

export interface EmptyStateProps {
  text: string;
  actions?: ReactNode;
  className?: string;
}

export function EmptyState({ text, actions, className }: EmptyStateProps) {
  return (
    <div className={cn("py-2", className)}>
      <p className="text-sm text-muted-foreground">{text}</p>
      {actions ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
