# React Mutations Example

A form that saves a user, shows the errors the API answers with in its fields, and refreshes the list and the user without a navigation. The route hooks load into the shared store; the save runs outside the router and refreshes what the screen shows when the API answers.

## What it covers

- **The list beside the open user.** `users` (`/users`) is the list, `users.user` (`/users/:id`) the user and its form; a nested `RouteView` renders the user under the list. Each route's `onNavigate` loads what its screen shows and the store does not hold yet, on the hook's signal, which the next navigation that commits aborts.
- **A save is not a navigation.** `saveUser` in `data.ts` calls `api.updateUser` and nothing else: the router takes no part, the URL and the history stay as they are, and leaving the page while the save runs does not abort it.
- **The API's errors in the form.** A refused save answers a message per field — an empty name, an email that is not one, an email another user has — and saves nothing. The form shows each message under its field, with `aria-invalid` and `aria-describedby`; `noValidate` leaves the checks to the API.
- **A saved user replaces the draft.** The API trims the name and lowercases the email, so the form takes the user it answers with. The fields are disabled while the save runs, and `Saved.` is announced in a `role="status"` region.
- **A save makes the list and the user stale.** The screen on show when the API answers requests each of them again and keeps the old values until the new ones arrive. A load of the same key still in flight, which read the data before the save, is aborted, so it cannot overwrite the refresh. A stale key the screen does not show leaves the store: leave for another user during the save, and the user you left loads again when you come back.
- The Requests card shows the last eight requests — loads and saves — and how each ended: `done`, `aborted`, `refused` or `failed`.

A React Server Component app writes through a server action instead: [ssr-rsc](../ssr-examples/ssr-rsc).

## Tests

- `tests/router.test.ts` — the router, the hooks and the save without a DOM, on fake timers: a deep link, the aborts of a committed navigation, a refused save, the refresh and the old values meanwhile, a save the user navigates away from, a load in flight that a refresh aborts, a save of an unknown user; Back and Forward over `memory-plugin`: no request for what the store holds, and a save answered after Back
- `e2e/mutations.spec.ts` — Playwright against the built app, with the page's clock paused where the test needs a save or a load in flight

## Structure

```
src/
  main.tsx    ← router with the browser plugin and lifecycle-plugin
  routes.ts   ← users › user, each with an onNavigate that loads its screen; the router options
  data.ts     ← the store keys, what each screen shows, the loads, the save and its refresh, the requests log
  useStoreValue.ts  ← a store value through useSyncExternalStore
  App.tsx     ← RouteView for home and users, a 404 page
  pages/
    Home.tsx         ← what the example shows
    UsersLayout.tsx  ← the list, the nested RouteView for the user, the requests
    UserPage.tsx     ← the user's header and its form
    UserForm.tsx     ← the draft, the save, the field errors
    Loading.tsx      ← a spinner with a label
../shared/Layout.tsx  ← header and sidebar
../../../shared/
  api.ts    ← mock API with a 300 ms delay: users, a user, updateUser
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
