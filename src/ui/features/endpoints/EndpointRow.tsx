import { Link } from "wouter";

import type { Endpoint } from "@/core/model";
import { MethodLabel, Switch, Tooltip, cn } from "@/ui/components";
import { updateEndpoint } from "./endpoint-mutations";
import { MiddleTruncate } from "./MiddleTruncate";
import { resolveUrlText } from "./ResolvedUrl";
import { endpointRoute } from "./routes";

export interface EndpointRowProps {
  groupId: string;
  endpoint: Endpoint;
  variables: Record<string, string>;
}

/** One endpoint per DESIGN "Endpoint row"; hit count is a later issue. */
export function EndpointRow({
  groupId,
  endpoint,
  variables,
}: EndpointRowProps) {
  const label = endpoint.name || endpoint.url || "endpoint";
  const resolved = resolveUrlText(endpoint.url, endpoint.urlMatch, variables);
  const activeVariant =
    endpoint.variants.find(
      (variant) => variant.id === endpoint.activeVariantId,
    ) ?? endpoint.variants[0];

  return (
    <li className="border-b border-border last:border-b-0">
      <div
        className={cn(
          "group flex h-8 items-center gap-1 pr-1 hover:bg-surface-hover",
          !endpoint.enabled && "text-subtle-foreground",
        )}
      >
        <div className="pl-2">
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
            {activeVariant?.name}
          </span>
        </Link>
      </div>
    </li>
  );
}
