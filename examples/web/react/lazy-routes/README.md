# React Lazy Routes Example

Feature modules that load on demand and bring their own routes. The shell declares each feature's mount route; the module, a chunk of its own, adds the routes under it with `getRoutesApi(router).add(routes, { parent })` when it loads, so a feature's routes ship with its code. [dynamic-routes](../dynamic-routes) adds routes behind feature flags and [lazy-loading](../lazy-loading) splits components; this example does both for a feature.

## What it covers

- **The shell and the modules.** `routes.ts` declares Home and the mount routes `reports` and `billing`, so the menu links to them before their modules load. A module (`features/*/…Feature.tsx`) exports its `routes` and its `Page`. `router.ts` names each with `import()`, and Vite builds each into a chunk of its own.
- **One load per feature.** `FeatureLoader` loads a module once, adds its routes under the mount route and keeps the feature's state — `idle`, `loading`, `loaded` or `failed` — for the UI. Callers that ask while a module loads share one load; a load that failed is tried again on the next call.
- **A deep link or a reload.** No route matches an address under a feature, such as `/reports/q3-revenue`, until its module has loaded, so the features plugin's `start` interceptor loads the feature before the router matches the address. The plugin is registered before the browser plugin: `start` interceptors run last-registered first, so the browser plugin's reads the address and hands it on. Once the module has loaded, an address it does not declare is a 404.
- **A navigation into a feature** waits on the mount route's activate guard until the module has loaded. The page on screen stays, and a notice names the module the navigation waits for (`useRouterTransition`). The guard never refuses. Until the module has loaded, `canNavigateTo()` answers `false` for the mount: it asks the guards synchronously, and this guard answers with a promise.
- **A module that fails to load.** A navigation into the feature goes through, and the feature's page says the module did not load and offers Retry. A deep link whose module failed lands on the 404 of its address, which offers the same: `retryAddress` loads the module and opens the address in place of its history entry. It navigates with `reload: true`, because the router refuses a navigation to the path on screen as the same state. A user who went elsewhere meanwhile stays there.
- **What the router holds.** The Feature modules card shows each module's state and the routes under its mount, read from the route tree.

## Tests

- `tests/router.test.ts` — the router without a DOM, with loads the test settles: a deep link, a 404 under a feature, the mount route, a navigation that waits, one load shared, a navigation elsewhere while a module loads, a failed load and Retry, `canNavigateTo()`, the loader, the plugin's teardown
- `e2e/lazy-routes.spec.ts` — Playwright against the built app: a deep link requests its own feature's chunk alone, a plain link and a reload, the menu and the module's routes with Back and Forward, the page on screen while the chunk is held, a 404 under a feature, a chunk that fails to load and Retry

## Structure

```
src/
  main.tsx              ← the app's router, the browser plugin after the features plugin
  router.ts             ← appFeatures (an import() each), createAppRouter, retryAddress
  routes.ts             ← the shell's routes: home and the mount routes
  features.ts           ← FeatureModule, Feature, FeatureLoader: one load per feature, its routes under the mount
  featuresPlugin.ts     ← the start interceptor and a guard per mount route
  App.tsx               ← the menu, the notice, the card, RouteView
  components/
    FeaturePage.tsx     ← the module's page, or its failure
    FeatureFailure.tsx  ← what a module that failed to load shows, and Retry
    ModulesCard.tsx     ← each module's state and the routes under its mount
    PendingNotice.tsx   ← the module a navigation waits for
    useFeatureState.ts  ← a feature's state for React
  pages/                ← Home, NotFound
  features/
    reports/reportsFeature.tsx ← reports.archive, reports.report and the Reports page
    billing/billingFeature.tsx ← billing.invoice and the Billing page
../shared/Layout.tsx    ← header and sidebar
../../../shared/styles.css
```

## Run

```bash
pnpm install
pnpm dev
pnpm test:unit
pnpm build && pnpm test:e2e
```
