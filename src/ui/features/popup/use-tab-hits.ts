import { useEffect, useState } from "react";

import {
  emptyHitTotals,
  loadTabHits,
  subscribeHitTotals,
  tabHitsKey,
  type HitTotals,
} from "@/storage/hits-repo";

/** Per-tab counters shown on popup endpoint rows (SPEC §8.1). */
export function useTabHits(tabId: number | null): HitTotals {
  const [totals, setTotals] = useState<HitTotals>(emptyHitTotals);

  useEffect(() => {
    if (tabId === null) {
      setTotals(emptyHitTotals());
      return;
    }

    let active = true;
    const apply = (value: HitTotals) => {
      if (active) setTotals(value);
    };

    void loadTabHits(tabId).then(apply, () => apply(emptyHitTotals()));
    const unsubscribe = subscribeHitTotals("session", tabHitsKey(tabId), apply);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [tabId]);

  return totals;
}
