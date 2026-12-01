import { createDefaultState } from "./defaults";
import { HammockStateSchema, type HammockState } from "./model";

export const CURRENT_SCHEMA_VERSION = 1;

export interface MigrateResult {
  state: HammockState;
  recovered: boolean;
}

type MigrationStep = (
  state: Record<string, unknown>,
) => Record<string, unknown>;

/**
 * Upgrade from `SCHEMA_VERSION - 1` to `SCHEMA_VERSION`, keyed by the target
 * version. Version 1 is the first shipped version, so there is nothing to
 * upgrade yet; a later version adds its step here.
 */
const MIGRATION_STEPS: Record<number, MigrationStep> = {};

function readSchemaVersion(raw: unknown): number | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const version = (raw as Record<string, unknown>).schemaVersion;
  return typeof version === "number" && Number.isInteger(version)
    ? version
    : undefined;
}

/**
 * Turn whatever is in storage into a valid `HammockState`.
 *
 * Empty storage yields the default state (`recovered: false`). Unknown
 * versions and data that fails validation yield the default state with
 * `recovered: true`; the caller is responsible for copying the raw value
 * aside so it is never dropped silently.
 */
export function migrate(raw: unknown): MigrateResult {
  if (raw === undefined || raw === null) {
    return { state: createDefaultState(), recovered: false };
  }

  let version = readSchemaVersion(raw);
  if (
    version === undefined ||
    version < 1 ||
    version > CURRENT_SCHEMA_VERSION
  ) {
    return { state: createDefaultState(), recovered: true };
  }

  let data: unknown = raw;
  while (version < CURRENT_SCHEMA_VERSION) {
    const step = MIGRATION_STEPS[version + 1];
    if (!step) return { state: createDefaultState(), recovered: true };
    data = step(data as Record<string, unknown>);
    version += 1;
  }

  const parsed = HammockStateSchema.safeParse(data);
  if (!parsed.success) return { state: createDefaultState(), recovered: true };
  return { state: parsed.data, recovered: false };
}
