import { compileRuleset } from "@/core/compile";
import type { Endpoint, Group, HammockState } from "@/core/model";

const FALLBACK_SITE = "http://localhost/*";

function pageUrlFor(group: Group): string {
  const site = group.sites[0];
  return site ? site.replace(/\*.*$/, "") : "http://localhost/";
}

/**
 * Compile the group in isolation and read the issue `compileRuleset` reports
 * for this endpoint. The probe forces the group and its endpoints on so a
 * pattern error is visible while editing, even before the endpoint is enabled.
 */
export function endpointIssue(
  state: HammockState,
  group: Group,
  endpoint: Endpoint,
): string | null {
  const probe: HammockState = {
    ...state,
    groups: state.groups.map((candidate) =>
      candidate.id === group.id
        ? {
            ...candidate,
            enabled: true,
            sites: candidate.sites.length ? candidate.sites : [FALLBACK_SITE],
            endpoints: candidate.endpoints.map((item) => ({
              ...item,
              enabled: true,
            })),
          }
        : candidate,
    ),
  };

  const issue = compileRuleset(probe, pageUrlFor(group)).issues.find(
    (candidate) =>
      candidate.groupId === group.id && candidate.endpointId === endpoint.id,
  );
  if (!issue) return null;

  const detail = issue.message.replace(/^invalid (regex|URL pattern): /, "");
  const label = endpoint.urlMatch === "regex" ? "Regex" : "URL pattern";
  return `${label} is invalid: ${detail}. This endpoint is skipped until fixed.`;
}
