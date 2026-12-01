import { lazy, Suspense, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Router } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";

import "@/ui/styles/app.css";
import { AppShell } from "@/ui/app/AppShell";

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

  return (
    <Router hook={useHashLocation}>
      <AppShell layout="dashboard" />
    </Router>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
