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

export interface IconButtonProps extends Omit<
  ComponentPropsWithoutRef<"button">,
  "aria-label" | "children"
> {
  /** Accessible name and tooltip text. */
  label: string;
  children: ReactNode;
}

const iconControlClasses =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground hover:bg-surface-hover hover:text-foreground [&_svg]:size-4 [&_svg]:[stroke-width:1.75]";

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
          iconControlClasses,
          "disabled:pointer-events-none disabled:opacity-50",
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

export interface IconLinkProps extends Omit<
  ComponentPropsWithoutRef<"a">,
  "aria-label" | "children" | "href" | "target" | "rel"
> {
  /** Accessible name and tooltip text. */
  label: string;
  /** External URL, opened in a new tab. */
  href: string;
  children: ReactNode;
}

/** Icon-only link to an external page; looks like an `IconButton`. */
export function IconLink({
  label,
  href,
  children,
  className,
  ...props
}: IconLinkProps) {
  return (
    <Tooltip content={label}>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        className={cn(iconControlClasses, focusRing, className)}
        {...props}
      >
        {children}
      </a>
    </Tooltip>
  );
}
