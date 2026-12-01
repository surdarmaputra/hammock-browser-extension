/**
 * ISOLATED-world entry: compile the ruleset for this frame and hand it to the
 * interceptor; recompile on every state change (SPEC §2.2, §2.3).
 */

import { compileRuleset } from "@/core/compile";
import { loadState, subscribeState } from "@/storage/state-repo";
import { postPageMessage } from "../messages";

export function startBridge(): void {
  const postRuleset = async () => {
    try {
      const state = await loadState();
      postPageMessage({
        source: "hammock",
        type: "ruleset",
        ruleset: compileRuleset(state, location.href),
      });
    } catch (error) {
      console.warn("Hammock: could not post the ruleset", error);
    }
  };

  // The MAIN-world listener may begin after this script; the follow-up post
  // closes that gap, and is harmless once the interceptor is listening.
  void postRuleset();
  setTimeout(() => void postRuleset(), 0);
  subscribeState(() => void postRuleset());
}
