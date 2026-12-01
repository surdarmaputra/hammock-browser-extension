import { useState } from "react";

import type { Environment, Group, Variable } from "@/core/model";
import { useAppStore } from "@/ui/app/store";
import {
  KeyValueEditor,
  Notice,
  SectionLabel,
  Select,
  type KeyValueRow,
} from "@/ui/components";
import {
  saveEnvironmentVariables,
  saveGlobalVariables,
  saveGroupVariables,
  useVariablesMutationStore,
} from "./variables-mutations";

function VariablesEditor({
  ariaLabel,
  variables,
  onChange,
  noteFor,
}: {
  ariaLabel: string;
  variables: Variable[];
  onChange: (variables: Variable[]) => void;
  noteFor?: (row: KeyValueRow) => string | null;
}) {
  const [rows, setRows] = useState<KeyValueRow[]>(() =>
    variables.map((variable) => ({ ...variable })),
  );
  const [error, setError] = useState<string | null>(null);

  const change = (next: KeyValueRow[]) => {
    setRows(next);
    const keys = next.map((row) => row.key.trim());
    if (new Set(keys).size !== keys.length) {
      setError("Variable keys must be unique within a scope.");
      return;
    }
    setError(null);
    onChange(
      next.map((row) => ({
        id: row.id,
        key: row.key.trim(),
        value: row.value,
        enabled: row.enabled,
      })),
    );
  };

  return (
    <div className="flex flex-col gap-1">
      <KeyValueEditor
        rows={rows}
        onChange={change}
        rowNote={noteFor}
        keyPlaceholder="Variable"
        valuePlaceholder="Value"
        aria-label={ariaLabel}
      />
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </div>
  );
}

function EnvironmentSection({ group }: { group: Group }) {
  const setActiveEnvironment = useAppStore(
    (store) => store.setActiveEnvironment,
  );
  const activeEnvironment: Environment | null =
    group.environments.find(
      (environment) => environment.id === group.activeEnvironmentId,
    ) ??
    group.environments[0] ??
    null;

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3">
      <div className="flex items-center justify-between gap-2">
        <SectionLabel>Environment</SectionLabel>
        <div className="w-32 shrink-0">
          <Select
            aria-label="Variables environment"
            value={activeEnvironment?.id ?? ""}
            onValueChange={(environmentId) =>
              void setActiveEnvironment(group.id, environmentId)
            }
            options={group.environments.map((environment) => ({
              value: environment.id,
              label: environment.name,
            }))}
            placeholder={
              group.environments.length ? "Environment" : "No environments"
            }
            disabled={group.environments.length === 0}
          />
        </div>
      </div>
      {activeEnvironment ? (
        <VariablesEditor
          key={activeEnvironment.id}
          ariaLabel="Environment variables"
          variables={activeEnvironment.variables}
          onChange={(variables) =>
            void saveEnvironmentVariables(
              group.id,
              activeEnvironment.id,
              variables,
            )
          }
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          No environments in this group.
        </p>
      )}
    </section>
  );
}

/** `#/variables`: global, group and active-environment variables in one view. */
export function VariablesView() {
  const state = useAppStore((store) => store.state);
  const group = useAppStore(
    (store) =>
      store.state?.groups.find(
        (candidate) => candidate.id === store.selectedGroupId,
      ) ?? null,
  );
  const error = useVariablesMutationStore((store) => store.error);

  if (!state || !group) return null;

  const environment =
    group.environments.find(
      (candidate) => candidate.id === group.activeEnvironmentId,
    ) ??
    group.environments[0] ??
    null;
  const environmentKeys = new Set(
    (environment?.variables ?? [])
      .filter((variable) => variable.enabled)
      .map((variable) => variable.key),
  );
  const groupKeys = new Set(
    group.variables
      .filter((variable) => variable.enabled)
      .map((variable) => variable.key),
  );

  const groupNote = (row: KeyValueRow) => {
    if (!row.enabled) return null;
    return environmentKeys.has(row.key.trim())
      ? "overridden by environment"
      : null;
  };
  const globalNote = (row: KeyValueRow) => {
    if (!row.enabled) return null;
    const key = row.key.trim();
    if (environmentKeys.has(key)) return "overridden by environment";
    if (groupKeys.has(key)) return "overridden by group";
    return null;
  };

  return (
    <div className="flex flex-col gap-4 p-3">
      {error ? <Notice tone="danger">{error}</Notice> : null}

      <section className="flex flex-col gap-2">
        <SectionLabel>Global</SectionLabel>
        <VariablesEditor
          ariaLabel="Global variables"
          variables={state.globalVariables}
          onChange={(variables) => void saveGlobalVariables(variables)}
          noteFor={globalNote}
        />
      </section>

      <section className="flex flex-col gap-2 border-t border-border pt-3">
        <SectionLabel>Group</SectionLabel>
        <VariablesEditor
          key={group.id}
          ariaLabel="Group variables"
          variables={group.variables}
          onChange={(variables) => void saveGroupVariables(group.id, variables)}
          noteFor={groupNote}
        />
      </section>

      <EnvironmentSection group={group} />
    </div>
  );
}
