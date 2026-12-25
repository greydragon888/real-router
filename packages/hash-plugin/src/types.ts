// packages/hash-plugin/src/types.ts

/**
 * Hash-based routing plugin configuration.
 * Uses URL hash fragment for navigation (e.g., example.com/#/path).
 */
export interface HashPluginOptions {
  /**
   * Prefix for hash (e.g., "!" for "#!/path").
   *
   * @default ""
   */
  hashPrefix?: string;

  /**
   * Base path prepended before hash (e.g., "/app" → "/app#/path").
   *
   * @default ""
   */
  base?: string;

  /**
   * Bypass canDeactivate guards on a browser back/forward that lands on a route.
   * One that lands on no route under `allowNotFound: true` still asks them: the
   * not-found page is committed without options.
   *
   * @default false
   */
  forceDeactivate?: boolean;
}
