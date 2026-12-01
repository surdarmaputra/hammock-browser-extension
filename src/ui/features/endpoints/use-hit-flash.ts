/**
 * DESIGN "Motion -> Hit flash": jump to `accent-subtle`, then fade back over
 * 600 ms. Reduced motion gets a static 2px accent left rule for 1 s.
 */

import { useEffect, useRef, useState, type CSSProperties } from "react";

const FLASH_FADE_MS = 600;
const REDUCED_FLASH_MS = 1000;

type Phase = "idle" | "hold" | "fade";

export function useHitFlash(count: number, enabled: boolean): CSSProperties {
  const previous = useRef<number | null>(null);
  const observed = useRef(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const before = previous.current;
    previous.current = count;
    if (!enabled) return;
    // The first enabled render is the initial read, not a new hit.
    if (!observed.current) {
      observed.current = true;
      return;
    }
    if (before === null || count <= before) return;

    setPhase("hold");
    if (reducedMotion) {
      const timer = setTimeout(() => setPhase("idle"), REDUCED_FLASH_MS);
      return () => clearTimeout(timer);
    }

    let first = 0;
    let second = 0;
    first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setPhase("fade"));
    });
    const timer = setTimeout(() => setPhase("idle"), FLASH_FADE_MS + 64);
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      clearTimeout(timer);
    };
  }, [count, enabled, reducedMotion]);

  if (phase === "idle") return {};
  if (reducedMotion && phase === "hold") {
    return { boxShadow: "inset 2px 0 0 var(--accent)" };
  }
  return {
    backgroundColor: phase === "hold" ? "var(--accent-subtle)" : "transparent",
    transition: phase === "fade" ? "background-color 600ms ease-out" : "none",
  };
}
