import { useEffect, useRef, useState } from "react";

import {
  Button,
  Dialog,
  Input,
  Notice,
  SectionLabel,
  Switch,
} from "@/ui/components";

import { useAgentAccess } from "./use-agent-access";

const PORT_ERROR = "Enter a port between 1024 and 65535.";

function parsePort(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number(trimmed);
  return port >= 1024 && port <= 65535 ? port : null;
}

export function AgentAccessDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { settings, status, save } = useAgentAccess();
  const [portDraft, setPortDraft] = useState(String(settings.port));
  const [portError, setPortError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const wasOpen = useRef(false);

  useEffect(() => {
    // Reset on opening only: a save refreshes `settings` and must not wipe an
    // in-progress edit.
    if (open && !wasOpen.current) {
      setPortDraft(String(settings.port));
      setPortError(null);
      setCopyState("idle");
    }
    wasOpen.current = open;
  }, [open, settings.port]);

  useEffect(() => {
    if (copyState !== "copied") return;
    const timer = setTimeout(() => setCopyState("idle"), 1_500);
    return () => clearTimeout(timer);
  }, [copyState]);

  const commitPort = (raw: string) => {
    const port = parsePort(raw);
    if (port === null) {
      setPortError(PORT_ERROR);
      return;
    }
    setPortError(null);
    setPortDraft(String(port));
    if (port !== settings.port) void save({ port });
  };

  const url = `http://127.0.0.1:${settings.port}/mcp`;
  const connected = settings.enabled && status?.state === "connected";
  const statusText = !settings.enabled
    ? "Off"
    : connected
      ? "Connected"
      : `Waiting for hammock-mcp on 127.0.0.1:${settings.port}`;

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Agent access"
      description="Let a local MCP server read and manage this Hammock install."
      footer={
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-base">Allow agents to connect</span>
          <Switch
            aria-label="Allow agents to connect"
            checked={settings.enabled}
            onCheckedChange={(enabled) => void save({ enabled })}
          />
        </div>

        <div className="flex flex-col gap-1">
          <SectionLabel>Port</SectionLabel>
          <Input
            aria-label="Port"
            mono
            inputMode="numeric"
            value={portDraft}
            onChange={(event) => {
              const next = event.target.value;
              setPortDraft(next);
              setPortError(parsePort(next) === null ? PORT_ERROR : null);
            }}
            onBlur={() => commitPort(portDraft)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitPort(portDraft);
              }
            }}
          />
          {portError ? <Notice tone="danger">{portError}</Notice> : null}
        </div>

        <div className="flex flex-col gap-1">
          <SectionLabel>Status</SectionLabel>
          <p className="text-sm text-foreground">{statusText}</p>
          {settings.enabled && status?.error ? (
            <Notice tone="warning">{status.error}</Notice>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <SectionLabel>MCP URL</SectionLabel>
          <div className="flex items-center gap-2">
            <Input
              aria-label="MCP URL"
              mono
              readOnly
              value={url}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button onClick={() => void copyUrl()}>Copy</Button>
            {copyState === "copied" ? (
              <span className="text-sm text-muted-foreground">Copied</span>
            ) : null}
            {copyState === "failed" ? (
              <span className="text-sm text-danger">Copy failed.</span>
            ) : null}
          </div>
        </div>

        <p className="text-sm text-muted-foreground">
          Run <code className="font-mono">pnpm mcp</code> in your Hammock
          checkout, then add this URL to your agent. See README → Use with AI
          agents.
        </p>
      </div>
    </Dialog>
  );
}
