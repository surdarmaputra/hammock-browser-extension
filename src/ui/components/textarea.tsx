import type { ComponentPropsWithoutRef } from "react";

import { cn } from "./cn";
import { controlChrome, focusRing } from "./classes";

export type TextareaProps = ComponentPropsWithoutRef<"textarea">;

export function Textarea({ className, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(
        "min-h-20 w-full resize-y px-2 py-1.5",
        controlChrome,
        focusRing,
        className,
      )}
      {...props}
    />
  );
}
