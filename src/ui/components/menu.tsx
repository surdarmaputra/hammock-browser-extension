import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import type { ReactElement } from "react";

import { cn } from "./cn";
import { StatusPill, type StatusPillTone } from "./status-pill";

export interface MenuItem {
  label: string;
  onSelect?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Right-aligned status text shown in a pill, for example "Off". */
  hint?: string;
  /** Pill tone for the hint; muted by default. */
  hintTone?: StatusPillTone;
  /** Render the label in the muted tone while keeping the item selectable. */
  muted?: boolean;
  /** Mark the current choice: accent label on the selected surface. */
  selected?: boolean;
}

export interface MenuSeparator {
  type: "separator";
}

export type MenuEntry = MenuItem | MenuSeparator;

export interface MenuProps {
  trigger: ReactElement;
  items: MenuEntry[];
  align?: "start" | "center" | "end";
  "aria-label"?: string;
}

function isSeparator(entry: MenuEntry): entry is MenuSeparator {
  return "type" in entry;
}

export function Menu({
  trigger,
  items,
  align = "start",
  "aria-label": ariaLabel,
}: MenuProps) {
  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>
        {trigger}
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align={align}
          sideOffset={4}
          aria-label={ariaLabel}
          className="hammock-layer z-50 min-w-40 rounded-[6px] p-1"
        >
          {items.map((entry, index) =>
            isSeparator(entry) ? (
              <DropdownMenuPrimitive.Separator
                key={`separator-${index}`}
                className="my-1 h-px bg-border"
              />
            ) : (
              <DropdownMenuPrimitive.Item
                key={`${entry.label}-${index}`}
                onSelect={entry.onSelect}
                disabled={entry.disabled}
                className={cn(
                  "flex h-7 cursor-default select-none items-center justify-between gap-2 rounded-[4px] px-2 text-base outline-none data-[highlighted]:bg-surface-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
                  entry.destructive
                    ? "text-danger"
                    : entry.muted
                      ? "text-subtle-foreground"
                      : entry.selected
                        ? "text-accent"
                        : "text-foreground",
                  entry.selected && "bg-surface-selected font-medium",
                )}
              >
                <span className="min-w-0 flex-1 truncate text-left">
                  {entry.label}
                </span>
                {entry.hint ? (
                  <StatusPill tone={entry.hintTone}>{entry.hint}</StatusPill>
                ) : null}
              </DropdownMenuPrimitive.Item>
            ),
          )}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
