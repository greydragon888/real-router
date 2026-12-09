/**
 * Option defaults shared by the URL-owning plugins — `browser-plugin`,
 * `hash-plugin` and `navigation-plugin`.
 *
 * What belongs here: an option that describes **router behaviour**, where all
 * three plugins must give the same answer because the user is asking one
 * question about their app, not about a URL encoding. URL mechanics
 * (`hashPrefix`) and identifiers (`source`, `LOGGER_CONTEXT`) stay with each
 * plugin — they differ by construction.
 *
 * `forceDeactivate: false` — browser back/forward consults `canDeactivate`
 * guards, exactly like `router.navigate()` does. A deliberate bypass stays
 * available per plugin via `forceDeactivate: true`, for a navigation that lands
 * on a route. One that lands on no route under `allowNotFound: true` commits
 * through `navigateToNotFound`, which takes no options and asks the guard, so
 * under `true` the two halves of one Back press still answer differently; a
 * catch-all route in place of `allowNotFound` takes the bypass there.
 *
 * The value lives in one place because "does Back honour `canDeactivate`?" is
 * one product decision for every URL-owning plugin (#1645, #1651), as the
 * option's type is one (`PopstateTransitionOptions.forceDeactivate`).
 */
export const sharedUrlPluginDefaults = {
  forceDeactivate: false,
  base: "",
} as const;
