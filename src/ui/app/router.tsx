import { Redirect, Route, Switch, useLocation } from "wouter";

import { EmptyState, Tabs } from "@/ui/components";
import { GroupSettings } from "@/ui/features/groups/GroupSettings";

export type UiLayout = "sidepanel" | "dashboard";

export const MOCKS_ROUTE = "/mocks";
export const GROUP_ROUTE = "/group";

export function AppRoutes({ layout }: { layout: UiLayout }) {
  const [location, navigate] = useLocation();
  const active = location === GROUP_ROUTE ? GROUP_ROUTE : MOCKS_ROUTE;

  return (
    <>
      <div className="shrink-0 px-2">
        <Tabs
          aria-label="Views"
          value={active}
          onValueChange={navigate}
          items={[
            { value: MOCKS_ROUTE, label: "Mocks" },
            { value: GROUP_ROUTE, label: "Group" },
          ]}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Switch>
          <Route path={MOCKS_ROUTE}>
            {() => (
              <div className="p-3">
                <EmptyState text="No endpoints in this group." />
              </div>
            )}
          </Route>
          <Route path={GROUP_ROUTE}>
            {() => <GroupSettings layout={layout} />}
          </Route>
          <Redirect to={MOCKS_ROUTE} />
        </Switch>
      </div>
    </>
  );
}
