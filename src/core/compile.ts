import type {
  Endpoint,
  Group,
  HammockState,
  HttpMethod,
  Variable,
  Variant,
} from "./model";
import { matchesSitePattern } from "./match/site";
import { parsePathPattern, type UrlMatcher } from "./match/url";
import { renderTemplate } from "./template";

export interface RulesetIssue {
  groupId: string;
  endpointId: string;
  message: string;
}

export interface CompiledEndpoint {
  groupId: string;
  groupName: string;
  endpointId: string;
  endpointName: string;
  method: HttpMethod | "ANY";
  matcher: UrlMatcher;
  selection: Endpoint["selection"];
  activeVariantId: string;
  variants: Variant[];
  /** Merged global < group < active environment, enabled variables only. */
  variables: Record<string, string>;
}

export interface CompiledRuleset {
  enabled: boolean;
  logLevel: HammockState["settings"]["logLevel"];
  /** Sorted by SPEC §4.3, highest specificity first. */
  endpoints: CompiledEndpoint[];
  /** Patterns that could not be compiled, e.g. an invalid regex. */
  issues: RulesetIssue[];
}

interface RankedEndpoint {
  endpoint: CompiledEndpoint;
  groupIndex: number;
  endpointIndex: number;
  methodRank: number;
  kindRank: number;
  literalCount: number;
  paramCount: number;
  hasGlob: number;
  queryCount: number;
  queryClosed: number;
}

/**
 * Compile state plus the current page URL into a sorted, request-ready
 * ruleset (SPEC §4.4). Never throws: bad patterns become `issues` and their
 * endpoints are left out.
 */
export function compileRuleset(
  state: HammockState,
  pageUrl: string,
): CompiledRuleset {
  const issues: RulesetIssue[] = [];
  const ranked: RankedEndpoint[] = [];

  state.groups.forEach((group, groupIndex) => {
    if (!group.enabled) return;
    // A group with no sites is scoped nowhere, so it never applies.
    const siteMatched =
      group.sites.length > 0 &&
      group.sites.some((site) => matchesSitePattern(site, pageUrl));
    if (!siteMatched) return;
    const variables = mergeVariables(state.globalVariables, group);

    group.endpoints.forEach((endpoint, endpointIndex) => {
      if (!endpoint.enabled) return;
      const compiled = compileMatcher(endpoint, variables);
      if ("message" in compiled) {
        issues.push({
          groupId: group.id,
          endpointId: endpoint.id,
          message: compiled.message,
        });
        return;
      }
      ranked.push({
        endpoint: {
          groupId: group.id,
          groupName: group.name,
          endpointId: endpoint.id,
          endpointName: endpoint.name,
          method: endpoint.method,
          matcher: compiled.matcher,
          selection: endpoint.selection,
          activeVariantId: endpoint.activeVariantId,
          variants: endpoint.variants,
          variables,
        },
        groupIndex,
        endpointIndex,
        ...rankMatcher(endpoint.method, compiled.matcher),
      });
    });
  });

  ranked.sort(compareRanked);

  return {
    enabled: state.settings.enabled,
    logLevel: state.settings.logLevel,
    endpoints: ranked.map(({ endpoint }) => endpoint),
    issues,
  };
}

function compileMatcher(
  endpoint: Endpoint,
  variables: Record<string, string>,
): { matcher: UrlMatcher } | { message: string } {
  if (endpoint.urlMatch === "regex") {
    try {
      new RegExp(endpoint.url);
      return { matcher: { kind: "regex", source: endpoint.url, flags: "" } };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return { message: `invalid regex: ${detail}` };
    }
  }

  const pattern = renderTemplate(endpoint.url, variables);
  try {
    return { matcher: parsePathPattern(pattern) };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { message: `invalid URL pattern: ${detail}` };
  }
}

/** Merge global < group < active environment, enabled variables only (SPEC §5). */
export function mergeVariables(
  globalVariables: Variable[],
  group: Group,
): Record<string, string> {
  const merged: Record<string, string> = {};
  const addEnabled = (variables: Variable[]) => {
    for (const variable of variables) {
      if (variable.enabled) merged[variable.key] = variable.value;
    }
  };

  addEnabled(globalVariables);
  addEnabled(group.variables);
  const environment = group.environments.find(
    (candidate) => candidate.id === group.activeEnvironmentId,
  );
  if (environment) addEnabled(environment.variables);
  return merged;
}

/** Specificity fields compared lexicographically by SPEC §4.3. */
function rankMatcher(
  method: HttpMethod | "ANY",
  matcher: UrlMatcher,
): Pick<
  RankedEndpoint,
  | "methodRank"
  | "kindRank"
  | "literalCount"
  | "paramCount"
  | "hasGlob"
  | "queryCount"
  | "queryClosed"
> {
  const methodRank = method === "ANY" ? 0 : 1;
  if (matcher.kind === "regex") {
    return {
      methodRank,
      kindRank: 0,
      literalCount: 0,
      paramCount: 0,
      hasGlob: 0,
      queryCount: 0,
      queryClosed: 0,
    };
  }

  let literalCount = 0;
  let paramCount = 0;
  let hasGlob = 0;
  for (const segment of matcher.segments) {
    if (segment === "**") {
      hasGlob = 1;
    } else if (
      segment === "*" ||
      (segment.startsWith(":") && segment.length > 1)
    ) {
      paramCount += 1;
    } else {
      literalCount += 1;
    }
  }

  const query = matcher.query;
  return {
    methodRank,
    kindRank: matcher.origin === null ? 1 : 2,
    literalCount,
    paramCount,
    hasGlob,
    queryCount: query?.params.length ?? 0,
    queryClosed: query !== null && !query.open ? 1 : 0,
  };
}

function compareRanked(a: RankedEndpoint, b: RankedEndpoint): number {
  return (
    b.methodRank - a.methodRank ||
    b.kindRank - a.kindRank ||
    b.literalCount - a.literalCount ||
    a.paramCount - b.paramCount ||
    a.hasGlob - b.hasGlob ||
    b.queryCount - a.queryCount ||
    b.queryClosed - a.queryClosed ||
    a.groupIndex - b.groupIndex ||
    a.endpointIndex - b.endpointIndex
  );
}
