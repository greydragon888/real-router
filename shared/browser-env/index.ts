export type { HistoryBrowser, Browser, SharedFactoryState } from "./types.js";

export { sharedUrlPluginDefaults } from "./defaults.js";

export { isBrowserEnvironment } from "./detect.js";

export {
  pushState,
  replaceState,
  addPopstateListener,
  addHashChangeListener,
  getHash,
} from "./history-api.js";

export { normalizeBase, safelyEncodePath } from "./utils.js";

export {
  createWarnOnce,
  createHistoryFallbackBrowser,
} from "./ssr-fallback.js";

export {
  getRouteFromEvent,
  updateBrowserState,
  createUpdateBrowserState,
  canSkipPopstateHistoryWrite,
} from "./popstate-utils.js";

export {
  createEntryPositions,
  distanceBetween,
  readPosition,
  withEntryPositions,
} from "./history-position.js";

export type { EntryPosition, EntryPositions } from "./history-position.js";

export { createHeldWrites } from "./held-writes.js";

export type { HeldWrites } from "./held-writes.js";

export { watchNewerNavigations } from "./newer-navigations.js";

export type { NewerNavigations } from "./newer-navigations.js";

export {
  createOptionsValidator,
  safeBaseRule,
  safeHashPrefixRule,
  nonNegativeIntegerRule,
} from "./validation.js";

export type { OptionRule, OptionRules } from "./validation.js";

export { createSafeBrowser } from "./safe-browser.js";

export { createAddressHold } from "./address-hold.js";

export type { AddressHold, AddressHoldVerdict } from "./address-hold.js";

export {
  createPopstateHandler,
  createPopstateLifecycle,
  createHashSyncLifecycle,
} from "./popstate-handler.js";

export type {
  PopstateHandler,
  PopstateHandlerDeps,
  PopstateLifecycleDeps,
  PopstateTransitionOptions,
} from "./popstate-handler.js";

export {
  createStartInterceptor,
  createReplaceHistoryState,
  createPluginBuildUrl,
  shouldReplaceHistory,
} from "./plugin-utils.js";

export type {
  LocationSource,
  ReplaceStateBrowser,
  ReplaceHistoryStateOptions,
} from "./plugin-utils.js";

export { safeParseUrl } from "./url-parsing.js";

export {
  extractPath,
  buildUrl,
  urlToPath,
  urlToPathAndHash,
  extractPathFromAbsoluteUrl,
} from "./url-utils.js";

export type { UrlContext } from "./url-context.js";

export {
  encodeHashFragment,
  decodeHashFragment,
  normalizeHashInput,
  getDecodedHash,
} from "./url-context.js";
