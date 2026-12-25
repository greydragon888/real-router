/**
 * Browser plugin configuration.
 */
export type BrowserSource = "popstate" | "navigate";

/**
 * Logical direction of the navigation that produced the current state.
 * Derived from `source`: any popstate event (browser back / forward / hash
 * jump) maps to `"back"`; programmatic `router.navigate()` maps to
 * `"forward"`. The Web Platform does not surface a true forward-vs-back
 * distinction in the popstate event, so consumers wanting reverse-aware
 * animations should read this field rather than maintaining their own
 * popstate listener.
 */
export type BrowserDirection = "forward" | "back";

export interface BrowserContext {
  source: BrowserSource;
  direction: BrowserDirection;
}

export interface BrowserPluginOptions {
  /**
   * Bypass canDeactivate guards on a browser back/forward that lands on a route.
   * One that lands on no route under `allowNotFound: true` still asks them: the
   * not-found page is committed without options.
   *
   * @default false
   */
  forceDeactivate?: boolean;

  /**
   * Base path for all routes (e.g., "/app" for hosted at /app/).
   *
   * @default ""
   */
  base?: string;
}
