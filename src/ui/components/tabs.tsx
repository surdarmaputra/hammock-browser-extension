import { Plus } from "lucide-react";
import { Tabs as TabsPrimitive } from "radix-ui";
import type { ReactNode } from "react";

import { IconButton } from "./button";
import { cn } from "./cn";

export interface TabItem {
  value: string;
  label: ReactNode;
}

export interface TabsProps {
  value: string;
  onValueChange: (value: string) => void;
  items: TabItem[];
  /** Renders a trailing "+" that adds a tab (for example a variant). */
  onAdd?: () => void;
  addLabel?: string;
  className?: string;
  "aria-label"?: string;
}

export function Tabs({
  value,
  onValueChange,
  items,
  onAdd,
  addLabel = "Add tab",
  className,
  "aria-label": ariaLabel,
}: TabsProps) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={onValueChange} asChild>
      <div className={cn("min-w-0", className)}>
        <TabsPrimitive.List
          aria-label={ariaLabel}
          className="flex h-8 min-w-0 items-stretch overflow-x-auto border-b border-border"
        >
          {items.map((item) => (
            <TabsPrimitive.Trigger
              key={item.value}
              value={item.value}
              className="relative inline-flex shrink-0 items-center px-2.5 text-base font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-transparent data-[state=active]:text-foreground data-[state=active]:after:bg-accent"
            >
              {item.label}
            </TabsPrimitive.Trigger>
          ))}
          {onAdd ? (
            <div className="flex shrink-0 items-center pl-1 pr-1">
              <IconButton label={addLabel} onClick={onAdd}>
                <Plus />
              </IconButton>
            </div>
          ) : null}
        </TabsPrimitive.List>
      </div>
    </TabsPrimitive.Root>
  );
}
