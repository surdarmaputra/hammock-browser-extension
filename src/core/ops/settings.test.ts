import { describe, expect, it } from "vitest";

import { createDefaultState } from "../defaults";
import { setGlobalEnabled } from "./settings";

describe("setGlobalEnabled", () => {
  it("updates the global enabled switch", () => {
    const state = createDefaultState();
    state.settings.enabled = false;

    setGlobalEnabled(state, true);

    expect(state.settings.enabled).toBe(true);
  });
});
