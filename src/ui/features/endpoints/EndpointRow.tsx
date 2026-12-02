import { Link } from "wouter";

import type { Endpoint } from "@/core/model";
import { MethodLabel, Select, Switch, Tooltip, cn } from "@/ui/components";
import { setActiveVariant, updateEndpoint } from "./endpoint-mutations";
import { MiddleTruncate } from "./MiddleTruncate";
import { resolveUrlText } from "./ResolvedUrl";
import { endpointRoute } from "./routes";
import { useHitFlash } from "./use-hit-flash";

export interface EndpointRowProps {
  groupId: string;
  endpoint: Endpoint;
  variables: Record<string, string>;
  /** Lifetime hits for this endpoint (SPEC §8.1). */
  hitCount: number;
  /** True once the first counter read landed; suppress the initial flash. */
  hitFlashEnabled: boolean;
  /** Show a checkbox so the row can join a bulk move. */
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (selected: boolean) => void;
}

/** One endpoint per DESIGN "Endpoint row". */
export function EndpointRow({
  groupId,
  endpoint,
  variables,
  hitCount,
  hitFlashEnabled,
  selectable = false,
  selected = false,
  onSelectedChange,
}: EndpointRowProps) {
  const label = endpoint.name || endpoint.url || "endpoint";
  const resolved = resolveUrlText(endpoint.url, endpoint.urlMatch, variables);
  const activeVariant =
    endpoint.variants.find(
      (variant) => variant.id === endpoint.activeVariantId,
    ) ?? endpoint.variants[0];
  const showVariantSelect = endpoint.variants.length > 1;
  const flashStyle = useHitFlash(hitCount, hitFlashEnabled);

  return (
    <li className="border-b border-border last:border-b-0">
      <div
        style={flashStyle}
        className={cn(
          "group flex h-8 items-center gap-1 pr-1 hover:bg-surface-hover",
          selected && "bg-surface-selected",
          !endpoint.enabled && "text-subtle-foreground",
        )}
      >
        {selectable ? (
          <div className="pl-2">
            <input
              type="checkbox"
              className="size-3.5 shrink-0 accent-accent"
              aria-label={`Select ${label}`}
              checked={selected}
              onChange={(event) => onSelectedChange?.(event.target.checked)}
            />
          </div>
        ) : null}
        <div className={selectable ? undefined : "pl-2"}>
          <Switch
            aria-label={`Enable ${label}`}
            checked={endpoint.enabled}
            onCheckedChange={(enabled) => {
              void updateEndpoint(groupId, endpoint.id, { enabled });
            }}
          />
        </div>
        <Link
          href={endpointRoute(endpoint.id)}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-[4px] px-1 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
        >
          {endpoint.enabled ? (
            <MethodLabel method={endpoint.method} />
          ) : (
            <span className="inline-block w-14 shrink-0 font-mono text-sm font-medium text-subtle-foreground">
              {endpoint.method.toUpperCase()}
            </span>
          )}
          <Tooltip
            content={
              <span className="block max-w-64 break-all font-mono text-xs">
                {resolved || "No URL yet"}
              </span>
            }
          >
            <span className="flex min-w-0 flex-1">
              <MiddleTruncate
                text={endpoint.url || "No URL yet"}
                className="min-w-0 flex-1"
              />
            </span>
          </Tooltip>
          <span
            className={cn(
              "max-w-[40%] shrink-0 truncate text-xs",
              endpoint.enabled
                ? "text-muted-foreground"
                : "text-subtle-foreground",
            )}
          >
            {!showVariantSelect && activeVariant?.name}
          </span>
        </Link>
        {showVariantSelect && (
          <div className="w-28 shrink-0">
            <Select
              aria-label={`Variant for ${label}`}
              value={endpoint.activeVariantId}
              onValueChange={(variantId) => {
                void setActiveVariant(groupId, endpoint.id, variantId);
              }}
              options={endpoint.variants.map((variant) => ({
                value: variant.id,
                label: variant.name,
              }))}
              className={cn(!endpoint.enabled && "text-subtle-foreground!")}
            />
          </div>
        )}

        <span
          title={`${hitCount} ${hitCount === 1 ? "hit" : "hits"}`}
          className="w-7 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground"
        >
          {hitCount}
        </span>
      </div>
    </li>
  );
}
