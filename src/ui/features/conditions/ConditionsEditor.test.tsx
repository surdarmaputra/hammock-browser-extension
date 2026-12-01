// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { ConditionGroup } from "@/core/model";
import { ConditionsEditor } from "./ConditionsEditor";

afterEach(cleanup);

function Harness() {
  const [conditions, setConditions] = useState<ConditionGroup | null>(null);
  return (
    <div>
      <ConditionsEditor
        method="POST"
        conditions={conditions}
        onChange={setConditions}
      />
      <pre data-testid="conditions">{JSON.stringify(conditions)}</pre>
    </div>
  );
}

function storedConditions(): ConditionGroup | null {
  return JSON.parse(
    screen.getByTestId("conditions").textContent ?? "null",
  ) as ConditionGroup | null;
}

describe("ConditionsEditor", () => {
  it("keeps a new empty group when its AND/OR is toggled", () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole("button", { name: "Add group" }));

    // The root and the new nested group each render a segmented control.
    const orOptions = screen.getAllByRole("radio", { name: "OR" });
    expect(orOptions).toHaveLength(2);
    fireEvent.click(orOptions[1]!);

    const conditions = storedConditions();
    expect(conditions).not.toBeNull();
    expect(conditions?.items).toHaveLength(1);
    expect(conditions?.items[0]).toMatchObject({ op: "or", items: [] });
  });
});
