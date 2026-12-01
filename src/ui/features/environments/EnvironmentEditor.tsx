import { useState } from "react";

import type { Environment } from "@/core/model";
import type { UiLayout } from "@/ui/app/router";
import { BASE_URL_KEY } from "@/core/ops/groups";
import { useAppStore } from "@/ui/app/store";
import {
  Input,
  KeyValueEditor,
  Notice,
  SectionLabel,
  type KeyValueRow,
} from "@/ui/components";
import { Field } from "@/ui/features/groups/Field";

interface EnvironmentEditorProps {
  groupId: string;
  environment: Environment;
  layout: UiLayout;
}

export function EnvironmentEditor({
  groupId,
  environment,
  layout,
}: EnvironmentEditorProps) {
  const renameEnvironment = useAppStore((store) => store.renameEnvironment);
  const setEnvironmentBaseUrl = useAppStore(
    (store) => store.setEnvironmentBaseUrl,
  );
  const setEnvironmentVariables = useAppStore(
    (store) => store.setEnvironmentVariables,
  );

  const [name, setName] = useState(environment.name);
  const [baseUrl, setBaseUrl] = useState(
    environment.variables.find((variable) => variable.key === BASE_URL_KEY)
      ?.value ?? "",
  );
  const [rows, setRows] = useState<KeyValueRow[]>(() =>
    environment.variables
      .filter((variable) => variable.key !== BASE_URL_KEY)
      .map((variable) => ({ ...variable })),
  );
  const [variablesError, setVariablesError] = useState<string | null>(null);

  const commitName = () => {
    const next = name.trim();
    if (!next) {
      setName(environment.name);
      return;
    }
    if (next !== environment.name) {
      void renameEnvironment(groupId, environment.id, next);
    }
  };

  const currentBaseUrl =
    environment.variables.find((variable) => variable.key === BASE_URL_KEY)
      ?.value ?? "";
  const commitBaseUrl = () => {
    if (baseUrl.trim() !== currentBaseUrl) {
      void setEnvironmentBaseUrl(groupId, environment.id, baseUrl);
    }
  };

  const changeVariables = (next: KeyValueRow[]) => {
    setRows(next);
    const keys = next.map((row) => row.key.trim());
    if (new Set(keys).size !== keys.length) {
      setVariablesError("Variable keys must be unique.");
      return;
    }
    if (keys.includes(BASE_URL_KEY)) {
      setVariablesError("Edit baseUrl in the Base URL field.");
      return;
    }
    setVariablesError(null);
    void setEnvironmentVariables(
      groupId,
      environment.id,
      next.map((row) => ({ ...row, key: row.key.trim() })),
    );
  };

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3">
      <Field label="Name" layout={layout}>
        <Input
          aria-label="Environment name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </Field>

      <Field label="Base URL" layout={layout}>
        <Input
          mono
          aria-label="Base URL"
          placeholder="https://api.example.com"
          value={baseUrl}
          onChange={(event) => setBaseUrl(event.target.value)}
          onBlur={commitBaseUrl}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </Field>

      <div className="flex flex-col gap-1">
        <SectionLabel>Variables</SectionLabel>
        <KeyValueEditor
          rows={rows}
          onChange={changeVariables}
          keyPlaceholder="Variable"
          valuePlaceholder="Value"
          aria-label="Environment variables"
        />
        {variablesError ? (
          <Notice tone="danger">{variablesError}</Notice>
        ) : null}
      </div>
    </div>
  );
}
