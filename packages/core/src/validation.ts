/**
 * Plugin-facing subpath: the routing engine's surface and the rules core
 * applies, re-exported so a plugin depends on `@real-router/core` alone and
 * needs no second copy of a rule. A package that is no plugin reads a rule
 * here for the same reason: `@real-router/ssr-utils` asks `printsNoQueryKey`.
 *
 * ⚑ No door to the router lives here. A plugin reaches the router through
 * `PluginApi` and the other factories of `@real-router/core/api`;
 * `tests/functional/door-census/reachability.test.ts` holds that no subpath
 * publishes `getInternals` (#2386).
 */

// Route-tree surface the validation plugin needs, re-exported so the plugin
// depends only on @real-router/core — core stays the sole consumer of the
// routing engine (#1301). `validateRoute` is a pure batch validator with no
// equivalent on the runtime matcher; `RouteTree` is the node type of the tree
// the plugin's validators walk through `PluginApi.getTree()`, and `Matcher` is
// re-exported beside it. Kept on this plugin-facing subpath, off the main
// public index.
// The channel predicate, re-exported for the same reason as the route-tree
// surface above: the plugin reports the retired single-bag spelling (#2238) and a
// second copy of the rule would drift from this one. Its three carve-outs are the
// drift surface — `undefined` is the removal marker, a name owning a path slot is
// absent from `queryNames` by construction (#843 / #1549), and an accessor that
// throws is left to the consumer that needed the value.
export { findMisChanneledKey } from "./channels";

// The value comparison `areStatesEqual` makes, re-exported for the same reason:
// the validation plugin's codec diagnostic judges a round trip by the printed
// form this rule defines (#2905), the hydration check in `shared/ssr` compares
// each payload value with the committed one by it (#2918), the logger plugin's
// params diff tells a changed value from an unchanged one by it (#3171), and a
// copy would drift from it.
export { areParamValuesEqual } from "./helpers";

export { validateRoute } from "./engine";

// The params a path declares. Core builds a registered route's `paramMeta` with
// it, from the path with a leading `~` removed, and `getUrlParams` answers from
// those; the plugin reads a route of its batch with it, so a forward's two ends
// are read alike wherever each end is (#2569).
export { buildParamMeta } from "./engine";

// Which values the query build prints as no key, asked of the build itself
// (#3037). The plugin's codec diagnostic tells the format's loss from the
// codec's by it, and `getStaticPaths` in `@real-router/ssr-utils` reads such a
// value in `search` as absence; a copy in each would drift from the build.
export { printsNoQueryKey } from "./engine";

// Whether a route callback is async, by the rule core refuses an async
// `forwardTo` by. The plugin asks it of the codecs, `forwardTo` and the guard
// factories, and a copy would drift from core's (#2398).
export { isAsyncFunction } from "./engine";

export type { Matcher, RouteTree } from "./engine";
