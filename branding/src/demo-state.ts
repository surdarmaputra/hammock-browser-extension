import {
  HammockStateSchema,
  type ConditionGroup,
  type Endpoint,
  type Group,
  type HammockState,
  type Header,
  type Variant,
} from "../../src/core/model";
import type { HitTotals } from "../../src/storage/hits-repo";

const CREATED_AT = Date.UTC(2026, 10, 12, 8, 15);
const UPDATED_AT = Date.UTC(2026, 11, 1, 16, 40);

function defaultHeaders(id: string): Header[] {
  return [
    {
      id: `${id}-cache`,
      key: "cache-control",
      value: "no-store",
      enabled: true,
    },
  ];
}

function jsonVariant(
  id: string,
  name: string,
  status: number,
  payload: unknown,
  options: {
    conditions?: ConditionGroup | null;
    delayMs?: number;
    headers?: Header[];
  } = {},
): Variant {
  return {
    id,
    name,
    conditions: options.conditions ?? null,
    response: {
      kind: "mock",
      status,
      statusText: "",
      headers: options.headers ?? defaultHeaders(id),
      body: { type: "json", content: JSON.stringify(payload, null, 2) },
      delay:
        options.delayMs === undefined
          ? { mode: "none" }
          : { mode: "fixed", ms: options.delayMs },
    },
  };
}

function failureVariant(id: string, name: string, failure: "network-error"): Variant {
  return {
    id,
    name,
    conditions: null,
    response: { kind: "failure", failure, delay: { mode: "none" } },
  };
}

function group(
  id: string,
  name: string,
  endpoints: Endpoint[],
  envId: string,
  baseUrl: string,
): Group {
  return {
    id,
    name,
    enabled: true,
    sites: ["http://localhost/*"],
    variables: [],
    environments: [
      {
        id: envId,
        name: "local",
        variables: [{ id: `${envId}-base`, key: "baseUrl", value: baseUrl, enabled: true }],
      },
      {
        id: `${envId}-staging`,
        name: "staging",
        variables: [
          {
            id: `${envId}-staging-base`,
            key: "baseUrl",
            value: "https://staging.harbor-goods.example",
            enabled: true,
          },
        ],
      },
    ],
    activeEnvironmentId: envId,
    endpoints,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  };
}

const outOfStock: ConditionGroup = {
  id: "conditions-orders-out-of-stock",
  op: "and",
  items: [
    {
      id: "condition-order-sku",
      source: "body-json",
      key: "sku",
      operator: "equals",
      value: "HAMMOCK-01",
      caseSensitive: false,
    },
    {
      id: "condition-order-quantity",
      source: "body-json",
      key: "quantity",
      operator: "gte",
      value: "5",
      caseSensitive: false,
    },
  ],
};

const shopEndpoints: Endpoint[] = [
  {
    id: "endpoint-products",
    name: "List products",
    enabled: true,
    method: "GET",
    url: "{{baseUrl}}/api/products",
    urlMatch: "path",
    tags: ["catalog"],
    selection: "active",
    activeVariantId: "variant-products-success",
    variants: [
      jsonVariant(
        "variant-products-success",
        "200 OK",
        200,
        {
          data: [
            {
              id: "prod_01",
              sku: "HAMMOCK-01",
              name: "Canvas hammock",
              price: 8900,
              currency: "USD",
              stock: 42,
            },
            {
              id: "prod_02",
              sku: "HAMMOCK-02",
              name: "Rope hammock",
              price: 12900,
              currency: "USD",
              stock: 8,
            },
            {
              id: "prod_03",
              sku: "STRAP-01",
              name: "Tree straps",
              price: 1900,
              currency: "USD",
              stock: 120,
            },
          ],
          meta: { page: 1, perPage: 20, total: 3 },
        },
      ),
      jsonVariant("variant-products-empty", "Empty shelf", 200, {
        data: [],
        meta: { page: 1, perPage: 20, total: 0 },
      }),
      jsonVariant("variant-products-error", "Server error", 500, {
        error: "internal_error",
        message: "The catalog service is unavailable. Try again.",
        requestId: "req_4f21c8",
      }),
    ],
  },
  {
    id: "endpoint-product",
    name: "Product detail",
    enabled: true,
    method: "GET",
    url: "{{baseUrl}}/api/products/:id",
    urlMatch: "path",
    tags: ["catalog"],
    selection: "active",
    activeVariantId: "variant-product-success",
    variants: [
      jsonVariant(
        "variant-product-success",
        "200 OK",
        200,
        {
          id: "prod_02",
          sku: "HAMMOCK-02",
          name: "Rope hammock",
          price: 12900,
          stock: 8,
        },
        { headers: [] },
      ),
      jsonVariant("variant-product-missing", "Not found", 404, {
        error: "not_found",
        message: "No product matches prod_99.",
      }),
    ],
  },
  {
    id: "endpoint-cart",
    name: "Add to cart",
    enabled: true,
    method: "POST",
    url: "{{baseUrl}}/api/cart",
    urlMatch: "path",
    tags: ["checkout"],
    selection: "active",
    activeVariantId: "variant-cart-success",
    variants: [
      jsonVariant(
        "variant-cart-success",
        "Created",
        201,
        {
          id: "cart_8f31",
          items: [
            {
              sku: "HAMMOCK-02",
              name: "Rope hammock",
              quantity: 1,
              unitPrice: 12900,
            },
          ],
          subtotal: 12900,
          currency: "USD",
        },
      ),
      jsonVariant(
        "variant-cart-out-of-stock",
        "Out of stock",
        409,
        {
          error: "out_of_stock",
          message: "HAMMOCK-01 has no stock left.",
          sku: "HAMMOCK-01",
          available: 0,
        },
        {
          conditions: {
            id: "conditions-cart-out-of-stock",
            op: "and",
            items: [
              {
                id: "condition-cart-sku",
                source: "body-json",
                key: "sku",
                operator: "equals",
                value: "HAMMOCK-01",
                caseSensitive: false,
              },
            ],
          },
        },
      ),
      jsonVariant("variant-cart-error", "Server error", 500, {
        error: "internal_error",
        message: "The cart service is unavailable. Try again.",
      }),
    ],
  },
  {
    id: "endpoint-orders",
    name: "Create order",
    enabled: true,
    method: "POST",
    url: "{{baseUrl}}/api/orders",
    urlMatch: "path",
    tags: ["checkout"],
    selection: "active",
    activeVariantId: "variant-orders-success",
    variants: [
      jsonVariant(
        "variant-orders-success",
        "Created",
        201,
        {
          id: "ord_1042",
          status: "confirmed",
          total: 17900,
          currency: "USD",
          estimatedDelivery: "2026-12-09",
        },
      ),
      jsonVariant(
        "variant-orders-out-of-stock",
        "Out of stock",
        409,
        {
          error: "out_of_stock",
          message: "HAMMOCK-01 has no stock left.",
          sku: "HAMMOCK-01",
          available: 0,
        },
        { conditions: outOfStock },
      ),
      jsonVariant("variant-orders-error", "Server error", 500, {
        error: "internal_error",
        message: "The order service is unavailable. Try again.",
        requestId: "req_7c2a91",
      }),
      jsonVariant(
        "variant-orders-slow",
        "Slow 3 s",
        201,
        { id: "ord_1043", status: "confirmed", total: 17900, currency: "USD" },
        { delayMs: 3000 },
      ),
      failureVariant("variant-orders-network", "Network failure", "network-error"),
    ],
  },
];

