/**
 * Stable empty object for default params.
 *
 * `Object.freeze` makes mutation throw under ESM strict mode — this guards
 * against accidental writes that would corrupt the shared default across
 * every link without params of its own.
 */
export const EMPTY_PARAMS = Object.freeze({});

/** The same for `routeOptions`, shared by every `<Link>` and `link()`. */
export const EMPTY_OPTIONS = Object.freeze({});
