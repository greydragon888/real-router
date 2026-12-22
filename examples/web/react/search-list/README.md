# React Search-Driven List Example

A product list that is what its URL names: `?q`, `?page` and `?sort` are the request. The route validates them, loads them on every navigation that changes them, aborts a request the next navigation makes stale, and keeps the rows on the screen until the next ones arrive.

## What it covers

- **The query is declared and validated.** `products` declares `?q&page&sort`, validates them with a zod `searchSchema` and fills `page` and `sort` from `defaultSearch`, so the sidebar link lands on `/products?page=1&sort=name`. `searchSchemaPlugin({ mode: "development" })` removes a value the schema rejects, and it takes its default: `/products?page=-1&sort=bogus` loads the first page by name. `queryParams: { numberFormat: "auto" }` makes `?page` a number.
- **The request is built from `toState.search`.** The route's `onNavigate` hook (`@real-router/lifecycle-plugin`) runs on every navigation that commits on the list, a change of the query alone included, and passes the query to `api.getProducts({ q, page, sort }, signal)`. The result goes into the shared store under a key per query, and a query the store holds is not requested again — Back to a page seen before shows it at once.
- **A stale request is aborted.** The hook loads on the `signal` the plugin hands it, which aborts when the next navigation commits: a new query, another page, another order, or leaving the list. The Requests card shows the last five requests the list sent, and whether each finished or was aborted.
- **The previous rows stay.** The page shows the list of the last load that finished. While the query in the URL is loading, that list is dimmed and marked `aria-busy`, with a spinner beside the pagination; before the first load there is a spinner alone.
- **Typed input is debounced.** The search input shows what is typed and navigates 300 ms after the last keystroke, back to the first page. The first query pushes a history entry, so Back returns to the list without it; every edit after that replaces the entry. A new `?q` from Back, Forward or a link shows in the input. [rx](../rx) builds the same pause from the input's events, with `debounceTime` of `@real-router/rx`.
- **Pagination is links.** Previous and Next are `<Link>`s to the same route with the rest of the query kept, so a page has its own address; the sort select navigates with a history entry each.

## Tests

- `tests/router.test.ts` — the router without a DOM, on fake timers: what the hook loads for a query, a rejected query, a change of the query alone, the list kept until the next arrives, the aborts and the store hit; Back and Forward over `memory-plugin`: each page at once, and a page Back aborts requested again on Forward
- `e2e/search-list.spec.ts` — Playwright against the built app, with the page's clock paused where the test needs a load in flight

## Structure

```
src/
  main.tsx      ← router with the browser, search-schema and lifecycle plugins
  routes.ts     ← the products route: its query, searchSchema, defaultSearch and onNavigate hook; the router options
  products.ts   ← the schema, the store keys, the load and the requests log
  App.tsx       ← RouteView for home and products, a 404 page
  components/
    SearchInput.tsx  ← the debounced search input
  pages/
    Home.tsx      ← what the example shows
    Products.tsx  ← search, sort, pagination, the list and the requests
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
