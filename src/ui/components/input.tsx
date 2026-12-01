import type { ComponentPropsWithoutRef } from "react";

import { cn } from "./cn";
import { controlChrome, focusRing } from "./classes";

export interface InputProps extends ComponentPropsWithoutRef<"input"> {
  /** Set for values that are data: URLs, header names, JSON paths, variables. */
  mono?: boolean;
}

export function Input({ mono = false, className, ...props }: InputProps) {
  return (
    <input
      className={cn(
        "h-7 w-full min-w-0 px-2",
        controlChrome,
        focusRing,
        mono && "font-mono",
        className,
      )}
      {...props}
    />
  );
}
