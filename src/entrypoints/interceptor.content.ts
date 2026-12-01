import { installInterceptor } from "@/runtime/interceptor";

export default defineContentScript({
  // Registered by the background through chrome.scripting (SPEC §2.3).
  registration: "runtime",
  world: "MAIN",
  runAt: "document_start",
  allFrames: true,
  main() {
    installInterceptor();
  },
});
