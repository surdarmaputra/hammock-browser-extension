import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "./cn";
import { focusRing } from "./classes";
import { Tooltip } from "./tooltip";

export type ButtonVariant = "primary" | "secondary" | "ghost";

export interface ButtonProps extends ComponentPropsWithoutRef<"button"> {
  variant?: ButtonVariant;
  danger?: boolean;
}

function variantClasses(variant: ButtonVariant, danger: boolean): string {
  if (variant === "primary") {
    return danger
      ? "bg-danger text-accent-foreground hover:bg-danger/90"
      : "bg-accent text-accent-foreground hover:bg-accent/90";
  }

  const tone = danger ? "text-danger" : "text-foreground";
  return variant === "secondary"
    ? cn(
        "border border-border-strong bg-background hover:bg-surface-hover",
        tone,
      )
    : cn("hover:bg-surface-hover", tone);
}

const baseClasses =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-[4px] px-2.5 text-base font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-50";

export function Button({
  variant = "secondary",
  danger = false,
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        baseClasses,
        focusRing,
        variantClasses(variant, danger),
        className,
      )}
      {...props}
    />
  );
}

export interface ButtonLinkProps extends ComponentPropsWithoutRef<"a"> {
  variant?: ButtonVariant;
  danger?: boolean;
}

/** An anchor styled as a button, for actions that navigate. */
export function ButtonLink({
  variant = "secondary",
  danger = false,
  className,
  ...props
}: ButtonLinkProps) {
  return (
    <a
      className={cn(
        baseClasses,
        focusRing,
        variantClasses(variant, danger),
        className,
      )}
      {...props}
    />
  );
}

export interface IconButtonProps extends Omit<
  ComponentPropsWithoutRef<"button">,
  "aria-label" | "children"
> {
  /** Accessible name and tooltip text. */
  label: string;
  children: ReactNode;
}

export function IconButton({
  label,
  children,
  type = "button",
  className,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={label}>
      <button
        type={type}
        aria-label={label}
        className={cn(
          "inline-flex size-7 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground hover:bg-surface-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:[stroke-width:1.75]",
          focusRing,
          className,
        )}
        {...props}
      >
        {children}
      </button>
    </Tooltip>
  );
}
