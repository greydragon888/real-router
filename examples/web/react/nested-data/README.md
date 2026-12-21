# React Nested Data Example

Orders, an order and its payments: three nested routes, each with data of its own. A plugin loads the data of every segment a navigation activates, once the navigation commits, so a deep link loads every level, another tab loads only the tab, and a load is aborted only when a committed navigation leaves its segment.

## What it covers

- **Three levels of nested routes.** `orders` (`/orders`) is the list, `orders.order` (`/orders/:id`) is the order and its first tab, the lines, and `orders.order.payments` (`/orders/:id/payments`) is the payments tab. The list stays on the left while an order is open; nested `RouteView`s render the order under the list and the tab under the order, with `RouteView.Self` for the route itself.
- **Data per segment, loaded by a plugin.** `segmentDataPluginFactory(segmentData)` in `data.ts` reads `toState.transition.segments.activated` in `onTransitionSuccess` and loads the data of each segment there into the shared store, under `orders`, `order:<id>` and `payments:<id>`. Lifecycle hooks run for the navigation target and the route being left, not for their parent segments; a plugin over the activated segments loads each level once.
- **A deep link loads every level.** `/orders/2/payments` activates all three segments and sends three requests.
- **Another tab or order loads only what changes.** Lines → Payments activates `orders.order.payments` alone; the order and the list stay, and the order's header stays on the screen while the payments load. Order #1 → Order #3 activates the order, not the list. A key the store holds is not requested again, so Back to a tab or an order seen before shows it at once.
- **A load is aborted after a committed navigation.** Each segment's load runs on a signal of its own, which aborts when a later commit deactivates the segment: leaving the orders, or opening another order while one still loads. A navigation that does not commit — one a guard refuses — aborts nothing. `stop()` aborts every load.
- **States per level.** Each level shows its own spinner and its own error, and an unknown order shows `No order #<id>`.
- The Requests card shows the last six requests and whether each finished or was aborted.

## Tests

- `tests/router.test.ts` — the router and the plugin without a DOM, on fake timers: a deep link, a tab change, an order change, the store hit, the aborts on re-entry, on leaving, on `stop()`, and none on a refused navigation; Back and Forward over `memory-plugin`: no request for what the store holds, and an order Back aborts requested again on Forward
- `e2e/nested-data.spec.ts` — Playwright against the built app, with the page's clock paused where the test needs a load in flight

## Structure

```
src/
  main.tsx    ← router with the browser plugin and the segment-data plugin
  routes.ts   ← orders › order › payments; the router options
  data.ts     ← the store keys, what each segment loads, the plugin, the requests log
  useStoreValue.ts  ← a store value through useSyncExternalStore
  App.tsx     ← RouteView for home and orders, a 404 page
  pages/
    Home.tsx          ← what the example shows
    OrdersLayout.tsx  ← the list, the nested RouteView for the order, the requests
    OrderLayout.tsx   ← the order's header, its tabs, the lines, the nested RouteView for the tab
    Payments.tsx      ← the payments tab
    Loading.tsx       ← a spinner with a label
../shared/Layout.tsx  ← header and sidebar
../../../shared/
  api.ts    ← mock API with a 300 ms delay: orders, an order, its payments
  store.ts  ← microstore
  styles.css
```

## Run

```bash
pnpm install
pnpm dev
pnpm test:unit
pnpm build && pnpm test:e2e
```
