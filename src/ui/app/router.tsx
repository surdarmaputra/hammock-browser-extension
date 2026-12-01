import { Redirect, Route, Switch, useLocation } from "wouter";

import { Tabs } from "@/ui/components";
import { EndpointDetail } from "@/ui/features/endpoints/EndpointDetail";
import { MocksList } from "@/ui/features/endpoints/MocksList";
import { ENDPOINTS_ROUTE } from "@/ui/features/endpoints/routes";
import { GroupSettings } from "@/ui/features/groups/GroupSettings";
import { TEST_ROUTE } from "@/ui/features/test-request/routes";
import { TestRequestView } from "@/ui/features/test-request/TestRequestView";
import { VARIABLES_ROUTE } from "@/ui/features/variables/routes";
import { VariablesView } from "@/ui/features/variables/VariablesView";
import { LogView } from "@/ui/features/log/LogView";
import { LOG_ROUTE } from "@/ui/features/log/routes";

export type UiLayout = "sidepanel" | "dashboard";

export const MOCKS_ROUTE = ENDPOINTS_ROUTE;
export const GROUP_ROUTE = "/group";

const VIEW_ROUTES = new Set([
  GROUP_ROUTE,
  VARIABLES_ROUTE,
  TEST_ROUTE,
  LOG_ROUTE,
]);

export function AppRoutes({ layout }: { layout: UiLayout }) {
  const [location, navigate] = useLocation();
  const active = VIEW_ROUTES.has(location) ? location : MOCKS_ROUTE;

  return (
    <>
      <div className="shrink-0 px-2">
        <Tabs
          aria-label="Views"
          value={active}
          onValueChange={navigate}
          items={[
            { value: MOCKS_ROUTE, label: "Mocks" },
            { value: LOG_ROUTE, label: "Log" },
            { value: VARIABLES_ROUTE, label: "Variables" },
            { value: GROUP_ROUTE, label: "Group" },
          ]}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Switch>
          <Route path={`${MOCKS_ROUTE}/:endpointId`}>
            {() => <EndpointDetail layout={layout} />}
          </Route>
          <Route path={MOCKS_ROUTE}>{() => <MocksList />}</Route>
          <Route path={GROUP_ROUTE}>
            {() => <GroupSettings layout={layout} />}
          </Route>
          <Route path={VARIABLES_ROUTE}>{() => <VariablesView />}</Route>
          <Route path={TEST_ROUTE}>
            {() => <TestRequestView layout={layout} />}
          </Route>
          <Route path={LOG_ROUTE}>{() => <LogView />}</Route>
          <Redirect to={MOCKS_ROUTE} />
        </Switch>
      </div>
    </>
  );
}
