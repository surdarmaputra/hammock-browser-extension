import type { BrowserContext, Page, Worker } from "@playwright/test";
import { expect, test } from "./fixtures";

// The evaluate callbacks below run inside the extension service worker, where
// the `chrome` global exists at runtime; this is their compile-time shape.
declare const chrome: {
  storage: { local: { set(items: Record<string, unknown>): Promise<void> } };
  scripting: {
    getRegisteredContentScripts(): Promise<
      { id: string; matches?: string[] }[]
    >;
  };
};

type Conditions = {
  id: string;
  op: "and" | "or";
  items: unknown[];
};

function condition(
  source: string,
  key: string,
  operator: string,
  value: string,
): unknown {
  return {
    id: `condition-${source}-${operator}`,
    source,
    key,
    operator,
    value,
    caseSensitive: false,
  };
}

function mockVariant(
  id: string,
  body: unknown,
  conditions: Conditions | null = null,
) {
  return {
    id,
    name: id,
    conditions,
    response: {
      kind: "mock",
      status: 200,
      statusText: "",
      headers: [
        { id: `${id}-header`, key: "x-hammock", value: id, enabled: true },
      ],
      body: { type: "json", content: JSON.stringify(body) },
      delay: { mode: "none" },
    },
  };
}

function makeState() {
  return {
    schemaVersion: 1,
    settings: { enabled: true, logLevel: "hits" },
    globalVariables: [],
    groups: [
      {
        id: "group-1",
        name: "Local",
        enabled: true,
        sites: ["http://localhost/*"],
        variables: [],
        environments: [],
        activeEnvironmentId: null,
        endpoints: [
          {
            id: "endpoint-plan",
            name: "Plan",
            enabled: true,
            method: "POST",
            url: "/api/plan",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-plan-free",
            variants: [
              mockVariant(
                "variant-plan-premium",
                { variant: "premium" },
                {
                  id: "conditions-plan",
                  op: "and",
                  items: [condition("body-json", "plan", "equals", "premium")],
                },
              ),
              mockVariant("variant-plan-free", { variant: "free" }),
            ],
          },
          {
            id: "endpoint-header",
            name: "Header",
            enabled: true,
            method: "GET",
            url: "/api/header",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-header-free",
            variants: [
              mockVariant(
                "variant-header-premium",
                { variant: "premium" },
                {
                  id: "conditions-header",
                  op: "and",
                  items: [condition("header", "x-plan", "equals", "premium")],
                },
              ),
              mockVariant("variant-header-free", { variant: "free" }),
            ],
          },
          {
            id: "endpoint-counter",
            name: "Counter",
            enabled: true,
            method: "GET",
            url: "/api/counter",
            urlMatch: "path",
            tags: [],
            selection: "active",
            activeVariantId: "variant-counter-first",
            variants: [
              mockVariant("variant-counter-first", { variant: "first" }),
              mockVariant(
                "variant-counter-third",
                { variant: "third" },
                {
                  id: "conditions-counter",
                  op: "and",
                  items: [condition("hit-count", "", "gte", "2")],
                },
              ),
            ],
          },
        ],
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  };
}

function workerFor(context: BrowserContext): Worker {
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("extension service worker is not running");
  return worker;
}

async function seed(context: BrowserContext, state: unknown): Promise<void> {
  await workerFor(context).evaluate(
    (value) => chrome.storage.local.set({ "hammock:state": value }),
    state,
  );
}

async function registeredSites(context: BrowserContext): Promise<string[]> {
  return workerFor(context).evaluate(async () => {
    const scripts = await chrome.scripting.getRegisteredContentScripts();
    return scripts
      .filter((script) => script.id.startsWith("hammock-"))
      .flatMap((script) => script.matches ?? []);
  });
}

async function openCoveredPage(
  context: BrowserContext,
  extensionId: string,
): Promise<Page> {
  await extensionId;
  await seed(context, makeState());
  await expect
    .poll(() => registeredSites(context))
    .toContain("http://localhost/*");
  const page = await context.newPage();
  await page.goto("/");
  return page;
}

test("body-json conditions pick the premium variant and fall back otherwise", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const premium = await page.evaluate(async () => {
    const response = await fetch("/api/plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ plan: "premium" }),
    });
    return {
      variant: response.headers.get("x-hammock"),
      body: (await response.json()) as unknown,
    };
  });
  expect(premium).toEqual({
    variant: "variant-plan-premium",
    body: { variant: "premium" },
  });

  const free = await page.evaluate(async () => {
    const response = await fetch("/api/plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ plan: "free" }),
    });
    return {
      variant: response.headers.get("x-hammock"),
      body: (await response.json()) as unknown,
    };
  });
  expect(free).toEqual({
    variant: "variant-plan-free",
    body: { variant: "free" },
  });
});

test("header conditions pick a variant", async ({ context, extensionId }) => {
  const page = await openCoveredPage(context, extensionId);

  const premium = await page.evaluate(async () => {
    const response = await fetch("/api/header", {
      headers: { "x-plan": "premium" },
    });
    return {
      variant: response.headers.get("x-hammock"),
      body: (await response.json()) as unknown,
    };
  });
  expect(premium).toEqual({
    variant: "variant-header-premium",
    body: { variant: "premium" },
  });

  const free = await page.evaluate(async () => {
    const response = await fetch("/api/header");
    return {
      variant: response.headers.get("x-hammock"),
      body: (await response.json()) as unknown,
    };
  });
  expect(free).toEqual({
    variant: "variant-header-free",
    body: { variant: "free" },
  });
});

test("hit-count sees the count before each request", async ({
  context,
  extensionId,
}) => {
  const page = await openCoveredPage(context, extensionId);

  const variants = await page.evaluate(async () => {
    const seen: unknown[] = [];
    for (let index = 0; index < 3; index += 1) {
      const response = await fetch("/api/counter");
      seen.push({
        variant: response.headers.get("x-hammock"),
        body: (await response.json()) as unknown,
      });
    }
    return seen;
  });

  expect(variants).toEqual([
    { variant: "variant-counter-first", body: { variant: "first" } },
    { variant: "variant-counter-first", body: { variant: "first" } },
    { variant: "variant-counter-third", body: { variant: "third" } },
  ]);
});
