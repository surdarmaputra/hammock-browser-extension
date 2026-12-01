import type { BrowserContext } from "@playwright/test";
import { z } from "zod";
import { expect, test } from "./fixtures";
import { connectMcp, enableAgentAccess, startMcpServer } from "./mcp-helpers";

// Evaluated in the extension service worker, where `chrome` exists at runtime.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
};

const MOCK_RESPONSE = {
  kind: "mock",
  status: 200,
  statusText: "",
  headers: [],
  body: { type: "json", content: '{"users":[]}' },
  delay: { mode: "none" },
};

const STATE = {
  schemaVersion: 1,
  settings: { enabled: true, logLevel: "verbose" },
  globalVariables: [
    { id: "var-global", key: "token", value: "abc", enabled: true },
  ],
  groups: [
    {
      id: "group-local",
      name: "Local API",
      enabled: true,
      sites: ["http://localhost/*"],
      variables: [
        { id: "var-api-key", key: "apiKey", value: "secret", enabled: true },
      ],
      environments: [
        {
          id: "env-local",
          name: "local",
          variables: [
            {
              id: "var-base-url",
              key: "baseUrl",
              value: "http://localhost:4317",
              enabled: true,
            },
          ],
        },
      ],
      activeEnvironmentId: "env-local",
      endpoints: [
        {
          id: "endpoint-users",
          name: "Get users",
          enabled: true,
          method: "GET",
          url: "/api/users",
          urlMatch: "path",
          tags: ["users"],
          selection: "sequence",
          activeVariantId: "variant-success",
          variants: [
            {
              id: "variant-success",
              name: "Success",
              conditions: null,
              response: MOCK_RESPONSE,
            },
            {
              id: "variant-empty",
              name: "Empty",
              conditions: null,
              response: MOCK_RESPONSE,
            },
          ],
        },
        {
          id: "endpoint-delete",
          name: "Delete user",
          enabled: false,
          method: "DELETE",
          url: "/api/users/:id",
          urlMatch: "path",
          tags: [],
          selection: "active",
          activeVariantId: "variant-deleted",
          variants: [
            {
              id: "variant-deleted",
              name: "Deleted",
              conditions: null,
              response: MOCK_RESPONSE,
            },
          ],
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: "group-staging",
      name: "Staging",
      enabled: false,
      sites: [],
      variables: [],
      environments: [],
      activeEnvironmentId: null,
      endpoints: [
        {
          id: "endpoint-health",
          name: "Health check",
          enabled: true,
          method: "ANY",
          url: "https://staging.example.com/ping",
          urlMatch: "path",
          tags: ["ops"],
          selection: "random",
          activeVariantId: "variant-up",
          variants: [
            {
              id: "variant-up",
              name: "Up",
              conditions: null,
              response: MOCK_RESPONSE,
            },
          ],
        },
      ],
      createdAt: 2,
      updatedAt: 2,
    },
  ],
};

test.setTimeout(90_000);

const ConfirmationPayloadSchema = z.object({
  status: z.string(),
  action: z.string(),
  preview: z.record(z.string(), z.unknown()),
  confirmationToken: z.string().optional(),
  expiresAt: z.string().optional(),
});

const StatusPayloadSchema = z.object({
  connected: z.boolean().optional(),
  extension: z
    .object({ globalVariables: z.array(z.object({ key: z.string() })) })
    .optional(),
});

function textOf(result: {
  content?: readonly { type: string; text?: string }[];
}): string {
  const block = result.content?.[0];
  return block?.type === "text" ? (block.text ?? "") : "";
}

async function seed(context: BrowserContext): Promise<void> {
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("extension service worker is not running");
  await worker.evaluate(async (state) => {
    await chrome.storage.local.set({ "hammock:state": state });
  }, STATE);
}

test("delete tools need a confirmed token and delete exactly one target", async ({
  context,
}) => {
  await seed(context);
  const server = await startMcpServer();
  const client = await connectMcp(server.url);

  try {
    await enableAgentAccess(context, server.port);
    await expect
      .poll(
        async () => {
          const result = await client.callTool({
            name: "get_status",
            arguments: {},
          });
          return (
            StatusPayloadSchema.parse(result.structuredContent).connected ===
            true
          );
        },
        { timeout: 20_000 },
      )
      .toBe(true);

    // A delete without a token deletes nothing and returns a preview + token.
    const first = await client.callTool({
      name: "delete_group",
      arguments: { groupId: "group-local" },
    });
    expect(first.isError).not.toBe(true);
    const required = ConfirmationPayloadSchema.parse(first.structuredContent);
    expect(required).toMatchObject({
      status: "confirmation_required",
      action: "delete_group",
      preview: {
        kind: "group",
        id: "group-local",
        name: "Local API",
        endpointCount: 2,
      },
    });
    expect(required.confirmationToken).toEqual(expect.any(String));
    expect(textOf(first)).toContain("Nothing was deleted");
    expect(textOf(first)).toContain("Local API");
    expect(
      (
        await client.callTool({
          name: "get_group",
          arguments: { groupId: "group-local" },
        })
      ).isError,
    ).not.toBe(true);

    // A token issued for endpoint A cannot delete endpoint B.
    const abToken = ConfirmationPayloadSchema.parse(
      (
        await client.callTool({
          name: "delete_endpoint",
          arguments: { groupId: "group-local", endpointId: "endpoint-users" },
        })
      ).structuredContent,
    ).confirmationToken;
    const wrongEndpoint = await client.callTool({
      name: "delete_endpoint",
      arguments: {
        groupId: "group-local",
        endpointId: "endpoint-delete",
        confirmationToken: abToken,
      },
    });
    expect(wrongEndpoint.structuredContent).toMatchObject({
      status: "confirmation_required",
      action: "delete_endpoint",
    });
    expect(textOf(wrongEndpoint)).toContain(
      "The previous token was invalid or expired.",
    );
    expect(
      (
        await client.callTool({
          name: "get_endpoint",
          arguments: { groupId: "group-local", endpointId: "endpoint-delete" },
        })
      ).isError,
    ).not.toBe(true);
    const deletedEndpoint = await client.callTool({
      name: "delete_endpoint",
      arguments: {
        groupId: "group-local",
        endpointId: "endpoint-users",
        confirmationToken: abToken,
      },
    });
    expect(deletedEndpoint.structuredContent).toMatchObject({
      status: "deleted",
      action: "delete_endpoint",
      preview: { kind: "endpoint", id: "endpoint-users", variantCount: 2 },
    });

    // Deleting an endpoint's last variant is invalid, even when confirmed.
    const variantToken = ConfirmationPayloadSchema.parse(
      (
        await client.callTool({
          name: "delete_variant",
          arguments: {
            groupId: "group-local",
            endpointId: "endpoint-delete",
            variantId: "variant-deleted",
          },
        })
      ).structuredContent,
    ).confirmationToken;
    const lastVariant = await client.callTool({
      name: "delete_variant",
      arguments: {
        groupId: "group-local",
        endpointId: "endpoint-delete",
        variantId: "variant-deleted",
        confirmationToken: variantToken,
      },
    });
    expect(lastVariant.isError).toBe(true);
    expect(textOf(lastVariant)).toContain("at least one variant");

    // Environment and variable previews are read from the owning group.
    const environmentToken = ConfirmationPayloadSchema.parse(
      (
        await client.callTool({
          name: "delete_environment",
          arguments: { groupId: "group-local", environmentId: "env-local" },
        })
      ).structuredContent,
    ).confirmationToken;
    const deletedEnvironment = await client.callTool({
      name: "delete_environment",
      arguments: {
        groupId: "group-local",
        environmentId: "env-local",
        confirmationToken: environmentToken,
      },
    });
    expect(deletedEnvironment.structuredContent).toMatchObject({
      status: "deleted",
      action: "delete_environment",
      preview: { kind: "environment", id: "env-local", name: "local" },
    });

    const groupVariableToken = ConfirmationPayloadSchema.parse(
      (
        await client.callTool({
          name: "delete_variable",
          arguments: {
            scope: { kind: "group", groupId: "group-local" },
            key: "apiKey",
          },
        })
      ).structuredContent,
    ).confirmationToken;
    const deletedGroupVariable = await client.callTool({
      name: "delete_variable",
      arguments: {
        scope: { kind: "group", groupId: "group-local" },
        key: "apiKey",
        confirmationToken: groupVariableToken,
      },
    });
    expect(deletedGroupVariable.structuredContent).toMatchObject({
      status: "deleted",
      action: "delete_variable",
      preview: { kind: "variable", key: "apiKey" },
    });

    const globalVariableToken = ConfirmationPayloadSchema.parse(
      (
        await client.callTool({
          name: "delete_variable",
          arguments: { scope: { kind: "global" }, key: "token" },
        })
      ).structuredContent,
    ).confirmationToken;
    await client.callTool({
      name: "delete_variable",
      arguments: {
        scope: { kind: "global" },
        key: "token",
        confirmationToken: globalVariableToken,
      },
    });
    const status = StatusPayloadSchema.parse(
      (await client.callTool({ name: "get_status", arguments: {} }))
        .structuredContent,
    );
    expect(status.extension?.globalVariables).toEqual([]);

    // The group token still deletes the group it was issued for.
    const deletedGroup = await client.callTool({
      name: "delete_group",
      arguments: {
        groupId: "group-local",
        confirmationToken: required.confirmationToken,
      },
    });
    expect(deletedGroup.structuredContent).toMatchObject({
      status: "deleted",
      action: "delete_group",
    });
    expect(
      (
        await client.callTool({
          name: "get_group",
          arguments: { groupId: "group-local" },
        })
      ).isError,
    ).toBe(true);

    // Reusing the consumed token cannot delete another group.
    const replay = await client.callTool({
      name: "delete_group",
      arguments: {
        groupId: "group-staging",
        confirmationToken: required.confirmationToken,
      },
    });
    expect(replay.structuredContent).toMatchObject({
      status: "confirmation_required",
      action: "delete_group",
      preview: { kind: "group", id: "group-staging", name: "Staging" },
    });
    expect(
      (
        await client.callTool({
          name: "get_group",
          arguments: { groupId: "group-staging" },
        })
      ).isError,
    ).not.toBe(true);
  } finally {
    await client.close();
    await server.stop();
  }
});
