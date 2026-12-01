import { describe, expect, it } from "vitest";
import { createEndpoint, createVariant } from "./defaults";
import { EndpointSchema } from "./model";

describe("createEndpoint", () => {
  it("returns a schema-valid endpoint", () => {
    expect(EndpointSchema.safeParse(createEndpoint()).success).toBe(true);
  });

  it("points activeVariantId at the first variant by default", () => {
    const first = createVariant("First");
    const endpoint = createEndpoint({
      variants: [first, createVariant("Second")],
    });

    expect(endpoint.activeVariantId).toBe(first.id);
  });

  it("keeps an explicit activeVariantId", () => {
    const second = createVariant("Second");
    const endpoint = createEndpoint({
      variants: [createVariant("First"), second],
      activeVariantId: second.id,
    });

    expect(endpoint.activeVariantId).toBe(second.id);
  });
});
