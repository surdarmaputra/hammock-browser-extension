import { X } from "lucide-react";

import type { Condition, ConditionGroup, Endpoint } from "@/core/model";
import {
  Button,
  CodeEditor,
  IconButton,
  Input,
  SectionLabel,
  SegmentedControl,
  Select,
  Switch,
  cn,
} from "@/ui/components";
import {
  MAX_GROUP_DEPTH,
  OPERATOR_LABELS,
  sourceOptionsFor,
  createCondition,
  createConditionGroup,
  hidesValue,
  isConditionGroup,
  keyPlaceholder,
  needsKey,
  operatorsFor,
  showsCaseSensitivity,
  usesCodeEditor,
  valuePlaceholder,
  withOperator,
  withSource,
} from "./conditions-model";

function jsonError(value: string): string | undefined {
  try {
    JSON.parse(value);
    return undefined;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return `Invalid JSON: ${detail}. The schema is saved as-is.`;
  }
}

function ConditionRow({
  method,
  condition,
  onChange,
  onRemove,
}: {
  method: Endpoint["method"];
  condition: Condition;
  onChange: (condition: Condition) => void;
  onRemove: () => void;
}) {
  const numeric = condition.source === "hit-count";
  const sourceOptions = sourceOptionsFor(method, condition.source);
  const code = usesCodeEditor(condition.operator);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-1.5">
        <div className="w-32 shrink-0">
          <Select
            aria-label="Condition source"
            value={condition.source}
            onValueChange={(source) => {
              const option = sourceOptions.find(
                (candidate) => candidate.value === source,
              );
              if (option) onChange(withSource(condition, option.value));
            }}
            options={sourceOptions.map((option) => ({ ...option }))}
          />
        </div>
        {needsKey(condition.source) ? (
          <Input
            mono
            aria-label="Condition key"
            className="flex-1"
            placeholder={keyPlaceholder(condition.source)}
            value={condition.key}
            onChange={(event) =>
              onChange({ ...condition, key: event.target.value })
            }
          />
        ) : (
          <span aria-hidden className="flex-1" />
        )}
        <IconButton label="Remove condition" onClick={onRemove}>
          <X />
        </IconButton>
      </div>

      <div className="flex items-start gap-1.5">
        <div className="w-44 shrink-0">
          <Select
            aria-label="Condition operator"
            value={condition.operator}
            onValueChange={(operator) => {
              const next = operatorsFor(condition.source).find(
                (candidate) => candidate === operator,
              );
              if (next) onChange(withOperator(condition, next));
            }}
            options={operatorsFor(condition.source).map((operator) => ({
              value: operator,
              label: OPERATOR_LABELS[operator],
            }))}
          />
        </div>
        {hidesValue(condition.operator) || code ? (
          <span aria-hidden className="flex-1" />
        ) : (
          <Input
            mono
            aria-label="Condition value"
            className="flex-1"
            inputMode={numeric ? "numeric" : undefined}
            placeholder={valuePlaceholder(condition.source, condition.operator)}
            value={condition.value}
            onChange={(event) =>
              onChange({ ...condition, value: event.target.value })
            }
          />
        )}
      </div>

      {code ? (
        <CodeEditor
          aria-label="Condition value"
          language="json"
          minHeight="80px"
          value={condition.value}
          onChange={(value) => onChange({ ...condition, value })}
          error={jsonError(condition.value)}
        />
      ) : null}

      {showsCaseSensitivity(condition.source, condition.operator) ? (
        <div className="flex items-center gap-1.5">
          <Switch
            aria-label="Case sensitive"
            checked={condition.caseSensitive}
            onCheckedChange={(caseSensitive) =>
              onChange({ ...condition, caseSensitive })
            }
          />
          <span className="text-sm text-muted-foreground">Case sensitive</span>
        </div>
      ) : null}
    </div>
  );
}

function ConditionGroupEditor({
  method,
  group,
  depth,
  onChange,
  onRemove,
}: {
  method: Endpoint["method"];
  group: ConditionGroup;
  depth: number;
  onChange: (group: ConditionGroup) => void;
  onRemove?: () => void;
}) {
  const updateItem = (
    index: number,
    item: Condition | ConditionGroup,
  ): void => {
    onChange({
      ...group,
      items: group.items.map((candidate, candidateIndex) =>
        candidateIndex === index ? item : candidate,
      ),
    });
  };

  const removeItem = (index: number): void => {
    onChange({
      ...group,
      items: group.items.filter(
        (_, candidateIndex) => candidateIndex !== index,
      ),
    });
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        depth > 1 && "border-l-2 border-border pl-2",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <SegmentedControl
          aria-label="Match all or any"
          value={group.op}
          onValueChange={(op) => {
            if (op === "and" || op === "or") onChange({ ...group, op });
          }}
          options={[
            { value: "and", label: "AND" },
            { value: "or", label: "OR" },
          ]}
        />
        <Button
          variant="ghost"
          onClick={() =>
            onChange({ ...group, items: [...group.items, createCondition()] })
          }
        >
          Add condition
        </Button>
        {depth < MAX_GROUP_DEPTH ? (
          <Button
            variant="ghost"
            onClick={() =>
              onChange({
                ...group,
                items: [...group.items, createConditionGroup()],
              })
            }
          >
            Add group
          </Button>
        ) : null}
        {onRemove ? (
          <IconButton
            label="Remove group"
            className="ml-auto"
            onClick={onRemove}
          >
            <X />
          </IconButton>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        {group.items.map((item, index) =>
          isConditionGroup(item) ? (
            <ConditionGroupEditor
              key={item.id}
              method={method}
              group={item}
              depth={depth + 1}
              onChange={(next) => updateItem(index, next)}
              onRemove={() => removeItem(index)}
            />
          ) : (
            <ConditionRow
              key={item.id}
              method={method}
              condition={item}
              onChange={(next) => updateItem(index, next)}
              onRemove={() => removeItem(index)}
            />
          ),
        )}
        {group.items.length === 0 ? (
          <p className="text-sm text-subtle-foreground">
            Empty group matches every request.
          </p>
        ) : null}
      </div>
    </div>
  );
}

export interface ConditionsEditorProps {
  method: Endpoint["method"];
  conditions: ConditionGroup | null;
  onChange: (conditions: ConditionGroup | null) => void;
}

/**
 * Nested AND/OR conditions for one variant (SPEC §6). An empty root is
 * persisted as `null` so variants without conditions stay unconditional.
 */
export function ConditionsEditor({
  method,
  conditions,
  onChange,
}: ConditionsEditorProps) {
  const commit = (next: ConditionGroup): void => {
    onChange(next.items.length === 0 ? null : next);
  };

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3">
      <SectionLabel>Match when</SectionLabel>
      {conditions ? (
        <ConditionGroupEditor
          method={method}
          group={conditions}
          depth={1}
          onChange={commit}
        />
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            Any request matches this variant. Add a condition to pick it by
            header, cookie, body or hit count.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="ghost"
              onClick={() =>
                commit({
                  ...createConditionGroup(),
                  items: [createCondition()],
                })
              }
            >
              Add condition
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                commit({
                  ...createConditionGroup(),
                  items: [createConditionGroup()],
                })
              }
            >
              Add group
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
