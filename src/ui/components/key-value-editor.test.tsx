// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { KeyValueEditor, type KeyValueRow } from "./key-value-editor";

afterEach(cleanup);

function Harness({ initialRows = [] }: { initialRows?: KeyValueRow[] }) {
  const [rows, setRows] = useState(initialRows);
  return (
    <KeyValueEditor
      rows={rows}
      onChange={setRows}
      keyPlaceholder="Header"
      valuePlaceholder="Value"
    />
  );
}

describe("KeyValueEditor", () => {
  it("adds a row when typing in the trailing row", () => {
    render(<Harness />);

    fireEvent.change(screen.getByLabelText("Header"), {
      target: { value: "X-Test" },
    });

    const keys = screen.getAllByPlaceholderText("Header");
    expect(keys).toHaveLength(2);
    expect((keys[0] as HTMLInputElement).value).toBe("X-Test");
    expect((keys[1] as HTMLInputElement).value).toBe("");

    fireEvent.change(screen.getAllByPlaceholderText("Value")[0]!, {
      target: { value: "123" },
    });

    expect(screen.getByDisplayValue("123")).toBeTruthy();
  });

  it("adds a row from the trailing value field", () => {
    render(<Harness />);

    fireEvent.change(screen.getByLabelText("Value"), {
      target: { value: "typed" },
    });

    const keys = screen.getAllByPlaceholderText("Header");
    expect(keys).toHaveLength(2);
    expect((keys[0] as HTMLInputElement).value).toBe("");
    expect(screen.getByDisplayValue("typed")).toBeTruthy();
  });

  it("removes a row", () => {
    render(
      <Harness
        initialRows={[{ id: "1", key: "X-Test", value: "1", enabled: true }]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove row" }));

    expect(screen.queryByDisplayValue("X-Test")).toBeNull();
    expect(screen.getAllByPlaceholderText("Header")).toHaveLength(1);
  });

  it("toggles a row's enabled state", () => {
    render(
      <Harness
        initialRows={[{ id: "1", key: "X-Test", value: "1", enabled: true }]}
      />,
    );

    const checkbox = screen.getByRole("checkbox", {
      name: "Enable X-Test",
    }) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    fireEvent.click(checkbox);

    expect(checkbox.checked).toBe(false);
  });

  it("masks secret values until the field is focused", () => {
    render(
      <Harness
        initialRows={[
          {
            id: "1",
            key: "Authorization",
            value: "Bearer abc",
            enabled: true,
          },
          { id: "2", key: "Accept", value: "application/json", enabled: true },
        ]}
      />,
    );

    const secret = screen.getByDisplayValue("Bearer abc");
    expect(secret.getAttribute("type")).toBe("password");

    fireEvent.focus(secret);
    expect(secret.getAttribute("type")).toBe("text");

    fireEvent.blur(secret);
    expect(secret.getAttribute("type")).toBe("password");

    const plain = screen.getByDisplayValue("application/json");
    expect(plain.getAttribute("type")).toBe("text");
  });
});
