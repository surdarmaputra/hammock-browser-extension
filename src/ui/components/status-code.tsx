import { cn } from "./cn";

export type StatusCodeFailure = "ERR" | "TIMEOUT" | "ABORT";
export type StatusCodeValue = number | StatusCodeFailure;

export interface StatusCodeProps {
  code: StatusCodeValue;
  className?: string;
}

function toneFor(code: StatusCodeValue): string {
  if (typeof code !== "number") return "text-danger";
  if (code >= 200 && code < 300) return "text-success";
  if (code >= 300 && code < 400) return "text-info";
  if (code >= 400 && code < 500) return "text-warning";
  if (code >= 500 && code < 600) return "text-danger";
  return "text-muted-foreground";
}

export function StatusCode({ code, className }: StatusCodeProps) {
  return (
    <span
      className={cn("font-mono text-sm tabular-nums", toneFor(code), className)}
    >
      {code}
    </span>
  );
}
