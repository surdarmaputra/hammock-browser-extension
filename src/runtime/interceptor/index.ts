/**
 * MAIN-world entry: keep the latest ruleset and patch `fetch` before the page
 * runs any script (SPEC §2.2, §7.3).
 */

import { isPageMessage } from "@/runtime/messages";
import { installFetchMock } from "./fetch";
import { setRequestLogActive } from "./log";
import { createReadyGate } from "./ready";
import { controlStream } from "./stream";
import { installXhrMock } from "./xhr";

export function installInterceptor(): void {
  const gate = createReadyGate();

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (!isPageMessage(event.data)) return;
    if (event.data.type === "ruleset") {
      gate.setRuleset(event.data.ruleset);
      return;
    }
    if (event.data.type === "log-active") {
      setRequestLogActive(event.data.active);
      return;
    }
    if (event.data.type === "stream-control") {
      controlStream(event.data.id, event.data.action);
    }
  });

  installFetchMock(gate);
  installXhrMock(gate);
}
