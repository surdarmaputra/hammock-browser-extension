import { createRoot } from "react-dom/client";
import { Router } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";

import "@/ui/styles/app.css";
import { AppShell } from "@/ui/app/AppShell";

createRoot(document.getElementById("root")!).render(
  <Router hook={useHashLocation}>
    <AppShell layout="sidepanel" />
  </Router>,
);
