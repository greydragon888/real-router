# React Rx Streams Example

The router's state and events as observables, from `@real-router/rx`. The package's own operators drive the navigation status, the tab's title and the search input; `observable(router)` hands the state to RxJS, whose `switchMap` loads the data of the page on screen and aborts what the user has left. The app runs as Carol, a viewer.

## What it covers

- **`events$` drives the navigation status.** `connectStreams` in `streams.ts` subscribes before `start()`. One stream filters the start and the three outcomes of a navigation, maps them to a flag and shows a bar while the flag is up. `reports` and `admin` have guards that ask the API, so the bar stays for its 300 ms. A navigation that overtakes another cancels it first and then starts, so the bar stays up across the switch. A second stream keeps the last refusal on screen until the next navigation starts. It leaves out `SAME_STATES`, which a click on the page on screen fails with. A third logs every event, newest first.
- **`state$` writes the tab's title.** `map` names the page, and `distinctUntilChanged` drops a name equal to the last one, so a change of the query alone does not write the title again.
- **The search input is a stream of its own.** `SearchInput` wraps its `input` events in an `RxObservable`. `debounceTime(300)` navigates once typing pauses, and `filter` drops a value the URL already holds. The first query pushes a history entry, and every edit after it replaces that entry. A new `?q` from Back, Forward or a link subscribes again, which drops a value still waiting on the pause.
- **RxJS loads the data.** `connectData` in `data.ts` passes `observable(router)` to `from()`. `map` turns the route into the store key and the request it needs: the list's `?q`, or a user's `:id`. `distinctUntilChanged` compares keys, so the user's other tab sends nothing. `switchMap` aborts the request in flight when the key changes, and also when the user leaves for a page that needs nothing. The Requests card shows each request and whether it finished or was aborted. The store keeps what each key loaded, so a page seen before shows its data while the data loads again.
- **A failure is a value.** The request observable catches a failed request and emits its error instead of failing. An RxJS chain ends on `error`, and after that no navigation would load anything.
- **The router's streams end with it.** Each stream of `connectStreams` and `connectData` ends with `takeUntil(stopped$(router))`, RxJS's own `takeUntil` on the RxJS chain, so `router.stop()` releases their listeners and aborts the request in flight. The input's stream ends when its component unmounts.

In a component, `useRouterTransition()` of `@real-router/react` gives the pending flag too. The streams serve code outside components, and work with any adapter.

## Tests

- `tests/router.test.ts` — the router without a DOM, on fake timers: the pending flag, the overtaking navigation and the log; the refusal and `SAME_STATES`; the title; the list's query, the role search, the user's other tab, the aborts on a new user and on leaving, the kept data, a failed request followed by a load; and the end of every stream on `stop()`
- `e2e/rx.spec.ts` — Playwright against the built app, with the page's clock paused where the test needs a guard or a load in flight

## Structure

```
src/
  main.tsx      ← router with the browser plugin; the streams connected before start()
  routes.ts     ← the routes and the guards that ask the API
  streams.ts    ← events$ and state$ with the package's operators: status, refusal, log, title
  data.ts       ← observable(router) into RxJS: the request per key, switchMap, the requests log
  params.ts     ← the list's ?q and a user's :id
  useStoreValue.ts  ← a store key read through useSyncExternalStore
  App.tsx       ← the status, RouteView for the pages, the activity panel, a 404 page
  components/
    SearchInput.tsx      ← the input as an RxObservable, debounced
    NavigationStatus.tsx ← the bar and the refusal notice
    ActivityPanel.tsx    ← the router events and the requests
  pages/
    Home.tsx  Users.tsx  User.tsx  Reports.tsx  Admin.tsx
../shared/Layout.tsx  ← header and sidebar
../../../shared/
  api.ts    ← mock API with a 300 ms delay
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
