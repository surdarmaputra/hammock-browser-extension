import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import type { ReactElement } from "react";

import { cn } from "./cn";

export interface MenuItem {
  label: string;
  onSelect?: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

export interface MenuProps {
  trigger: ReactElement;
  items: MenuItem[];
  align?: "start" | "center" | "end";
  "aria-label"?: string;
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
          {items.map((item) => (
            <DropdownMenuPrimitive.Item
              key={item.label}
              onSelect={item.onSelect}
              disabled={item.disabled}
              className={cn(
                "flex h-7 cursor-default select-none items-center rounded-[4px] px-2 text-base outline-none data-[highlighted]:bg-surface-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
                item.destructive ? "text-danger" : "text-foreground",
              )}
            >
              {item.label}
            </DropdownMenuPrimitive.Item>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
