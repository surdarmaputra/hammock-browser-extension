import type { HammockState } from "../model";

export function setGlobalEnabled(draft: HammockState, enabled: boolean): void {
  draft.settings.enabled = enabled;
}
