import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import type { ReactNode } from "react";

import { cn } from "./cn";
import { focusRing } from "./classes";

export interface SegmentedOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SegmentedOption[];
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

export function SegmentedControl({
  value,
  onValueChange,
  options,
  disabled,
  className,
  "aria-label": ariaLabel,
}: SegmentedControlProps) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next);
      }}
      disabled={disabled}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex overflow-hidden rounded-[4px] border border-border-strong",
        className,
      )}
    >
      {options.map((option) => (
        <ToggleGroupPrimitive.Item
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className={cn(
            "inline-flex h-7 items-center border-l border-border px-2.5 text-base font-medium text-muted-foreground first:border-l-0 hover:bg-surface-hover hover:text-foreground data-[state=on]:bg-surface-selected data-[state=on]:text-accent disabled:cursor-not-allowed disabled:opacity-50",
            focusRing,
            "focus-visible:outline-offset-[-2px]",
          )}
        >
          {option.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}
