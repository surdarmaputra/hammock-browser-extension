/**
 * MAIN-world entry: keep the latest ruleset and patch `fetch` before the page
 * runs any script (SPEC §2.2, §7.3).
 */

import { isPageMessage } from "@/runtime/messages";
import { installFetchMock } from "./fetch";
import { createReadyGate } from "./ready";
import { installXhrMock } from "./xhr";

export function installInterceptor(): void {
  const gate = createReadyGate();

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (!isPageMessage(event.data)) return;
    if (event.data.type !== "ruleset") return;
    gate.setRuleset(event.data.ruleset);
  });

  installFetchMock(gate);
  installXhrMock(gate);
}
