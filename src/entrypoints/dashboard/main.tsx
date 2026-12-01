import { lazy, Suspense, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";

import "@/ui/styles/app.css";

// Dev-only component gallery; kept out of production bundles.
const DevComponents = import.meta.env.DEV
  ? lazy(() =>
      import("./dev-components").then((module) => ({
        default: module.DevComponents,
      })),
    )
  : null;

function subscribe(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function useHash(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
}

function App() {
  const hash = useHash();

  if (DevComponents && hash === "#/dev/components") {
    return (
      <Suspense fallback={null}>
        <DevComponents />
      </Suspense>
    );
  }

  return <h1 className="p-3 text-lg font-medium">Hammock</h1>;
}

createRoot(document.getElementById("root")!).render(<App />);
