# React Session Expiry Example

A session the API ends under a page that is already open: the next request answers 401, the app signs out and opens sign-in, and after sign-in it returns to the page it was on, its query included. A deep link that meets a signed-out visitor is the other case, and [auth-guards](../auth-guards) shows it on its own.

## What it covers

- **The API ends the session; the app learns of it from the next request.** The mock API accepts a request only while its session is on, and checks when it answers: a session that ends while a load is in flight answers that load with 401 too. "End the session on the server" stands for a timeout or a revocation.
- **One place reads a 401.** Every request but sign-in goes through `authorized` in `session.ts`, a load of the products page's `onNavigate` and a Refresh outside the router alike. A 401 signs out: the session and the data it loaded are dropped, `getRoutesApi(router).replace()` puts the public tree in place, and sign-in opens with the page on screen, path and query, in `?returnTo`. The sign-in page takes the page's history entry.
- **A 401 signs out once.** Only a 401 of the current session counts: every request the ended session had in flight answers one, and a request of an earlier session can answer one after the next sign-in on a slow network. The commit that signs out aborts the page's load still in flight, on the hook's signal.
- **Sign-in returns to the page.** `startSession` puts the private tree in place and `openReturnTo` matches `?returnTo` against it, so the address cannot lead out of the app; the page opens in place of the sign-in page's entry and loads again with the new session. Back then leads to the page before.
- **A private address typed in or reloaded.** The session lives in the page's memory, so a reload signs out. The public tree does not hold the address, and a plugin sends the visitor to sign in with it, as in auth-guards.
- The Requests card shows the last eight requests and how each ended: `done`, `aborted`, `failed` or `401`. It outlives the session, so the 401 stays in view on the sign-in page.

## Tests

- `tests/router.test.ts` — the router, the hooks and the requests without a DOM, on fake timers: a signed-out deep link and the return, a 401 of a navigation's load, of a load in flight and of a Refresh, several 401s of one session, a sign-out, a cached page, a signed-in user's 404; Back and Forward inside a session over `memory-plugin`: each page from the cache, and the 401 of a page Back aborted
- `e2e/session-expiry.spec.ts` — Playwright against the built app: the return and the history entries, a load in flight with the page's clock paused, a reload, a sign-out

## Structure

```
src/
  main.tsx           ← the app's router with the browser plugin
  router.ts          ← createAppRouter: the public tree, lifecycle-plugin, the sign-in redirect
  publicRoutes.ts    ← home, login (declares ?returnTo); the router options
  privateRoutes.ts   ← home → products, and products?sort&page with an onNavigate that loads it
  session.ts         ← the session, authorized() and what a 401 does, signOut()
  signIn.ts          ← startSession(): the private tree, then the ?returnTo page
  returnTo.ts        ← the sign-in redirect plugin, openReturnTo()
  data.ts            ← the products page's query, its loads and Refresh
  cache.ts           ← the data the current session loaded
  requests.ts        ← the requests log
  useStoreValue.ts   ← a store value through useSyncExternalStore
  App.tsx            ← the links of each tree, the session card, RouteView, the requests
  pages/
    Home.tsx         ← what the example shows
    Login.tsx        ← sign-in, the expired notice, the ?returnTo address
    Products.tsx     ← sort, pages, Refresh
    SessionCard.tsx  ← who is signed in, ending the session on the server, sign-out
    Requests.tsx     ← the requests and how each ended
    Loading.tsx      ← a spinner with a label
../shared/Layout.tsx ← header and sidebar
../../../shared/
  api.ts    ← mock API with a 300 ms delay: products, signIn, endSession, authorized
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
