import { Trash2, X } from "lucide-react";
import { useState } from "react";
import { browser } from "wxt/browser";

import type { Environment, Group } from "@/core/model";
import { isLocalMatchPattern, toMatchPattern } from "@/core/match/site-pattern";
import type { UiLayout } from "@/ui/app/router";
import { useAppStore } from "@/ui/app/store";
import {
  Button,
  Dialog,
  IconButton,
  Input,
  Notice,
  SectionLabel,
  Switch,
  cn,
  type NoticeTone,
} from "@/ui/components";
import { AddEnvironmentDialog } from "@/ui/features/environments/AddEnvironmentDialog";
import { EnvironmentEditor } from "@/ui/features/environments/EnvironmentEditor";
import { Field } from "./Field";

function GroupNameInput({ group }: { group: Group }) {
  const renameGroup = useAppStore((store) => store.renameGroup);
  const [name, setName] = useState(group.name);

  const commit = () => {
    const next = name.trim();
    if (!next) {
      setName(group.name);
      return;
    }
    if (next !== group.name) void renameGroup(group.id, next);
  };

  return (
    <Input
      aria-label="Group name"
      value={name}
      onChange={(event) => setName(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

export function GroupSettings({ layout }: { layout: UiLayout }) {
  const group = useAppStore(
    (store) =>
      store.state?.groups.find(
        (candidate) => candidate.id === store.selectedGroupId,
      ) ?? null,
  );
  const setGroupEnabled = useAppStore((store) => store.setGroupEnabled);
  const addSite = useAppStore((store) => store.addSite);
  const removeSite = useAppStore((store) => store.removeSite);
  const setActiveEnvironment = useAppStore(
    (store) => store.setActiveEnvironment,
  );
  const deleteEnvironment = useAppStore((store) => store.deleteEnvironment);

  const [siteInput, setSiteInput] = useState("");
  const [siteNotice, setSiteNotice] = useState<{
    tone: NoticeTone;
    text: string;
  } | null>(null);
  const [addEnvironmentOpen, setAddEnvironmentOpen] = useState(false);
  const [environmentToDelete, setEnvironmentToDelete] =
    useState<Environment | null>(null);

  if (!group) return null;

  const activeEnvironment =
    group.environments.find(
      (environment) => environment.id === group.activeEnvironmentId,
    ) ??
    group.environments[0] ??
    null;

  const submitSite = async () => {
    const pattern = toMatchPattern(siteInput);
    if (!pattern) {
      setSiteNotice({
        tone: "danger",
        text: "Enter an http(s) site, for example https://api.example.com.",
      });
      return;
    }
    if (group.sites.includes(pattern)) {
      setSiteNotice({ tone: "info", text: `${pattern} is already scoped.` });
      return;
    }
    if (!isLocalMatchPattern(pattern)) {
      let granted: boolean;
      try {
        granted = await browser.permissions.request({ origins: [pattern] });
      } catch {
        granted = false;
      }
      if (!granted) {
        setSiteNotice({
          tone: "danger",
          text: `Permission for ${pattern} was denied. The site was not added.`,
        });
        return;
      }
    }
    await addSite(group.id, pattern);
    setSiteInput("");
    setSiteNotice(null);
  };

  return (
    <div className="flex flex-col gap-4 p-3">
      <section className="flex flex-col gap-3">
        <SectionLabel>Group</SectionLabel>
        <Field label="Name" layout={layout}>
          <GroupNameInput key={group.id} group={group} />
        </Field>
        <Field label="Enabled" layout={layout}>
          <div>
            <Switch
              aria-label="Group enabled"
              checked={group.enabled}
              onCheckedChange={(enabled) =>
                void setGroupEnabled(group.id, enabled)
              }
            />
          </div>
        </Field>
      </section>

      <section className="flex flex-col gap-3 border-t border-border pt-3">
        <SectionLabel>Sites</SectionLabel>
        <div className="flex flex-col">
          {group.sites.length > 0 ? (
            group.sites.map((site) => (
              <div
                key={site}
                className="flex h-8 items-center gap-2 border-b border-border last:border-b-0"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-sm">
                  {site}
                </span>
                <IconButton
                  label={`Remove site ${site}`}
                  onClick={() => void removeSite(group.id, site)}
                >
                  <X />
                </IconButton>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">
              No sites in this group.
            </p>
          )}
        </div>
        <Field label="Site" layout={layout}>
          <div className="flex gap-2">
            <Input
              mono
              aria-label="Site URL"
              placeholder="https://api.example.com"
              value={siteInput}
              onChange={(event) => setSiteInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void submitSite();
                }
              }}
            />
            <Button variant="secondary" onClick={() => void submitSite()}>
              Add site
            </Button>
          </div>
        </Field>
        {siteNotice ? (
          <Notice tone={siteNotice.tone}>{siteNotice.text}</Notice>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 border-t border-border pt-3">
        <SectionLabel>Environments</SectionLabel>
        <div className="flex flex-col">
          {group.environments.length > 0 ? (
            group.environments.map((environment) => {
              const active = environment.id === group.activeEnvironmentId;
              return (
                <div
                  key={environment.id}
                  className="flex h-8 items-center gap-2 border-b border-border last:border-b-0"
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      void setActiveEnvironment(group.id, environment.id)
                    }
                    className={cn(
                      "min-w-0 flex-1 truncate text-left text-base",
                      active
                        ? "font-medium text-accent"
                        : "text-foreground hover:text-accent",
                    )}
                  >
                    {environment.name}
                  </button>
                  {active ? (
                    <span className="shrink-0 text-xs text-accent">Active</span>
                  ) : null}
                  <IconButton
                    label={`Delete environment ${environment.name}`}
                    onClick={() => setEnvironmentToDelete(environment)}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              );
            })
          ) : (
            <p className="text-sm text-muted-foreground">
              No environments in this group.
            </p>
          )}
        </div>
        <div>
          <Button
            variant="secondary"
            onClick={() => setAddEnvironmentOpen(true)}
          >
            Add environment
          </Button>
        </div>
        {activeEnvironment ? (
          <EnvironmentEditor
            key={activeEnvironment.id}
            groupId={group.id}
            environment={activeEnvironment}
            layout={layout}
          />
        ) : null}
      </section>

      <AddEnvironmentDialog
        groupId={group.id}
        open={addEnvironmentOpen}
        onOpenChange={setAddEnvironmentOpen}
      />

      <Dialog
        open={environmentToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setEnvironmentToDelete(null);
        }}
        title="Delete environment?"
        description={
          environmentToDelete
            ? `"${environmentToDelete.name}" and its variables are removed.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setEnvironmentToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              danger
              disabled={!environmentToDelete}
              onClick={() => {
                if (!environmentToDelete) return;
                void deleteEnvironment(group.id, environmentToDelete.id).then(
                  () => setEnvironmentToDelete(null),
                );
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
