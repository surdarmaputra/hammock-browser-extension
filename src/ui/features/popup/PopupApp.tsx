import { useEffect, useMemo, useState } from "react";
import { browser } from "wxt/browser";

import { matchesSitePattern } from "@/core/match/site";
import type { Endpoint, Group } from "@/core/model";
import type { HitTotals } from "@/storage/hits-repo";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  EmptyState,
  Input,
  Notice,
  SectionLabel,
  Switch,
} from "@/ui/components";
import { PopupEndpointRow } from "./PopupEndpointRow";
import { PopupEnvironmentSwitcher } from "./PopupEnvironmentSwitcher";
import { usePopupTab } from "./use-popup-tab";
import { useTabHits } from "./use-tab-hits";

function matchesQuery(endpoint: Endpoint, needle: string): boolean {
  if (needle === "") return true;
  return (
    endpoint.name.toLowerCase().includes(needle) ||
    endpoint.url.toLowerCase().includes(needle) ||
    endpoint.method.toLowerCase().includes(needle)
  );
}

function PopupGroup({
  group,
  endpoints,
  hits,
  onError,
}: {
  group: Group;
  endpoints: Endpoint[];
  hits: HitTotals;
  onError: (message: string | null) => void;
}) {
  return (
    <section aria-label={group.name}>
      <div className="flex h-9 items-center gap-2 px-3">
        <SectionLabel className="min-w-0 flex-1 truncate">
          {group.name}
        </SectionLabel>
        <PopupEnvironmentSwitcher group={group} />
      </div>
      {endpoints.length > 0 ? (
        <ul>
          {endpoints.map((endpoint) => (
            <li key={endpoint.id}>
              <PopupEndpointRow
                groupId={group.id}
                endpoint={endpoint}
                hitCount={hits.endpoints[endpoint.id]?.count ?? 0}
                onError={onError}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-3 pb-1 text-sm text-subtle-foreground">
          No endpoints.
        </p>
      )}
    </section>
  );
}

export function PopupApp() {
  const initialize = useAppStore((store) => store.initialize);
  const status = useAppStore((store) => store.status);
  const state = useAppStore((store) => store.state);
  const storeError = useAppStore((store) => store.error);
  const setSettingsEnabled = useAppStore((store) => store.setSettingsEnabled);
  const tab = usePopupTab();
  const hits = useTabHits(tab.tabId);

  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    initialize();
  }, [initialize]);

  const groups = useMemo(() => {
    const tabUrl = tab.url;
    if (!state || tabUrl === null) return [];
    return state.groups.filter(
      (group) =>
        group.enabled &&
        group.sites.some((site) => matchesSitePattern(site, tabUrl)),
    );
  }, [state, tab.url]);

  const needle = query.trim().toLowerCase();
  const sections = groups
    .map((group) => ({
      group,
      endpoints: group.endpoints.filter((endpoint) =>
        matchesQuery(endpoint, needle),
      ),
    }))
    .filter((section) => needle === "" || section.endpoints.length > 0);

  const openSidePanel = () => {
    if (tab.windowId === null) return;
    browser.sidePanel
      .open({ windowId: tab.windowId })
      .catch((cause: unknown) => {
        setError(
          `Could not open the side panel: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      });
  };

  const settingsEnabled = state?.settings.enabled ?? true;
  const notice = error ?? storeError;

  const body = () => {
    if (status === "failed") {
      return (
        <div className="flex flex-col items-start gap-2 p-3">
          <Notice tone="danger">
            {storeError ?? "Could not load Hammock state."}
          </Notice>
          <Button variant="secondary" onClick={initialize}>
            Retry
          </Button>
        </div>
      );
    }

    if (status !== "ready" || tab.status === "loading") {
      return <p className="p-3 text-sm text-muted-foreground">Loading…</p>;
    }

    if (tab.status === "unavailable") {
      return (
        <div className="p-3">
          <Notice tone="danger">
            Could not read the current tab
            {tab.error === null ? "." : `: ${tab.error}`}
          </Notice>
        </div>
      );
    }

    if (tab.url === null) {
      return (
        <div className="p-3">
          <EmptyState text="This tab's URL is unavailable, so no groups are shown." />
        </div>
      );
    }

    if (groups.length === 0) {
      return (
        <div className="p-3">
          <EmptyState text="No groups for this site." />
        </div>
      );
    }

    if (sections.length === 0) {
      return (
        <p className="p-3 text-sm text-subtle-foreground">
          No endpoints match.
        </p>
      );
    }

    return (
      <div className="divide-y divide-border">
        {sections.map(({ group, endpoints }) => (
          <PopupGroup
            key={group.id}
            group={group}
            endpoints={endpoints}
            hits={hits}
            onError={setError}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="flex max-h-[560px] w-[360px] flex-col overflow-hidden bg-background text-foreground">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
        <span className="min-w-0 flex-1 truncate text-base font-semibold">
          Hammock
        </span>
        <Switch
          aria-label="Hammock enabled"
          checked={settingsEnabled}
          onCheckedChange={(enabled) => void setSettingsEnabled(enabled)}
        />
      </header>

      <div className="shrink-0 border-b border-border px-3 py-2">
        <Input
          type="search"
          aria-label="Search endpoints"
          placeholder="Search endpoints"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {notice ? (
        <div className="px-3 pt-2">
          <Notice tone="danger">{notice}</Notice>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">{body()}</div>

      <footer className="flex shrink-0 justify-end border-t border-border px-3 py-2">
        <Button
          variant="secondary"
          onClick={openSidePanel}
          disabled={tab.windowId === null}
        >
          Open side panel
        </Button>
      </footer>
    </div>
  );
}
