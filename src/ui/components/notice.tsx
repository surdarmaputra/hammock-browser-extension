import type { ReactNode } from "react";

import { cn } from "./cn";

export type NoticeTone = "info" | "warning" | "danger";

export interface NoticeProps {
  tone?: NoticeTone;
  children: ReactNode;
  className?: string;
}

const toneClasses: Record<NoticeTone, string> = {
  info: "border-info",
  warning: "border-warning",
  danger: "border-danger",
};

export function Notice({ tone = "info", children, className }: NoticeProps) {
  return (
    <div
      role="status"
      className={cn(
        "border-l-2 py-0.5 pl-2 text-sm text-foreground",
        toneClasses[tone],
        className,
      )}
    >
      {children}
    </div>
  );
}
