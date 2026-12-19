# React Search Schema Example

Demonstrates `@real-router/search-schema-plugin`: the `products` route validates its `?q`, `?page` and `?sort` against a zod schema on every navigation, and a search input writes `?q` without leaving a history entry per keystroke.

## What it covers

- `searchSchema` on `products` — `q` an optional string, `page` a positive integer, `sort` one of `name`, `price`, `date` — and `defaultSearch: { page: 1, sort: "name" }`, so a link to `products` lands on `?page=1&sort=name`
- `searchSchemaPlugin({ mode: "development" })` — a value the schema rejects is removed and takes its `defaultSearch` value: `/products?page=-1&sort=invalid` reads as `page=1, sort=name`, and the router's logger reports the rejected values in the console
- `queryParams: { numberFormat: "auto" }` — `page` reaches the page as a number; a digit-only query such as `?q=17` stays a string, because the plugin tries a number the schema rejects once more as its text
- The search input shows what is typed and navigates 300 ms after the last keystroke. The first query pushes a history entry, so Back returns to the list without it; every edit after that replaces the entry. A new `?q` from Back, Forward or a link shows in the input
- The sort select and the Previous / Next buttons navigate with the rest of the query kept, one history entry each

## Structure

```
src/
  main.tsx    ← router with the browser and search-schema plugins, numberFormat "auto"
  routes.ts   ← the products route: path /products?q&page&sort, searchSchema, defaultSearch
  App.tsx     ← RouteView for home and products, a 404 page
  pages/
    Home.tsx      ← what the plugin does
    Products.tsx  ← the current params, the debounced search input, sort, pagination, a link with invalid params
../shared/Layout.tsx  ← header and sidebar
```

## Run

```bash
pnpm install
pnpm dev
pnpm build && pnpm test:e2e
```
