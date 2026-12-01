import { afterEach, describe, expect, it, vi } from "vitest";

import { CONFIRMATION_TTL_MS, ConfirmationStore } from "./confirm";

const TOOL = "delete_endpoint";
const ARGS = { groupId: "group-local", endpointId: "endpoint-users" };

afterEach(() => {
  vi.useRealTimers();
});

describe("ConfirmationStore", () => {
  it("consumes a token once for the exact tool and arguments", () => {
    const store = new ConfirmationStore();
    const { token } = store.issue(TOOL, ARGS);

    expect(store.consume(TOOL, ARGS, token)).toBe(true);
    expect(store.consume(TOOL, ARGS, token)).toBe(false);
  });

  it("rejects arguments the user did not approve without burning the token", () => {
    const store = new ConfirmationStore();
    const { token } = store.issue(TOOL, ARGS);

    expect(
      store.consume(
        TOOL,
        { groupId: "group-local", endpointId: "endpoint-delete" },
        token,
      ),
    ).toBe(false);
    expect(store.consume(TOOL, ARGS, token)).toBe(true);
  });

  it("rejects a token issued for another tool", () => {
    const store = new ConfirmationStore();
    const { token } = store.issue(TOOL, ARGS);

    expect(store.consume("delete_variant", ARGS, token)).toBe(false);
    expect(store.consume(TOOL, ARGS, token)).toBe(true);
  });

  it("binds arguments regardless of key order and ignores the carrier field", () => {
    const store = new ConfirmationStore();
    const { token } = store.issue(TOOL, ARGS);

    expect(
      store.consume(
        TOOL,
        { endpointId: "endpoint-users", groupId: "group-local" },
        token,
      ),
    ).toBe(true);

    const nested = store.issue("delete_variable", {
      scope: { kind: "environment", groupId: "g", environmentId: "e" },
      key: "token",
    });
    expect(
      store.consume(
        "delete_variable",
        {
          key: "token",
          scope: { environmentId: "e", groupId: "g", kind: "environment" },
          confirmationToken: nested.token,
        },
        nested.token,
      ),
    ).toBe(true);
  });

  it("expires after five minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const store = new ConfirmationStore();
    const { token, expiresAt } = store.issue(TOOL, ARGS);

    expect(expiresAt).toBe("2026-01-01T00:05:00.000Z");
    vi.advanceTimersByTime(CONFIRMATION_TTL_MS - 1);
    expect(store.consume(TOOL, ARGS, token)).toBe(true);
  });

  it("rejects a token at its expiry instant", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const store = new ConfirmationStore();
    const { token } = store.issue(TOOL, ARGS);

    vi.advanceTimersByTime(CONFIRMATION_TTL_MS);
    expect(store.consume(TOOL, ARGS, token)).toBe(false);
  });

  it("rejects an unknown token", () => {
    const store = new ConfirmationStore();
    expect(store.consume(TOOL, ARGS, "not-a-token")).toBe(false);
  });
});
