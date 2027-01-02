// packages/persistent-params-plugin/src/types.ts

/**
 * Configuration for persistent parameters' plugin.
 * Can be either an array of parameter names or an object with default values.
 *
 * @example
 * // Array of parameter names (initial values undefined)
 * persistentParamsPluginFactory(['lang', 'theme'])
 *
 * @example
 * // Object with default values
 * persistentParamsPluginFactory({ lang: 'en', theme: 'light' })
 */
export type PersistentParamsConfig =
  string[] | Record<string, string | number | boolean>;
