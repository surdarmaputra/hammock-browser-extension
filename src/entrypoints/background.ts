import { browser } from "wxt/browser";
import { syncContentScripts } from "@/runtime/registration";
import { subscribeState } from "@/storage/state-repo";

export default defineBackground(() => {
  const sync = () => {
    void syncContentScripts();
  };

  browser.runtime.onInstalled.addListener(sync);
  browser.runtime.onStartup.addListener(sync);
  browser.permissions.onAdded.addListener(sync);
  browser.permissions.onRemoved.addListener(sync);
  subscribeState(sync);
  sync();
});