const authEndpoints: Endpoint[] = [
  {
    id: "endpoint-login",
    name: "Sign in",
    enabled: true,
    method: "POST",
    url: "{{baseUrl}}/api/auth/login",
    urlMatch: "path",
    tags: ["auth"],
    selection: "active",
    activeVariantId: "variant-login-success",
    variants: [
      jsonVariant("variant-login-success", "Success 200", 200, {
        token: "eyJhbGciOiJIUzI1NiJ9.demo-signature",
        user: { id: "usr_07", name: "Ada Lovelace", email: "ada@example.test" },
        expiresIn: 3600,
      }),
      jsonVariant("variant-login-invalid", "Invalid credentials", 401, {
        error: "invalid_credentials",
        message: "The email or password is incorrect.",
      }),
    ],
  },
  {
    id: "endpoint-session",
    name: "Current session",
    enabled: true,
    method: "GET",
    url: "{{baseUrl}}/api/auth/session",
    urlMatch: "path",
    tags: ["auth"],
    selection: "active",
    activeVariantId: "variant-session-success",
    variants: [
      jsonVariant("variant-session-success", "Signed in", 200, {
        user: { id: "usr_07", name: "Ada Lovelace", role: "customer" },
        scopes: ["cart:write", "orders:read"],
      }),
    ],
  },
];

export const demoState: HammockState = HammockStateSchema.parse({
  schemaVersion: 1,
  settings: { enabled: true, logLevel: "hits" },
  globalVariables: [],
  groups: [
    group(
      "group-shop",
      "Shop API",
      shopEndpoints,
      "env-shop-local",
      "http://localhost:4317",
    ),
    group(
      "group-auth",
      "Auth",
      authEndpoints,
      "env-auth-local",
      "http://localhost:4317",
    ),
  ],
});

const JUST_NOW = Date.UTC(2026, 11, 2, 9, 30);

export const demoHits: HitTotals = {
  endpoints: {
    "endpoint-products": {
      count: 184,
      lastHitAt: JUST_NOW,
      variants: { "variant-products-success": 180, "variant-products-empty": 4 },
    },
    "endpoint-product": {
      count: 61,
      lastHitAt: JUST_NOW,
      variants: { "variant-product-success": 61 },
    },
    "endpoint-cart": {
      count: 27,
      lastHitAt: JUST_NOW,
      variants: { "variant-cart-success": 25, "variant-cart-out-of-stock": 2 },
    },
    "endpoint-orders": {
      count: 9,
      lastHitAt: JUST_NOW,
      variants: {
        "variant-orders-success": 8,
        "variant-orders-network": 1,
      },
    },
    "endpoint-login": {
      count: 12,
      lastHitAt: JUST_NOW,
      variants: { "variant-login-success": 11, "variant-login-invalid": 1 },
    },
    "endpoint-session": {
      count: 4,
      lastHitAt: JUST_NOW,
      variants: { "variant-session-success": 4 },
    },
  },
};
