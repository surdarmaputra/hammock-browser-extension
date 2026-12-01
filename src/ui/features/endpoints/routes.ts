/** Mocks view routes. Lives here so the feature does not import the router. */
export const ENDPOINTS_ROUTE = "/mocks";

export function endpointRoute(endpointId: string): string {
  return `${ENDPOINTS_ROUTE}/${endpointId}`;
}
