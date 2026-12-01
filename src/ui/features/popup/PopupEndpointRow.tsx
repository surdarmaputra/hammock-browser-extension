import type { Endpoint } from "@/core/model";
import { MethodLabel, Select, Switch, cn } from "@/ui/components";
import { setActiveVariant, setEndpointEnabled } from "./popup-actions";

export interface PopupEndpointRowProps {
  groupId: string;
  endpoint: Endpoint;
  hitCount: number;
  onError: (message: string | null) => void;
}

export function PopupEndpointRow({
  groupId,
  endpoint,
  hitCount,
  onError,
}: PopupEndpointRowProps) {
  const label = endpoint.name || endpoint.url;
  const disabled = !endpoint.enabled;

  const run = (action: Promise<void>) => {
    onError(null);
    void action.catch((error: unknown) => {
      onError(
        `Could not save changes: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  };

  return (
    <div
      className={cn(
        "group flex h-7 items-center gap-2 pl-3 pr-2 hover:bg-surface-hover",
        disabled && "text-subtle-foreground",
      )}
    >
      <Switch
        aria-label={`Enable ${label}`}
        checked={endpoint.enabled}
        onCheckedChange={(enabled) =>
          run(setEndpointEnabled(groupId, endpoint.id, enabled))
        }
      />
      <MethodLabel
        method={endpoint.method}
        className={cn(disabled && "text-subtle-foreground!")}
      />
      <span
        dir="rtl"
        title={endpoint.url}
        className="min-w-0 flex-1 overflow-hidden text-left text-ellipsis whitespace-nowrap font-mono text-sm"
      >
        <bdi>{endpoint.url}</bdi>
      </span>
      <span
        title={`${hitCount} ${hitCount === 1 ? "hit" : "hits"}`}
        className="w-6 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground"
      >
        {hitCount}
      </span>
      <div className="w-28 shrink-0">
        <Select
          aria-label={`Variant for ${label}`}
          value={endpoint.activeVariantId}
          onValueChange={(variantId) =>
            run(setActiveVariant(groupId, endpoint.id, variantId))
          }
          options={endpoint.variants.map((variant) => ({
            value: variant.id,
            label: variant.name,
          }))}
          className={cn(disabled && "text-subtle-foreground!")}
        />
      </div>
    </div>
  );
}
