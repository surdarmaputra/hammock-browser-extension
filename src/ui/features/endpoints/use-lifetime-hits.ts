import { useEffect, useState } from "react";

import {
  emptyHitTotals,
  HITS_KEY,
  loadLifetimeHits,
  subscribeHitTotals,
  type HitTotals,
} from "@/storage/hits-repo";

export interface LifetimeHits {
  totals: HitTotals;
  /** False until the first read resolves; initial hits must not flash. */
  loaded: boolean;
}

/** Lifetime counters for the endpoint list (SPEC §8.1). */
export function useLifetimeHits(): LifetimeHits {
  const [totals, setTotals] = useState<HitTotals>(emptyHitTotals);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    const apply = (value: HitTotals) => {
      if (!active) return;
      setTotals(value);
      setLoaded(true);
    };

    void loadLifetimeHits().then(apply, () => apply(emptyHitTotals()));
    const unsubscribe = subscribeHitTotals("local", HITS_KEY, apply);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return { totals, loaded };
}
