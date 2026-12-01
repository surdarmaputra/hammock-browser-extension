import type { ReactNode } from "react";

import type { UiLayout } from "@/ui/app/router";
import { SectionLabel } from "@/ui/components";

/** Label-left in the dashboard, label-above in the side panel (DESIGN). */
export function Field({
  label,
  layout,
  children,
}: {
  label: string;
  layout: UiLayout;
  children: ReactNode;
}) {
  if (layout === "dashboard") {
    return (
      <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        {children}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <SectionLabel>{label}</SectionLabel>
      {children}
    </div>
  );
}
