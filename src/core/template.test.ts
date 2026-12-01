import { describe, expect, it } from "vitest";
import { renderTemplate } from "./template";

describe("renderTemplate", () => {
  it("replaces a known variable", () => {
    expect(
      renderTemplate("{{baseUrl}}/users", {
        baseUrl: "https://api.acme.dev",
      }),
    ).toBe("https://api.acme.dev/users");
  });

  it("allows whitespace inside the braces", () => {
    expect(renderTemplate("{{ baseUrl }}", { baseUrl: "x" })).toBe("x");
  });

  it("replaces every occurrence", () => {
    expect(renderTemplate("{{a}}-{{a}}", { a: "1" })).toBe("1-1");
  });

  it("leaves unknown names unchanged", () => {
    expect(
      renderTemplate("{{baseUrl}}/{{request.method}}", { baseUrl: "x" }),
    ).toBe("x/{{request.method}}");
  });

  it("inserts an empty value verbatim", () => {
    expect(renderTemplate("[{{empty}}]", { empty: "" })).toBe("[]");
  });

  it("returns text without placeholders unchanged", () => {
    expect(renderTemplate("/users", {})).toBe("/users");
  });
});
