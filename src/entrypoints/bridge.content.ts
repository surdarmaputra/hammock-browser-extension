import { startBridge } from "@/runtime/bridge";

export default defineContentScript({
  // Registered by the background through chrome.scripting (SPEC §2.3).
  registration: "runtime",
  runAt: "document_start",
  allFrames: true,
  main() {
    startBridge();
  },
});
