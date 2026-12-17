import { isBrowserEnvironment } from "./detect.js";
import {
  pushState,
  replaceState,
  addPopstateListener,
  addHashChangeListener,
  getHash,
  getState,
  go,
  replaceEntryState,
} from "./history-api.js";
import {
  createWarnOnce,
  createHistoryFallbackBrowser,
} from "./ssr-fallback.js";

import type { Browser } from "./types.js";

export function createSafeBrowser(
  getLocation: () => string,
  context: string,
): Browser {
  if (isBrowserEnvironment()) {
    return {
      pushState,
      replaceState,
      addPopstateListener,
      addHashChangeListener,
      getLocation,
      getHash,
      getState,
      go,
      replaceEntryState,
    };
  }

  const warnOnce = createWarnOnce(context);

  return {
    ...createHistoryFallbackBrowser(context),
    getLocation: () => {
      warnOnce("getLocation");

      return "";
    },
  };
}
