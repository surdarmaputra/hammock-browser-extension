import { createRoot } from "react-dom/client";

import { PopupApp } from "@/ui/features/popup/PopupApp";
import "@/ui/styles/app.css";

createRoot(document.getElementById("root")!).render(<PopupApp />);
