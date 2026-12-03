import { Bot } from "lucide-react";
import { useState } from "react";

import { Button, Tooltip, cn } from "@/ui/components";

import { AgentAccessDialog } from "./AgentAccessDialog";
import { useAgentAccess } from "./use-agent-access";

/**
 * Top-bar agent access control: the dot shows the live connection state and
 * the button opens the settings dialog.
 */
export function AgentAccessButton() {
  const { settings, status } = useAgentAccess();
  const [open, setOpen] = useState(false);

  const connected = settings.enabled && status?.state === "connected";
  const state = !settings.enabled ? "off" : connected ? "connected" : "waiting";

  return (
    <>
      <Tooltip content={`Agent access: ${state}`}>
        <Button
          variant="ghost"
          aria-label={`Agent access: ${state}`}
          className="gap-1.5 px-1.5 [&_svg]:size-4 [&_svg]:[stroke-width:1.75]"
          onClick={() => setOpen(true)}
        >
          <Bot />
          <span className="text-sm">Agent</span>
          <span
            aria-hidden
            className={cn(
              "size-1.5 rounded-full",
              state === "connected"
                ? "bg-success"
                : state === "waiting"
                  ? "bg-warning"
                  : "bg-subtle-foreground",
            )}
          />
        </Button>
      </Tooltip>
      <AgentAccessDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
