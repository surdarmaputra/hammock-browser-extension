import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";

import { mergeVariables } from "@/core/compile";
import {
  HTTP_METHODS,
  EndpointMethodSchema,
  type Endpoint,
  type Group,
} from "@/core/model";
import type { UiLayout } from "@/ui/app/router";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  Notice,
  Select,
  SectionLabel,
  Switch,
} from "@/ui/components";
import { Field } from "@/ui/features/groups/Field";
import { SelectionMode, VariantTabs } from "@/ui/features/variants/VariantTabs";
import { VariantEditor } from "@/ui/features/variants/VariantEditor";
import { endpointIssue } from "./endpoint-issue";
import {
  deleteEndpoint,
  duplicateEndpoint,
  moveEndpoint,
  updateEndpoint,
  useEndpointMutationStore,
} from "./endpoint-mutations";
import { ResolvedUrl } from "./ResolvedUrl";
import { ENDPOINTS_ROUTE, endpointRoute } from "./routes";

function EndpointFields({
  groupId,
  endpoint,
  variables,
  issue,
  layout,
}: {
  groupId: string;
  endpoint: Endpoint;
  variables: Record<string, string>;
  issue: string | null;
  layout: UiLayout;
}) {
  const [name, setName] = useState(endpoint.name);
  const [url, setUrl] = useState(endpoint.url);

  useEffect(() => {
    setName(endpoint.name);
  }, [endpoint.name]);

  useEffect(() => {
    setUrl(endpoint.url);
  }, [endpoint.url]);

  const commitName = () => {
    const next = name.trim();
    setName(next);
    if (next !== endpoint.name) {
      void updateEndpoint(groupId, endpoint.id, { name: next });
    }
  };

  const commitUrl = () => {
    const next = url.trim();
    setUrl(next);
    if (next !== endpoint.url) {
      void updateEndpoint(groupId, endpoint.id, { url: next });
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <Field label="Name" layout={layout}>
        <Input
          aria-label="Endpoint name"
          placeholder="Optional label"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </Field>

      <Field label="Method" layout={layout}>
        <Select
          aria-label="Method"
          value={endpoint.method}
          onValueChange={(value) => {
            const parsed = EndpointMethodSchema.safeParse(value);
            if (!parsed.success) return;
            void updateEndpoint(groupId, endpoint.id, { method: parsed.data });
          }}
          options={[
            ...HTTP_METHODS.map((method) => ({
              value: method,
              label: method,
            })),
            { value: "ANY", label: "ANY" },
          ]}
        />
      </Field>

      <Field label="URL" layout={layout}>
        <div className="flex min-w-0 flex-col gap-1">
          <Input
            mono
            aria-label="URL"
            placeholder="{{baseUrl}}/api/users"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            onBlur={commitUrl}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          {endpoint.urlMatch === "path" ? (
            <p className="text-xs text-muted-foreground">
              Paste the full URL. Query params must match exactly; end with * to
              allow others, e.g. ?level=PROVINCE&*
            </p>
          ) : null}
          <ResolvedUrl
            url={url}
            urlMatch={endpoint.urlMatch}
            variables={variables}
          />
          {issue ? <Notice tone="danger">{issue}</Notice> : null}
        </div>
      </Field>

      <Field label="Options" layout={layout}>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <Switch
              aria-label="Endpoint enabled"
              checked={endpoint.enabled}
              onCheckedChange={(enabled) => {
                void updateEndpoint(groupId, endpoint.id, { enabled });
              }}
            />
            Enabled
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              aria-label="Regex"
              checked={endpoint.urlMatch === "regex"}
              onCheckedChange={(regex) => {
                void updateEndpoint(groupId, endpoint.id, {
                  urlMatch: regex ? "regex" : "path",
                });
              }}
            />
            Regex
          </label>
        </div>
      </Field>
    </section>
  );
}

function EndpointDetailBody({
  group,
  endpoint,
  layout,
}: {
  group: Group;
  endpoint: Endpoint;
  layout: UiLayout;
}) {
  const state = useAppStore((store) => store.state);
  const error = useEndpointMutationStore((store) => store.error);
  const [, navigate] = useLocation();
  const [selectedVariantId, setSelectedVariantId] = useState(
    endpoint.activeVariantId,
  );
  const [deleteOpen, setDeleteOpen] = useState(false);

  const index = group.endpoints.findIndex(
    (candidate) => candidate.id === endpoint.id,
  );
  const selected =
    endpoint.variants.find((variant) => variant.id === selectedVariantId) ??
    endpoint.variants.find(
      (variant) => variant.id === endpoint.activeVariantId,
    ) ??
    endpoint.variants[0]!;
  const label = endpoint.name || endpoint.url || "Untitled endpoint";
  const issue = state ? endpointIssue(state, group, endpoint) : null;
  const variables = state ? mergeVariables(state.globalVariables, group) : {};

  return (
    <div className="flex flex-col gap-4 p-3">
      <div className="flex items-center gap-1">
        <IconButton
          label="Back to endpoints"
          onClick={() => navigate(ENDPOINTS_ROUTE)}
        >
          <ArrowLeft />
        </IconButton>
        <h2 className="min-w-0 flex-1 truncate text-lg font-medium">{label}</h2>
      </div>

      {error ? <Notice tone="danger">{error}</Notice> : null}

      <EndpointFields
        groupId={group.id}
        endpoint={endpoint}
        variables={variables}
        issue={issue}
        layout={layout}
      />

      <section className="flex flex-col gap-2 border-t border-border pt-3">
        <SectionLabel>Variants</SectionLabel>
        <VariantTabs
          groupId={group.id}
          endpoint={endpoint}
          selectedVariantId={selected.id}
          onSelectVariant={setSelectedVariantId}
        />
        {endpoint.variants.length > 1 ? (
          <SelectionMode
            value={endpoint.selection}
            onChange={(selection) => {
              void updateEndpoint(group.id, endpoint.id, { selection });
            }}
          />
        ) : null}
        <VariantEditor
          key={selected.id}
          groupId={group.id}
          endpointId={endpoint.id}
          method={endpoint.method}
          variant={selected}
          layout={layout}
        />
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button
          variant="secondary"
          onClick={() => {
            void duplicateEndpoint(group.id, endpoint.id).then((id) => {
              if (id) navigate(endpointRoute(id));
            });
          }}
        >
          Duplicate endpoint
        </Button>
        <Button
          variant="secondary"
          disabled={index <= 0}
          onClick={() => {
            void moveEndpoint(group.id, endpoint.id, "up");
          }}
        >
          Move up
        </Button>
        <Button
          variant="secondary"
          disabled={index === group.endpoints.length - 1}
          onClick={() => {
            void moveEndpoint(group.id, endpoint.id, "down");
          }}
        >
          Move down
        </Button>
        <Button variant="secondary" danger onClick={() => setDeleteOpen(true)}>
          Delete endpoint
        </Button>
      </div>

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete endpoint?"
        description={`"${label}" and its variants are removed.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              danger
              onClick={() => {
                void deleteEndpoint(group.id, endpoint.id).then((deleted) => {
                  if (!deleted) return;
                  setDeleteOpen(false);
                  navigate(ENDPOINTS_ROUTE);
                });
              }}
            >
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

/** `#/mocks/:endpointId`: endpoint fields, variants and response editor. */
export function EndpointDetail({ layout }: { layout: UiLayout }) {
  const { endpointId } = useParams<{ endpointId: string }>();
  const [, navigate] = useLocation();
  const group = useAppStore(
    (store) =>
      store.state?.groups.find(
        (candidate) => candidate.id === store.selectedGroupId,
      ) ?? null,
  );
  const endpoint =
    group?.endpoints.find((candidate) => candidate.id === endpointId) ?? null;

  if (!group) return null;

  if (!endpoint) {
    return (
      <div className="p-3">
        <EmptyState
          text="This endpoint no longer exists."
          actions={
            <Button
              variant="secondary"
              onClick={() => navigate(ENDPOINTS_ROUTE)}
            >
              Back to endpoints
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <EndpointDetailBody
      key={endpoint.id}
      group={group}
      endpoint={endpoint}
      layout={layout}
    />
  );
}
