import type { ReactNode } from "react";

import { cn } from "./cn";

export type StatusPillTone = "accent" | "muted";

/** Small filled status pill; groups use it for On (accent) and Off (muted). */
export function StatusPill({
  tone = "muted",
  children,
}: {
  tone?: StatusPillTone;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-4 shrink-0 items-center rounded-full px-1.5 text-xs font-medium leading-none",
        tone === "accent"
          ? "bg-accent text-accent-foreground"
          : "bg-surface-hover text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}
