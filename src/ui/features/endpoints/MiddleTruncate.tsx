import { cn } from "@/ui/components";

export interface MiddleTruncateProps {
  text: string;
  /** Characters kept intact at the end when the text overflows. */
  tailChars?: number;
  className?: string;
}

/**
 * Keeps the tail of a long URL visible while the head truncates with an
 * ellipsis (DESIGN: "Endpoint row").
 */
export function MiddleTruncate({
  text,
  tailChars = 14,
  className,
}: MiddleTruncateProps) {
  const split = text.length > tailChars * 2;
  const head = split ? text.slice(0, -tailChars) : text;
  const tail = split ? text.slice(-tailChars) : "";

  return (
    <span
      title={text}
      className={cn("flex min-w-0 font-mono text-sm", className)}
    >
      <span className="min-w-0 truncate">{head}</span>
      {tail ? <span className="shrink-0">{tail}</span> : null}
    </span>
  );
}
