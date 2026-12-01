import { cn } from "./cn";

const methodTone: Record<string, string> = {
  GET: "text-success",
  POST: "text-accent",
  PUT: "text-warning",
  PATCH: "text-warning",
  DELETE: "text-danger",
};

export interface MethodLabelProps {
  method: string;
  className?: string;
}

/** Coloured mono method in a fixed 56px column; never a filled badge. */
export function MethodLabel({ method, className }: MethodLabelProps) {
  const name = method.toUpperCase();
  return (
    <span
      className={cn(
        "inline-block w-14 shrink-0 font-mono text-sm font-medium",
        methodTone[name] ?? "text-muted-foreground",
        className,
      )}
    >
      {name}
    </span>
  );
}
