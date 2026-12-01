import type { Group } from "@/core/model";
import { useAppStore } from "@/ui/app/store";
import { Select } from "@/ui/components";

export function PopupEnvironmentSwitcher({ group }: { group: Group }) {
  const setActiveEnvironment = useAppStore(
    (store) => store.setActiveEnvironment,
  );

  const options = group.environments.map((environment) => ({
    value: environment.id,
    label: environment.name,
  }));

  return (
    <div className="w-28 shrink-0">
      <Select
        aria-label={`Environment for ${group.name}`}
        value={group.activeEnvironmentId ?? ""}
        onValueChange={(environmentId) =>
          void setActiveEnvironment(group.id, environmentId)
        }
        options={options}
        placeholder="Environment"
        disabled={options.length === 0}
      />
    </div>
  );
}
