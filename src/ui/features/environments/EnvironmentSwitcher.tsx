import { useAppStore } from "@/ui/app/store";
import { Select } from "@/ui/components";

export function EnvironmentSwitcher() {
  const group = useAppStore(
    (store) =>
      store.state?.groups.find(
        (candidate) => candidate.id === store.selectedGroupId,
      ) ?? null,
  );
  const setActiveEnvironment = useAppStore(
    (store) => store.setActiveEnvironment,
  );

  if (!group) return null;
  const options = group.environments.map((environment) => ({
    value: environment.id,
    label: environment.name,
  }));

  return (
    <div className="w-28 shrink-0">
      <Select
        aria-label="Environment"
        value={group.activeEnvironmentId ?? ""}
        onValueChange={(environmentId) =>
          void setActiveEnvironment(group.id, environmentId)
        }
        options={options}
        placeholder={options.length ? "Environment" : "No environments"}
        disabled={options.length === 0}
      />
    </div>
  );
}
