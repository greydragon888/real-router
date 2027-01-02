# @real-router/vue

## 0.37.0

### Minor Changes

- [#3540](https://github.com/greydragon888/real-router/pull/3540) [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce) Thanks [@greydragon888](https://github.com/greydragon888)! - Export the option types of `RouterProvider`, and `RouteUtils` ([#3454](https://github.com/greydragon888/real-router/issues/3454))

  A library that emits declarations (`declaration: true`) can put any export of the package under a name of its own, or wrap it. TypeScript refused `export const AppRouter = RouterProvider` with TS4023 and, under pnpm, `export const useUtils = () => useRouteUtils()` with TS2883, because a type inside them had no name to import.

  New types:

  - `RouteAnnouncerOptions`, `ScrollRestorationOptions` and `ScrollSpyOptions`, which the props `announceNavigation`, `scrollRestoration` and `scrollSpy` of `RouterProvider` take
  - `RouteUtils`, which `useRouteUtils()` returns

  Such a library lists `@real-router/core` in its `dependencies` or `peerDependencies`, beside the adapter: types of core stand in its declarations.

### Patch Changes

- Updated dependencies [[`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce), [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce), [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce)]:
  - @real-router/core@0.201.0
  - @real-router/route-utils@0.5.0
  - @real-router/sources@0.23.0

## 0.36.0

### Minor Changes

- [#3522](https://github.com/greydragon888/real-router/pull/3522) [`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f) Thanks [@greydragon888](https://github.com/greydragon888)! - Open the parent of an index route from a `<Link hash>` ([#3320](https://github.com/greydragon888/real-router/issues/3320))

  An index route and its parent have one URL under the default `trailingSlash`, and `@real-router/core` takes them for two pages now. On the page of `users.index`, `<Link routeName="users" hash="team">` opens `users` at `#team`. Without `force: true` or `reload: true` in its `routeOptions`, it moved the fragment of `users.index`.

  On a 404, a `<Link>` to the route of its URL opens that page. Without these options core refused it with `SAME_STATES`.

  **Breaking Change:** to move the fragment of an index route, name that route: `<Link routeName="users.index" hash="team">`.

  `createDirectionTracker` takes the address of a 404 page from the URL plugin. Under `browser-plugin` it could label a Back from the 404 `"forward"`. Under `hash-plugin`, or with a `base`, it could label `"back"` the first `navigate()` after a Back had closed a dialog over the 404.

### Patch Changes

- Updated dependencies [[`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f)]:
  - @real-router/core@0.198.0

## 0.35.0

### Minor Changes

- [#3498](https://github.com/greydragon888/real-router/pull/3498) [`583696f`](https://github.com/greydragon888/real-router/commit/583696ff90c6e0a056b426130be0dc1612f42516) Thanks [@greydragon888](https://github.com/greydragon888)! - `RouterProvider` keeps the options that it mounts with ([#3353](https://github.com/greydragon888/real-router/issues/3353))

  An application that gives one page options of its own, `:scroll-restoration="{ mode: page === 'chat' ? 'top' : 'restore' }"`, lost the scroll of the pages around it. The chat opened where the page before it was scrolled to, the page after the chat did the same, and Back did not return to where the visitor had left. The scroll restoration that had heard the navigation was gone before the frame in which it scrolls, and the one made for the new options had not heard it. In the same way, a page that came after one with `announceNavigation` off was not announced.

  **Breaking Change:** `announceNavigation`, `scrollRestoration`, `scrollSpy` and `viewTransitions` are not reactive any more: they are read when the provider mounts. One that is off then stays off, and one that is on stays on with its values. A value from `onMounted` or a request comes too late. Another `router` takes the options that come with it.

  As before, `prefix`, `getAnnouncementText` and `scrollContainer` may change. The box is that of the option: a page that gives no `scrollRestoration` names none, and there the window is scrolled.

  `:announce-navigation="false"` silences an announcer until the option is on again. Its region stays in the page, where it was removed before.

  **Migration:**

  - To switch an option by a setting of the user, give the provider a `:key` that follows the setting. Everything below the provider mounts anew.
  - Read a media query in `setup`, not in `onMounted`. To switch view transitions off, leave the option on and take the animations away in CSS.
  - Give all the pages the same options. A page that opens elsewhere than at its top scrolls itself, in `requestAnimationFrame`. One `selector` of `scrollSpy` can name the headings of every page.

## 0.34.0

### Minor Changes

- [#3493](https://github.com/greydragon888/real-router/pull/3493) [`7ab58aa`](https://github.com/greydragon888/real-router/commit/7ab58aa8ac402544b3d2359927a9f1a47c1fb597) Thanks [@greydragon888](https://github.com/greydragon888)! - `announceNavigation` announces a page by its own `<h1>`, and waits for it ([#3351](https://github.com/greydragon888/real-router/issues/3351))

  It took the first `<h1>` of the document, two frames after the navigation. In a `<Transition>` keyed by the page that was the `<h1>` of the page on its way out: "Navigated to Home" was said on About, and the `<h1>` of About did not get the focus. An `<h1>` in the header of the application was announced in place of that of the page. A page whose code or data was loading was announced by `document.title`, and its `<h1>` did not get the focus either.

  - The `<h1>` of a page is one that was not on the screen, with that text, when the user left the last page. The announcer passes over a hidden `<h1>` and that of a page on its way out, which has the `*-leave-active` class of its `<Transition>` or is `inert`.
  - It waits for that `<h1>` for up to a second. A text of `getAnnouncementText` is announced at once, and the focus alone waits.
  - An `<h1>` that comes later than the page, or gets its text later, leaves the focus to a user who has pressed something meanwhile, and to a field that the page has focused. On a page that opens with no `<h1>` on the screen it leaves it to a button or a dialog that the page has focused, too.
  - A page that the user comes back to from one that had not been announced yet is announced again.

  **Breaking Change:** the announcement may come later than two frames after the navigation, and the focus may move later than the announcement.

  - A page without an `<h1>`, in an application that has shown one, is announced by its title after a second, and not at all if the user leaves it before that. An `<h1>` that all the pages share is announced after half a second. Give each page an `<h1>` outside of the part that loads, or its text by `getAnnouncementText`.
  - An `<h1>` that comes later than the page did not take the focus before. Now it takes it also from a field that had it when the user left the last page: a filter that is focused before the first record of its list opens, a search box that opens its page as the user tabs to it. Focus the filter after the navigation, and open the page of the search box at the first letter.
  - A page that a dialog makes `inert` as it opens is announced by its title, unless the dialog has an `<h1>`.

## 0.33.0

### Minor Changes

- [#3491](https://github.com/greydragon888/real-router/pull/3491) [`eab54b4`](https://github.com/greydragon888/real-router/commit/eab54b43c8c4e58e80baf17f7e9a9675b7890f92) Thanks [@greydragon888](https://github.com/greydragon888)! - A page of a `<RouteView>` runs its `useRouteExit` handler once when the visitor is sent on before the next page is shown ([#3484](https://github.com/greydragon888/real-router/issues/3484))

  The router moves on at once, and Vue shows the next page a moment later. A redirect may come in between: an `onEnter` of `lifecycle-plugin`, or a `router.subscribe()` listener added before the app renders, sends a signed-out visitor from `/admin` to the login page with `queueMicrotask(() => router.navigate("login"))`, or a `watch` of the route navigates. The page that the visitor had left was still on the screen, and its exit handler ran once more, for the exit from `/admin`. When the handler waits for `animationend`, the app stayed on `/admin`, with nothing in the console. With such a handler it stayed on the 404 after a log-out that takes routes away and navigates in the same task.

  - A page of a `<RouteView>` that has had its exit does not run the handler for the exit from a page that has not been shown. When the visitor is sent back to it, the handler runs for that, and for the next exit from its route.
  - In a header or a layout, and on a page that a `v-if` of your own shows, the handler runs for each navigation, as before.
  - As long as the route that is left has not been shown, the router waits for a handler no longer than its component is on the page.

  **Breaking Change:** two things are different for the exit from a route that has not been shown.

  - A page of a `<RouteView>` that has had its exit does not run its handler for it any more. A handler that has to run for each navigation goes into a component around the `<RouteView>`.
  - The router does not wait any more for a handler whose component has gone, and an error that comes later does not refuse the navigation. Work that the navigation has to wait for, or that may refuse it, goes into a component that stays on the page.

### Patch Changes

- Updated dependencies [[`eab54b4`](https://github.com/greydragon888/real-router/commit/eab54b43c8c4e58e80baf17f7e9a9675b7890f92)]:
  - @real-router/sources@0.22.0

## 0.32.0

### Minor Changes

- [#3490](https://github.com/greydragon888/real-router/pull/3490) [`4372a98`](https://github.com/greydragon888/real-router/commit/4372a9811f5f7376cbabf38f688f59d2aa75d76c) Thanks [@greydragon888](https://github.com/greydragon888)! - The adapter needs Vue 3.5.48 or later ([#3433](https://github.com/greydragon888/real-router/issues/3433))

  **Breaking Change:** the peer dependency is `vue` `>=3.5.48`, where it was `>=3.3.0`. On an earlier Vue a page can fail to show as the route changes: up to 3.5.44 a `<Transition mode="out-in">` can leave the screen empty, and on 3.5.44 and 3.5.45 a page that comes back while it leaves a `<Transition>` can stay out of sight. What the adapter kept for Vue 3.3 and 3.4 is gone as well: there `createRouterPlugin` throws, for `app.onUnmount` came in 3.5.0.

  **Migration:** update `vue` to 3.5.48 or later. With an earlier one npm refuses the install, pnpm and Bun warn. An application that stays on Vue 3.5 below 3.5.48 keeps `@real-router/vue` 0.31.1. On Vue 3.3 and 3.4 it keeps 0.31.0.

- [#3489](https://github.com/greydragon888/real-router/pull/3489) [`87f963f`](https://github.com/greydragon888/real-router/commit/87f963f21684596487b978a1898191c757dddb3c) Thanks [@greydragon888](https://github.com/greydragon888)! - `announceNavigation` announces the page that a link opens after a first page that did not open ([#3364](https://github.com/greydragon888/real-router/issues/3364))

  A guard can refuse the first page, or no route can match its address under `allowNotFound: false`. The router runs then, and a link opens a page. The announcer took that page for the page load: it said nothing, and the focus did not move to the `<h1>`.

  - The page load is the page that `start()` opens, or the one that a guard sends it to. It is not announced, as before.
  - When that page does not open, the next one is a navigation, whoever opens it: a link, the app, `navigateToNotFound(path)`. It is announced, and its `<h1>` takes the focus, as after any link.
  - Another `start()` after the failure loads the page anew, and its page is not announced.
  - A router that the app keeps in `ref()` or `reactive()` reaches the provider as a `Proxy`, and the page after a failure stays silent there, as before. Keep the router in `shallowRef()`, or pass it through `markRaw()`.

  **Breaking Change:** a page that the app itself opens after the failure is announced, too.

  - On the login page of `start().catch(() => router.navigate("login"))` the `<h1>` takes the focus from a field with `autofocus`. To leave the focus in the field, redirect in the guard, or open the page with `router.start("/login")`.
  - The page that a `start` interceptor opens by a second `next()` is announced, though `start()` ends with it. To keep it silent, redirect in the guard; for an address that no route matches, ask `api.matchPath(path)` first and call `next()` once.

## 0.31.1

### Patch Changes

- [#3485](https://github.com/greydragon888/real-router/pull/3485) [`f238077`](https://github.com/greydragon888/real-router/commit/f238077179c26e20a73c13cdcba1b7cd71160ff9) Thanks [@greydragon888](https://github.com/greydragon888)! - A `watchEffect()` that navigates does not run again for what an exit handler reads ([#3463](https://github.com/greydragon888/real-router/issues/3463))

  The refs that a handler of `useRouteExit` read became dependencies of the `watchEffect()` that had called `router.navigate()`. A handler that counts the saves under way in a ref, up as one starts and down as it ends, made that effect run again and again. What a handler reads is no longer a dependency of the effect.

## 0.31.0

### Minor Changes

- [#3482](https://github.com/greydragon888/real-router/pull/3482) [`2ea8d33`](https://github.com/greydragon888/real-router/commit/2ea8d33c5da42e30fa32d9666de96c174dc711d2) Thanks [@greydragon888](https://github.com/greydragon888)! - `announceNavigation` announces new pages only, and the field that the user is changing keeps the focus ([#3349](https://github.com/greydragon888/real-router/issues/3349))

  It took each navigation for a new page: the first `<h1>` got the focus, unless its text had just been announced. A search field that writes `?q=` as the user types kept the "c" of "cart", a `<select>` that sorts a list lost the focus, and a hash that `scrollSpy` wrote took it out of the field that the user was in.

  - A new page is another route, or another path of the same route. It is announced, and its `<h1>` takes the focus, as before.
  - When a field or a `<select>` that the user is changing opens a new page, as the search box of a header does, the page is announced and the focus stays in the field. Enter, or a click outside of it, ends the change: a page that opens after that has the focus on its `<h1>`.
  - `getAnnouncementText` gets the state of the moment. A page that writes its query as it opens is announced once, with the query, and a page left within two frames is not announced.

  **Breaking Change:** a navigation that changes the query or the hash alone, or goes to the page shown again with `reload` or `force`, is not announced, does not call `getAnnouncementText` and moves no focus.

  - To tell of page 2, of a new order or of the number of results, write it into a `role="status"` element of your own.
  - A button that goes, or gets `disabled`, together with the old content takes the focus along: "Next" on the last page, "Retry" after a failure. Move the focus to the `<h1>` yourself, or keep the button and set `aria-disabled`.
  - So does the field that opened a page when its panel closes after that.

### Patch Changes

- [#3482](https://github.com/greydragon888/real-router/pull/3482) [`2ea8d33`](https://github.com/greydragon888/real-router/commit/2ea8d33c5da42e30fa32d9666de96c174dc711d2) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollSpy` takes `/guide/` and `/guide` for one page ([#3349](https://github.com/greydragon888/real-router/issues/3349))

  `trailingSlash: "preserve"`, the default, keeps the slash of the address that is opened, and the router prints none when the app navigates. So the first change of the query looked like a move to another page. The spy forgot the section that the user was on, and the hash could name another one: when the user came back to a tab whose list the new query had sorted, for one.

## 0.30.2

### Patch Changes

- [#3471](https://github.com/greydragon888/real-router/pull/3471) [`a9f3f82`](https://github.com/greydragon888/real-router/commit/a9f3f82da246a5b6d9c57c86b013c82e00f7b0e3) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollSpy` follows the scroll box of the page, the tab or the dialog that the app shows now ([#3346](https://github.com/greydragon888/real-router/issues/3346))

  - **With a scroll box of its own on each page**, as with `scrollContainer: () => document.querySelector("main")`, the URL kept a section of the page before, `/about#home-5`, and did not follow the reader on the next one. The spy now goes over to the box that the function names, and the next page gets the hashes that it gets when it is opened directly: also when its box comes with the data, when the page before leaves with an animation, and when it has no box and scrolls the window. Tabs that unmount their boxes, or hide them with `hidden` or `display: none`, are followed as well. Where two boxes both stay on the screen, as two panes do or tabs that hide with `visibility: hidden`, the spy goes over with the reader's next scroll at the latest.
  - **With the options in the template of a component that renders as the page scrolls**, one with a progress bar say, the last section never got into the URL: each new options object made a new spy. One with the same `selector` and `rootMargin` now keeps it, and its `scrollContainer` is used once Vue has updated the page.
  - **While a dialog or a panel with a scroll box of its own is open** and the function names it, the sections that the reader comes to in it get into the URL. Once it has closed, the URL names the section of the page again; only a page that scrolls the window and has no section at all keeps the one of the dialog, as before. A tab that was hidden names its section again when it comes back, and has no hash if it had none.
  - At a URL that no route matches the spy tried to write a hash, and the app got a navigation error, which `RouterErrorBoundary` showed. It writes nothing there now.
  - An element that has left the page counts as `null`, that is as the window, for `scrollRestoration` too. When the function still answered with such a box, the next page was not scrolled to its top.
  - **With `scrollRestoration`, a link that closes a panel with a path and a scroll box of its own opens the page at its top.** The link takes the hash of the address along, and that one names a section of the panel now. Close the panel by going back, or by a link with `:route-options="{ replace: true }"`, and the page stays where it was.
  - `scrollContainer` is called at each look at the page, after each navigation and each new options object, when its box comes on the screen or leaves it, and at each `scroll` event of another box. That is more often than before, unless the options stand in the template of a component that renders as the page scrolls. Keep it cheap, as a `querySelector` is, and let it name the box of the page alone: `document.querySelector(".scroll")` also finds a side bar of that class that stands first in the document. It is called on a page without the box, too, and should answer `null` there: an error that it throws is an uncaught one.
  - The hashes of these pages are commits of the router, as all others are: with `viewTransitions` each runs a transition, and with `announceNavigation` one that comes seven seconds or more after the last announcement moves the focus to the `<h1>` ([#3349](https://github.com/greydragon888/real-router/issues/3349)).
  - Not covered yet: an app that keeps the box in a variable that nothing clears, and a reader who goes on less than 250 ms after the data have brought it. The next page then keeps the hash of the page before last until the reader goes to another one ([#3462](https://github.com/greydragon888/real-router/issues/3462)).
  - The spy is about 1.2 kB larger (minified, brotli).

## 0.30.1

### Patch Changes

- [#3453](https://github.com/greydragon888/real-router/pull/3453) [`19caebf`](https://github.com/greydragon888/real-router/commit/19caebfdcf29b960ba7bd2c9a27ea0ff3e702a1c) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove a redundant `?? undefined` from the class of `<Link>` for `typescript-eslint` 8.79; behavior is unchanged ([#3452](https://github.com/greydragon888/real-router/issues/3452))

  A link that adds no active class passes its `class` prop on as it is.

## 0.30.0

### Minor Changes

- [#3443](https://github.com/greydragon888/real-router/pull/3443) [`a1dd931`](https://github.com/greydragon888/real-router/commit/a1dd9317494ae7508b07181759a9c67ab995773a) Thanks [@greydragon888](https://github.com/greydragon888)! - `<RouteView>` shows `<RouteView.NotFound>` ahead of `<RouteView.Self>` on a 404 ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  Both match there in a view whose `node-name` follows the route, `route.name.split(".")[0]` with a `:key` of the same value. `<RouteView.Self>` came first, so such a view showed the index page of a section at an unknown URL when it had no `<RouteView.Match>`, or only `exact` ones.

  - To show that page at an unknown URL, put it in `<RouteView.NotFound>`.

### Patch Changes

- [#3436](https://github.com/greydragon888/real-router/pull/3436) [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf) Thanks [@greydragon888](https://github.com/greydragon888)! - `<RouteView>` shows `<RouteView.NotFound>` when its page calls `router.navigateToNotFound()` ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  The router went to the not-found page at the same URL, and the screen kept the page that had found no record. A page of a nested `<RouteView>` went, and left its layout empty.

  - A `<RouteView>` without a `<RouteView.NotFound>` is empty there, as at any URL the router does not know. Give it one.
  - A `<RouteView>` whose `node-name` follows the route, `route.name.split(".")[0]`, shows its `<RouteView.NotFound>` on a 404. It threw `Segment contains invalid characters`, and at an unknown URL the application did not mount. The view reads `node-name` once, so give it a `:key` with the same value.
  - An answer that comes after the visitor has left the page opens the 404 over the next one, where it went unseen before. Compare `router.getState()?.path` with the path of the request before calling `navigateToNotFound()`.
  - The watchers of a page that `keepAlive` holds go on running while another page is shown, so one of `route.value.params.id` that calls `navigateToNotFound()` for an unknown `id` looks up the `id` of the other page. Read the route by the node of the page there: `useRouteNode("item").route.value?.params.id`.
  - After `force: true` onto the page shown and after `replace()` of the route table, `useRoute()` updates, as after any other navigation, and `useRouteEnter()` with `skipSameRoute: false` runs for the `force`. A watcher of `route` that itself makes such a call no longer stops: let it watch `() => route.value.path`.
  - A `replace()` of the route table that drops the route of the page shown puts `<RouteView.NotFound>` on the screen until the next navigation lands. To keep the page, leave its route in the new table.
  - After `force: true` onto the page shown, what a loader of `@real-router/ssr-data-plugin` published in `route.value.context` is gone until it runs again, as after a `reload`. Call `invalidate(router, "data")` ahead of the navigation.

- Updated dependencies [[`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf), [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf), [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf)]:
  - @real-router/core@0.193.1
  - @real-router/sources@0.21.0

## 0.29.5

### Patch Changes

- [#3439](https://github.com/greydragon888/real-router/pull/3439) [`e69e605`](https://github.com/greydragon888/real-router/commit/e69e6055185fc2d77518c0f7943e0d1f1af1d95f) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollSpy` names the section on the screen while the page keeps changing, too ([#3428](https://github.com/greydragon888/real-router/issues/3428))

  - **Beside something that never stops changing** no section of the next page was active for as long as it changed, however far the reader scrolled. In Vue a clock that shows tenths of a second was enough: it writes a new text by replacing the old one, and the spy looked for new headings only once the page had not changed for 250 ms. It now finds them within 250 ms, and looks for them again before it names a section. A page that is drawn anew all the time is followed as well.
  - **After a link that names no section**, such as `<Link hash="">`, no entry became active if an element that `selector` matches came right before the spy looked, about 0.7 s after the click, and soon went, or was drawn anew all the time, or if a log beside the text kept scrolling its own box. The same happened to a reader who had scrolled past a heading when the page added another one far below right after that. The section is named now.
  - **When the router started a while after the page**, or a guard held the first page that long, no entry was active until the reader scrolled. The section in the active zone is now named once the router has started.
  - An element around the page (`#app` under the selector `[id]`) no longer gets into the URL when the reader scrolls right after a redraw, nor when the last element with an `id` is not rendered, as a closed `<dialog>` or a data `<script>` is not.
  - A section that is drawn anew under the same `id` counts as the same one. A heading that the page adds below the current section waits for the reader to scroll; it used to take over once the page was quiet. One that stands nearer to the top of the active zone, inside the current box or in a column beside it still takes over. So a title beside the text that `selector` matches, such as the heading of a floating table of contents, can stay the current section until then: keep it out of `selector`.
  - After a link without a `hash` the spy now waits until the page has come to rest, as it does after the others. The first section gets into the URL up to 0.4 s later: in about 0.65 s instead of 0.4 s on a page that nothing scrolls. A reader who starts to scroll up within that time gets the section once the scroll stops.
  - While the page keeps changing, the spy reads it about four times a second, and more often where sections come and go: each time it calls `scrollContainer` and looks for `selector`. An element without an `id` no longer keeps the section below it out of the URL.
  - The spy is about 0.4 kB larger (minified, brotli).

## 0.29.4

### Patch Changes

- [#3419](https://github.com/greydragon888/real-router/pull/3419) [`74b6491`](https://github.com/greydragon888/real-router/commit/74b649148e1e764fff589df9fe59721c66180eb1) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollSpy` keeps the section that a link or an address names, and names the section on the screen after a link that names none ([#3369](https://github.com/greydragon888/real-router/issues/3369), [#3370](https://github.com/greydragon888/real-router/issues/3370))

  - **A click on an entry of the table of contents could make another entry active**, and so could opening the address of a section: the next heading took over when sections are short, and the last sections of a page lost to the one before them. The section that a `<Link hash>` or an opened address names now stays in the URL and stays active until the reader scrolls. It can be any element with that `id` that is not hidden, whether or not `selector` matches it. Options written in the template, which make a new spy at every render of their component, keep it as well.
  - **After a link that names no section**, such as `<Link hash="">` or one with an outdated `hash`, no entry was active until the reader reached the next section. The section in the active zone is now named once the page has come to rest, also when Vue patches the headings of the old page into those of the new one. The section that a reader scrolls to while a guard holds a navigation is no longer lost either.
  - **A hash that no element of the page has is now replaced after such a link too**, about 0.7 s after the click, if an anchor stands in the active zone. A link to `#signup` that only opens a dialog loses its hash that way. Give the dialog the `id`, and the hash stays until the reader scrolls. Until now such a hash was replaced on a page opened at it, and after a link that scrolled the page.
  - Once the reader scrolls, the next section takes over as soon as the current one has left the active zone. It was named late, or not at all, when its heading had been in the zone before that, or had gone by in one jump (End, Page Down). An element around the current section (`#app` under the selector `[id]`) and a title that stands still while the page scrolls no longer take over.
  - With `scrollRestoration`, a link that changes only the query no longer moves the hash to the next section when sections are short.
  - An outdated hash is replaced later than before: in about 0.7 s instead of 0.2 s on a page opened at it, and instead of 0.4 s after a link that scrolls the page. A scroll that begins within half a second of opening a page at a hash is followed once it has stopped.
  - The spy is 1.6 to 1.9 kB larger (minified, brotli).

## 0.29.3

### Patch Changes

- [#3398](https://github.com/greydragon888/real-router/pull/3398) [`c558afb`](https://github.com/greydragon888/real-router/commit/c558afbf4d2552886d225e03d83564b90f20e27d) Thanks [@greydragon888](https://github.com/greydragon888)! - With `scrollRestoration`, a page opened in a background tab no longer takes the position of the page before it ([#512](https://github.com/greydragon888/real-router/issues/512))

  A browser draws no frames in a background tab, so a page that the app opens there, as on a sign-out timer, is not scrolled to its place yet. When the document was reloaded or left at that moment, `<RouterProvider>` saved the position of the page before under the new page too. With `navigation-plugin` and a provider mounted before `router.start()`, the new page then opened scrolled to it after the reload or Back. A position is now saved only for the page that it belongs to.

## 0.29.2

### Patch Changes

- [#3355](https://github.com/greydragon888/real-router/pull/3355) [`c7cf053`](https://github.com/greydragon888/real-router/commit/c7cf053a2da8747f829db03b03a5f41432dfe285) Thanks [@greydragon888](https://github.com/greydragon888)! - Page announcements and scroll restoration work with options that are written inline ([#3336](https://github.com/greydragon888/real-router/issues/3336))

  - An options object that is written inline is new each time the component renders: in a template if it holds a function or a value of the app, as in `:scroll-restoration="{ scrollContainer: () => main }"`, and in a render function always. `RouterProvider` created the announcer or the scroll restoration again for each new object. In a component that renders at a navigation, as one that shows the title or the URL of the page does, the page was then not announced and not scrolled to its top. A link to a section did not scroll to it, and Back could lose the position. A new object with the same values now keeps both, and its functions are used from then on. There is no need to make the options once, in `setup`.
  - An app that lost its announcements now sees what the announcer has always done: the focus moves to the first `<h1>` of a page as it is announced. A search box that navigates as the user types loses the focus at its first navigation ([#3349](https://github.com/greydragon888/real-router/issues/3349)). Until that is fixed, give `false` from the `focus` of the box to its `blur` or its unmount. A page that the box opens itself, on Enter for example, is not announced then.
  - An app that lost its scroll now sees what the scroll restoration has always done:
    - A push moves the page to its top, also one that only opens a panel beside a list. In the default mode, `replace: true` leaves the page where it is.
    - A page that scrolls itself in `onMounted`, as a chat does to its last message, is moved to its top a frame later. Scroll it in a `requestAnimationFrame`.
    - With `mode: "top"` and a scroll spy, the page moves to the start of a section as the user scrolls into it ([#3350](https://github.com/greydragon888/real-router/issues/3350)). The default mode leaves it where it is.
  - A `scrollContainer` written into a `reactive` options object after the mount had no effect. The scroll restoration and the scroll spy now use it.
  - The scroll spy is still created again for each new options object.

## 0.29.1

### Patch Changes

- [#3347](https://github.com/greydragon888/real-router/pull/3347) [`2c4fea7`](https://github.com/greydragon888/real-router/commit/2c4fea7004777e3759652ca947176c8e5919ce50) Thanks [@greydragon888](https://github.com/greydragon888)! - Page announcements follow an options object that changes in place ([#3335](https://github.com/greydragon888/real-router/issues/3335))

  - `RouterProvider` kept the `getAnnouncementText` that a `reactive` options object held at first: another function written into the object was never called. And a `prefix` written into it silenced a page whose announcement was still waiting. Both are now read at each announcement.
  - A page opened right after the mount is announced once the first 100 ms are over. Its text is now written at that moment, with the heading that the page has then. When several pages wait, `getAnnouncementText` is called for the last one only.
  - Within seven seconds of an announcement, another `getAnnouncementText` in the object can give the same page another text, as after a language switch. The next change of the query or of the hash then announces the page again and moves the focus to its heading. Another `prefix` already did so.

## 0.29.0

### Minor Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `<RouterErrorBoundary>` calls `fallback` and `onError` with the error as it was thrown ([#3088](https://github.com/greydragon888/real-router/issues/3088))

  **Breaking Change:** the two function props take a `RouterError | Error`, where they took a `RouterError`. `@real-router/core` now hands on what was thrown, so a `canActivate` guard's own error, an `AuthError` for one, arrives itself and not as a `RouterError` coded `CANNOT_ACTIVATE`. A function declared with `error: RouterError` no longer fits either prop, in a template under `vue-tsc` and in `h()` alike; declare the parameter as `RouterError | Error` and ask for the class before reading `code`.

  - `fallback` also renders for a navigation that fails before its transition starts, such as a `forwardTo` callback that throws or `navigateToDefault()` with no default route. `onError` gets `null` for `toRoute` then.

  **Migration:**

  ```diff
  - import type { RouterError } from "@real-router/core";
  + import { RouterError } from "@real-router/core";

  - function errorFallback(error: RouterError, resetError: () => void) {
  + function errorFallback(error: RouterError | Error, resetError: () => void) {
      return h("div", { class: "error-toast" }, [
  -     error.code,
  +     error instanceof RouterError ? error.code : error.name,
        h("button", { onClick: resetError }, "×"),
      ]);
    }
  ```

### Patch Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link>` no longer calls an existing route undefined when its URL cannot be built ([#2853](https://github.com/greydragon888/real-router/issues/2853))

  `<Link>` renders no `href` when its URL cannot be built, and logged `Route "user" is not defined` for every cause. For a route the router has, it now logs `[real-router] The href of route "user" could not be built. The element will render without an href attribute.` with the error itself: a missing path param, an `encodeParams` or a `forwardTo` callback that throws.

  Without a URL plugin, a link the click would fail on could still get an `href`, the path of the route it names. It has none now, and the console says why. This is a link with a query param in `routeParams`, which belongs in `routeSearch`, and a link to a route whose `forwardTo` fails or leads to a route whose URL cannot be built. A test that fails on any `console.error` can now fail on such a link.

- Updated dependencies [[`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2)]:
  - @real-router/core@0.190.0
  - @real-router/sources@0.20.0

## 0.28.6

### Patch Changes

- [#3333](https://github.com/greydragon888/real-router/pull/3333) [`d50c06b`](https://github.com/greydragon888/real-router/commit/d50c06bf9d6cc233b377d9a0440675c91456457f) Thanks [@greydragon888](https://github.com/greydragon888)! - `v-link` and `<Link>` open no route for a click that a handler has prevented, and a `v-link` opens its route once ([#3328](https://github.com/greydragon888/real-router/issues/3328))

  - `preventDefault()` in a handler of a `v-link`, or of something inside it, keeps the route closed, for a click and for <kbd>Enter</kbd>. `v-link` did not read the call, and `<Link>` read it only if it had a `@click` of its own. Take `.prevent` off a link whose route is to open, such as `<a href="#" v-link="…" @click.prevent>`, and off the root of a component that carries a `v-link`. A button in a form can have `type="button"` in its place.
  - So does a library that prevents the click before the link hears it, as Bootstrap does for `data-bs-dismiss` on a link. Drop the attribute there and close the panel from the link's `@click`.
  - The `@click` of a `v-link` can close the menu that the link is in: the route opens. Before, the browser loaded the page of an `<a href>`, and nothing opened for a `<button>`.
  - An `<a href>` with `v-link` that a handler inside it takes off the page, or that a `<Transition>` plays out, opens its route in the app. Before, the browser loaded the page.
  - <kbd>Enter</kbd> on an `<a href>` with `v-link`, on a `<summary>`, or on a button inside a link navigated twice, by the key and by the click that the browser makes of it, and an async guard ran twice. It navigates once now, and with <kbd>Ctrl</kbd> or <kbd>Cmd</kbd> it only opens the tab. In a field inside a link it no longer opens the link.
  - Of two links that open in this tab, one inside the other, only the inner one opens its route, also when each navigates a router of its own: the inner one needs no `.stop` for that. An `<a target="_blank">` inside a `v-link` opens its tab and nothing else.
  - In a test, `keydown` of <kbd>Enter</kbd> alone opens nothing on an `<a href>` with `v-link`, because the browser is the one that makes a click of it. Click the link, or send `{Enter}` with `user-event`.

## 0.28.5

### Patch Changes

- [#3329](https://github.com/greydragon888/real-router/pull/3329) [`e1682fe`](https://github.com/greydragon888/real-router/commit/e1682fe121796255354c6a411c437845855ec0ab) Thanks [@greydragon888](https://github.com/greydragon888)! - `createRouterPlugin` releases its router after a server render, and after an unmount on Vue 3.3 and 3.4 ([#3166](https://github.com/greydragon888/real-router/issues/3166))

  - On a server, an app with `createRouterPlugin` left its router on the list that `v-link` takes routers from, so the process kept the router of every request, also after `router.dispose()`. Without a `document`, nothing goes on that list now.
  - Vue 3.3 and 3.4 have no `app.onUnmount`, so after `app.unmount()` the router stayed on the list and the plugin stayed subscribed to it. The plugin now lets go of both from `app.unmount()` there.
  - In 0.28.4 on Vue 3.5, a second `app.unmount()` took the router of another app off the list, and a `v-link` of that app could then refuse to mount. A release now takes off its own router alone.
  - On a server that defines a `document`, as one that fakes the DOM does, `<RouterProvider>` no longer keeps the router of a request. The plugin still does.

- [#3329](https://github.com/greydragon888/real-router/pull/3329) [`e1682fe`](https://github.com/greydragon888/real-router/commit/e1682fe121796255354c6a411c437845855ec0ab) Thanks [@greydragon888](https://github.com/greydragon888)! - `v-link` navigates the router of the nearest provider above it ([#3306](https://github.com/greydragon888/real-router/issues/3306))

  - On a page with several providers, a `v-link` took the router of the one mounted last, so a link in the page's header could navigate the router of a widget. A click or <kbd>Enter</kbd> now navigates the router that `useRouter()` returns to a component in the link's place, as `<Link>` does there.
  - A link that a library shows outside the app, as in the slot of a toast, navigates the router of the component that wrote it. A link outside every provider, as in the template of the toast itself, takes the router of the provider mounted last, as before.
  - A widget's `v-link` inside a card that is a `v-link` of the page now navigates both routers, each its own. Before, both calls could go to the widget's router. `@click.stop @keydown.enter.stop` on the inner link keeps the page where it is.
  - A `v-link` whose own `@click` re-renders it with a new value object no longer loses the click, and a literal in the template is a new object on every render. Before, the browser loaded the page of an `<a href>` and did nothing for a `<button>`. The navigation goes where the link led when it was clicked.
  - The link looks for its provider at the click, which costs a walk of the component tree: 0.06 ms with 1,000 vnodes on the page, 0.7 ms with 20,000 (jsdom, production build).
  - A page with a `<RouterProvider>` whose app is dropped without `app.unmount()` now stays in memory in every case. Before, it did if it had a `<Link>` or called `useRoute()`.
  - While a `<Transition>` plays out a page that `<KeepAlive>` has put to sleep, some layouts do not tell the page's provider, for example a `<Teleport>` on the page. A link there that a component above the provider wrote can navigate the router of another provider, also where 0.28.4 was right with the one mounted last. So can a link under a `v-once` in a `v-for` over providers. A link in the template of a component below the provider finds it in both.

## 0.28.4

### Patch Changes

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove code in the `v-link` router stack that no use of the adapter reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - The internal `setDirectiveRouter`, which no entry of the package exports, is gone. An app without a `RouterProvider` gives its `v-link` elements a router by installing `createRouterPlugin(router)`.
  - The release that `RouterProvider` and `createRouterPlugin` keep for their router no longer checks that the router is still on the stack: each runs it at most once, `RouterProvider` when its scope is disposed and the plugin from `app.onUnmount`, so the router always is.

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove code in the DOM helpers that no use of the adapter reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - The `<Link>` warning about a router this copy of core did not build no longer catches a throw from reading the router's brand.
  - The accessibility attributes the `v-link` directive sets no longer guard against a missing element: the directive always gets the element it is bound to.
  - With `announceNavigation`, the announcer no longer stamps a generation on `<html>` and on its region, and its teardown no longer guards a second call: each provider releases the region it captured, once.
  - The announcer region goes into `<body>` with no fallback to `<html>`: on a document without `<body>`, creating the region throws.
  - With `viewTransitions`, the helper no longer tracks whether the navigation succeeded: core aborts the leave signal of a navigation that does not succeed, and never of one that does.
  - With `scrollSpy`, the spy no longer checks for `document` or for an empty `selector`: the provider creates no spy for an empty `selector`, and the `IntersectionObserver` check covers a server.
  - With `scrollRestoration`, a replace is read from `transition.replace` alone: under `navigation-plugin` every `"replace"` navigation type comes with it.

## 0.28.3

### Patch Changes

- [#3259](https://github.com/greydragon888/real-router/pull/3259) [`b413bef`](https://github.com/greydragon888/real-router/commit/b413bef8299ac4e633ace13298537f62785bf937) Thanks [@greydragon888](https://github.com/greydragon888)! - `RouterProvider` completes hydration after its first render ([#3234](https://github.com/greydragon888/real-router/issues/3234))

  - In its `onMounted`, which runs after the announcer and view transitions it sets up, `RouterProvider` calls `router.completeHydration?.()`. `@real-router/ssr-utils`' `hydrateRouter` adds that member when the address shows another state than the server rendered, and the call moves the router to the state the address shows. A router without it is not affected.
  - The announcer and view transitions treat the commit that completes hydration on the server's page as part of the page load: it is neither announced nor animated. A step to another page is announced and animated as any navigation is.
  - Scroll restoration captures no position on the commit that completes hydration: the position on screen belongs to the entry the browser opened. Until then, a navigation away from the state the server rendered, and a `pagehide`, save the position under that entry as well as under the server's path.

## 0.28.2

### Patch Changes

- Updated dependencies [[`de90d87`](https://github.com/greydragon888/real-router/commit/de90d87cba9dbe3a82403eeedca51eeabf2e8ddf)]:
  - @real-router/sources@0.19.0

## 0.28.1

### Patch Changes

- Updated dependencies [[`2d543b7`](https://github.com/greydragon888/real-router/commit/2d543b7094e4f3bfba61251a84249bc174ee557c)]:
  - @real-router/sources@0.18.0

## 0.28.0

### Minor Changes

- [#3175](https://github.com/greydragon888/real-router/pull/3175) [`8d2f12d`](https://github.com/greydragon888/real-router/commit/8d2f12d19657f5e8c26000504c8bf6d53b61c66c) Thanks [@greydragon888](https://github.com/greydragon888)! - Type `useRouteEnter`'s handler and `<RouterErrorBoundary>`'s `onError` as returning `unknown` ([#3147](https://github.com/greydragon888/real-router/issues/3147))

  When one of these callbacks returns a promise or another thenable, the adapter adopts it and returns the adopted promise from a Vue hook or `watch` callback, and Vue reports its rejection as it reports a throw. Their types still declared `=> void`, so typed lint reported an `async` handler as a misused promise (`@typescript-eslint/no-misused-promises`). `RouteEnterHandler` and the `onError` prop now declare `=> unknown`, and `RouterErrorBoundaryProps` follows. Every function these slots accepted still fits, and nothing changes at runtime.

  **Breaking Change:** a call of either slot now has the type `unknown`, so code that uses its result as `void` stops compiling. It fails with TS2322 for `(): void => props.onError?.(error, toRoute, fromRoute)`, a function declared `: void` or `: Promise<void>` that returns the call, or a `void` variable the call initialises, and with TS2345 for the call passed to a `void` parameter. A `RouteEnterHandler`, or an `onError` read from `RouterErrorBoundaryProps`, no longer fits a function type that returns `void | Promise<void>`, the shape of `useRouteExit`'s handler. A statement call, and an arrow whose `void` type comes from its context, compile as before.

  **Migration:**

  - Call the slot as a statement, or drop the `: void` annotation.
  - An `eslint-disable` that silenced a report the old type caused (`no-misused-promises` on an `async` handler, for one) now suppresses nothing. ESLint reports it as unused, which fails a run with `--max-warnings 0`: remove it.
  - A handler that dropped its promise to quiet the old report (`() => void save()`) still hands the adapter nothing, and the rejection stays unhandled. Return the promise instead: a rejection then reaches Vue's error pipeline, an ancestor's `onErrorCaptured` and then `app.config.errorHandler`.

  Also:

  - With the non-default `ignoreVoidReturningFunctions: true` of `@typescript-eslint/no-confusing-void-expression`, an arrow whose body is a void call (`() => log()`) is now flagged; a block body clears it.
  - An app that keeps handlers typed `RouteEnterHandler` and calls them itself gets no report for an `async` one any longer: `no-misused-promises` flagged it where it was registered, and `no-floating-promises` does not see a promise in `unknown`. A promise such a call drops stays unhandled.

## 0.27.0

### Minor Changes

- [#3161](https://github.com/greydragon888/real-router/pull/3161) [`81a7644`](https://github.com/greydragon888/real-router/commit/81a76446b8d6ce4a5498e8f29d5fd259558702f9) Thanks [@greydragon888](https://github.com/greydragon888)! - `useRouteEnter` fires for the navigation that mounts its component, and both route hooks run only while the component is mounted and awake under `<KeepAlive>` ([#3138](https://github.com/greydragon888/real-router/issues/3138))

  **Breaking Change:** three documented behaviours change.

  - A `useRouteEnter` handler error reaches `onErrorCaptured` / `app.config.errorHandler` with the info `"mounted hook"` at mount and `"activated hook"` at a first wake; only the calls after that keep `"watcher callback"`. In production the info is Vue's error-reference link, ending in `#runtime-m`, `#runtime-a` and `#runtime-3`. An error handler that branches on the info matches all three.
  - With `createRouterPlugin`, a navigation made between `app.use()` and `app.mount()` is the one the first render's components fire `useRouteEnter` for; under `<RouterProvider>` they see no `previousRoute` and fire nothing. Start the router on that state instead (`router.start(path)`) if the first render must not fire for it.
  - `useRouteExit` runs once the component's own `onMounted` has run. A page left before then runs nothing: while a `<Suspense>` holds its mount back; in the flush that mounts it, from a post-flush watcher or an `onMounted` that runs first (a child's, a sibling's that Vue mounts first, or its own registered before the call); on the server. Nor does a kept-alive page left in the flush that wakes it, before its `onActivated` runs. React's `useRouteExit`, which subscribes in an effect, does the same for a page left before that effect runs. Release what a page acquires in `setup()` in `onScopeDispose`, not only in its exit handler.

  `useRouteEnter`:

  - A component that a navigation mounts fires at its mount, once its DOM is rendered: for the navigation it was rendered for, before `router.navigate()` settles, or, when a `<Suspense>` held the mount back, at resolve for the last navigation that landed meanwhile. This includes a component that a kept-alive branch mounts as it wakes, and a `<Suspense>` fallback. A component mounted without a navigation (a `v-if` toggle) fires once, for the route the router shows, unless that is the router's first state.
  - For a navigation that lands while the component stays shown, the handler runs after the navigation's DOM is patched, still before `router.navigate()` settles. Navigations that land inside one flush pass give one call, with the last navigation's pair. State the handler writes into a ref reaches the render one pass later: derive render state from `useRoute()`.
  - The navigation that replaces a component no longer fires its entry: one that unmounts it, puts it to sleep under `<KeepAlive>`, or makes a `<Suspense>` load the next page in its place.
  - A component that mounts inside a sleeping kept-alive branch stays silent while it sleeps, then fires once when the branch first wakes: for the navigation that wakes it or, when local state wakes it, for the last navigation that landed.
  - A synchronous throw no longer cuts the render short in a development build; it is reported as a rejection, a microtask later.

  `useRouteExit`:

  - A kept-alive page left by a navigation no longer runs its exit a second time for a redirect that lands before Vue marks it deactivated, so a hidden page's async or rejecting exit no longer delays or fails that redirect.
  - A component that mounts inside a sleeping kept-alive branch runs no exit while it sleeps, nor for a redirect in the flush that first shows it.

  Both hooks:

  - They belong in `setup()`: called from a lifecycle hook of a mounted component, they no longer run their handler.
  - A Vue limitation: Vue can skip the `onMounted` of a component that mounts inside a `<Suspense>` while that `<Suspense>` waits for a page to load, or, with `<KeepAlive>` around the `<Suspense>` under `<Transition mode="out-in">`, while the leave in front of its page runs, when a navigation makes the `<Suspense>` render a different component before that load or leave ends. If the component stays mounted (its page is the one shown, or `<KeepAlive>` keeps it), it runs neither hook while it does. The previous release ran both there.

## 0.26.2

### Patch Changes

- [#3135](https://github.com/greydragon888/real-router/pull/3135) [`adac222`](https://github.com/greydragon888/real-router/commit/adac222eda2d3e30f193bf99c5ff9c80a19a00d5) Thanks [@greydragon888](https://github.com/greydragon888)! - Send the errors of `<Link>`'s `@click` handlers, a `useRouteEnter` handler and `RouterErrorBoundary`'s `onError` to Vue's error pipeline ([#3116](https://github.com/greydragon888/real-router/issues/3116))

  A rejected promise returned by any of the three handlers, and a synchronous throw from a `<Link>` `@click` handler, now reach an ancestor's `onErrorCaptured` and then `app.config.errorHandler`, the way a failing handler Vue calls itself does. Before, the rejection was left unhandled, and the `<Link>` throw went to the adapter's own `console.error`, past both hooks.

  - The info string is the one Vue passes for the same error code — in a development build `"native event handler"` for `<Link>` and `"watcher callback"` for `useRouteEnter` and `onError` — and the instance is the `Link`, the component that called `useRouteEnter`, or the `RouterErrorBoundary`.
  - A failing `@click` handler still leaves the click to the Link: the remaining handlers of an array run, the Link navigates, and a handler's `preventDefault()` still cancels the navigation. The `<Link>` throw is reported from a microtask, after the Link has acted on the click, so an `errorHandler` that rethrows — as `@sentry/vue`'s does when the app has no handler of its own — reaches the platform once and cancels nothing.
  - Without an `errorHandler`, a development build logs a failing `<Link>` handler with Vue's warning and `console.error` and does not rethrow it, while `useRouteEnter` and `onError` get Vue's default for a watch callback: the warning, then a rethrow. A production build logs all three with `console.error`, or throws them when `app.config.throwUnhandledErrorInProduction` is set. The `[real-router] A <Link> @click handler threw; navigation is unaffected.` message is gone.
  - An `errorHandler` that navigates to an error page has the last word, but a Link target without async guards has committed by then, and `router.getState()` there may already return it. From Vue 3.5.45, an `onErrorCaptured` in the page that the navigation has unmounted by then is not asked.

## 0.26.1

### Patch Changes

- [#3092](https://github.com/greydragon888/real-router/pull/3092) [`3c90943`](https://github.com/greydragon888/real-router/commit/3c909435bd0d41ec21aaeb070c4baddb8a5a7e37) Thanks [@greydragon888](https://github.com/greydragon888)! - Reorder the relative imports of `RouteView` for `eslint-plugin-import-x` 4.19; behavior is unchanged ([#3089](https://github.com/greydragon888/real-router/issues/3089))

  The import of `useRouteNode` from the composables directory now comes before the sibling imports.

- Updated dependencies [[`3c90943`](https://github.com/greydragon888/real-router/commit/3c909435bd0d41ec21aaeb070c4baddb8a5a7e37)]:
  - @real-router/core@0.173.2

## 0.26.0

### Minor Changes

- [#3046](https://github.com/greydragon888/real-router/pull/3046) [`b4fb7c5`](https://github.com/greydragon888/real-router/commit/b4fb7c570fe4c32ff64a460d57ce05a8066c8c59) Thanks [@greydragon888](https://github.com/greydragon888)! - Move the fragment when a `<Link hash>` prints the page's URL with other values ([#3040](https://github.com/greydragon888/real-router/issues/3040))

  A `<Link hash>` to the page the router shows, asking for another fragment without `force: true` or `reload: true` in `routeOptions`, did not move the fragment when its values differed from the page's but printed the same URL — for example an empty array under any `arrayFormat`, `null` under `nullFormat: "hidden"`, a query key a plugin injects such as a persistent param, or the parent of an index route at the page's URL. Core refused the navigation as `SAME_STATES`: `<Link>` swallowed the rejection, and only error observers saw it — `RouterErrorBoundary` rendered its fallback, a plugin's `onTransitionError` received it. Such a click now re-commits the page with the new fragment and `force: true, hashChange: true`, and reports no error.

  **BREAKING CHANGE:** the bypass on such a click commits the page's name, params and query, not the link's. Before this change a bypass always carried the query the link was checked against. Nothing to migrate: the click was refused before.

  - Unchanged: a link whose values match the page, a link whose `routeOptions` carry `force: true` or `reload: true`, and a link on a 404 page.
  - `force` and `hashChange` are defined on the navigation options as `hash` is ([#2141](https://github.com/greydragon888/real-router/issues/2141)), so an accessor on `Object.prototype` can neither swallow them nor make the click throw.

## 0.25.8

### Patch Changes

- Updated dependencies [[`1e507e0`](https://github.com/greydragon888/real-router/commit/1e507e035dd898e4b22fc574277cd563446427ae)]:
  - @real-router/sources@0.17.0

## 0.25.7

### Patch Changes

- Updated dependencies [[`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265), [`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265)]:
  - @real-router/core@0.158.0
  - @real-router/sources@0.16.0

## 0.25.6

### Patch Changes

- [#2914](https://github.com/greydragon888/real-router/pull/2914) [`6c94619`](https://github.com/greydragon888/real-router/commit/6c94619efe5248b3c4e8c24cb2a7c7b1663d4c3d) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollRestoration` restores the saved position on Back and Forward under `@real-router/browser-plugin` and `@real-router/memory-plugin` ([#2912](https://github.com/greydragon888/real-router/issues/2912))

  `mode: "restore"`, the default, read a step through history only from `state.context.navigation`, which `@real-router/navigation-plugin` alone writes. browser-plugin and memory-plugin commit a step as a replace, so under them Back and Forward — memory-plugin's `back()`, `forward()` and `go()` — took the replace skip and left the scroll where the page being left had it. The utility now also reads `state.context.browser.source` and `state.context.memory.direction`, and restores the position saved for the location, or the top when none is saved.

  - Under browser-plugin, a fragment navigation — an in-page anchor, `location.hash = …` — and Back from its entry onto the page it was made on still leave the scroll where it is. When that Back is the second of two quick Backs across the entry, pressed while an async guard of the landing route holds the first, it restores the page's saved position.
  - Without a `scrollContainer`, a restore is re-applied on each frame, for at most ten more, until the page is tall enough to hold the position, instead of one write that clamps short while the page still grows. A scroll the user makes during those frames is overridden.
  - A container restore stops at the first frame where the container can hold the position. A `behavior: "smooth"` restore into a container that already can writes once, instead of on every frame of the budget.
  - A navigation that commits while a restore is pending retires it, before its first write too, unless it is a replace on the same route that neither steps through history nor reloads — a scroll-spy update, a query synced into the URL. A push used to leave a container restore running, and it wrote the previous route's position onto the new page once that page grew.
  - Under jsdom, which lays nothing out, a restore of a saved position above 1 px calls `scrollTo` on each of up to 11 frames instead of once — a window restore, and an instant container restore whose stubbed `scrollTo` sets `scrollTop` to it. A test counting the calls sees it; stubbing `scrollHeight` and `clientHeight` so that the target can hold the position brings it back to one call.

  Under `@real-router/hash-plugin`, Back and Forward still leave the scroll where it was: the plugin publishes no step through history.

## 0.25.5

### Patch Changes

- [#2888](https://github.com/greydragon888/real-router/pull/2888) [`f4d68e9`](https://github.com/greydragon888/real-router/commit/f4d68e9c760568baf7a39c36713b4a90ddd9837e) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` labels the navigation after a URL plugin's return `forward` ([#2879](https://github.com/greydragon888/real-router/issues/2879))

  A URL plugin now holds the write of a navigation that commits while the plugin's return travels, so that return's `popstate` finds another address than the router's and arms the tracker's flag, with no transition behind it. The tracker spends such a flag when the next transition starts at the router's address: `<html data-nav-direction>` reads `forward` there, not `back`. A flag a transition's end passes on is left alone, so a Back replayed after another keeps `back`. Upgrade together with the URL plugin.

## 0.25.4

### Patch Changes

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - Announce the first navigation after `RouterProvider` with `announceNavigation` mounts, or after the prop is switched on ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  The announcer leaves out the initial page load — the commit of `router.start()` on a router that had committed nothing when the announcer was created. It skipped the first navigation it observed instead, so in the canonical order, `await router.start()` and then mount, the first navigation after mount was never announced, and neither was the first one after `announceNavigation` turned on. A `start()` after `stop()` on a router that had committed by then changes the page without a load, and is still announced. The same class of defect as [#2796](https://github.com/greydragon888/real-router/issues/2796).

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` labels a Back pressed while another is held `back` ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  A `popstate` that arrives while a transition is in flight belongs to the traversal a URL plugin starts after that transition. When the held transition left after it, or a navigation to another address was refused in the meantime, that `popstate`'s flag was spent, and its traversal landed labelled `forward`. Each traversal keeps its own flag now: the transition in flight spends only its own, and a refusal spends the waiting one unless it names another address. The same class of defect as [#2796](https://github.com/greydragon888/real-router/issues/2796).

  A Back that waits behind one a guard refuses or cancels quietly is dropped when the URL plugin returns to the entry the router shows, and its flag ends with that return: the next navigation is labelled `forward`. Before, a Back that waited behind a refused one left the next navigation labelled `back`.

- Updated dependencies [[`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c), [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c)]:
  - @real-router/core@0.151.0

## 0.25.3

### Patch Changes

- [#2783](https://github.com/greydragon888/real-router/pull/2783) [`9213241`](https://github.com/greydragon888/real-router/commit/9213241980e2a73002420032ab4a1760d85e6db1) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` keeps the transition in flight through a refusal that starts no transition ([#2779](https://github.com/greydragon888/real-router/issues/2779))

  Core reports a navigation it refuses before starting one (`SAME_STATES` or `ROUTE_NOT_FOUND`, for instance) on `TRANSITION_ERROR`, and may do so while another transition is in flight. The tracker read any `TRANSITION_ERROR` as the end of the transition in flight, so a Back was published as `<html data-nav-direction="forward">` when such a refusal came in while an async `canDeactivate` guard held the Back, or while a navigation the Back then cancelled was in flight. It now settles on an error only when it is the transition's own, the one whose `toState` carries that transition's `context`; with no transition in flight every error settles, as before.

  When a listener registered before the tracker ends a transition inside `TRANSITION_START` — by aborting its signal or stopping the router — the tracker hears the end before the start and takes the transition to be in flight until the next navigation, as before. An unrelated refusal no longer cuts that short.

- Updated dependencies [[`9213241`](https://github.com/greydragon888/real-router/commit/9213241980e2a73002420032ab4a1760d85e6db1)]:
  - @real-router/sources@0.15.1

## 0.25.2

### Patch Changes

- [#2759](https://github.com/greydragon888/real-router/pull/2759) [`53a724f`](https://github.com/greydragon888/real-router/commit/53a724f16eee7997ec063554e4f28e2f21e1b3f0) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link>` without a URL plugin keeps an href that starts with `//` on the page's own origin ([#2758](https://github.com/greydragon888/real-router/issues/2758))

  Without a URL plugin the href is the router path, and an href that starts with `//` names a host — the one a modifier click, a middle click or "open in new tab" follows. Such a path, a splat value that begins with `/` under `urlParamsEncoding: "uri"` or `"none"`, now gets the `/.` prefix the URL plugins give it.

- Updated dependencies [[`53a724f`](https://github.com/greydragon888/real-router/commit/53a724f16eee7997ec063554e4f28e2f21e1b3f0)]:
  - @real-router/core@0.148.1

## 0.25.1

### Patch Changes

- [#2745](https://github.com/greydragon888/real-router/pull/2745) [`5f3acac`](https://github.com/greydragon888/real-router/commit/5f3acac2de96d2acc066260457c16b46852fba5b) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` keeps the navigation after a refused Back or Forward labelled `forward` ([#2740](https://github.com/greydragon888/real-router/issues/2740))

  The URL plugins take the browser back to the entry a refused Back or Forward started from, and that return fires a `popstate` that no transition follows. The tracker armed its flag on it and published `<html data-nav-direction="back">` on the next forward navigation. A `popstate` that lands on the URL of the router's current state — built with the URL plugin's `buildUrl` — no longer arms it. Without a URL plugin, or when `buildUrl` throws, every `popstate` arms it, as before.

## 0.25.0

### Minor Changes

- [#2588](https://github.com/greydragon888/real-router/pull/2588) [`6868ada`](https://github.com/greydragon888/real-router/commit/6868adacfd7d7deee8467ea662f21db5251d9543) Thanks [@greydragon888](https://github.com/greydragon888)! - Export `createDirectionTracker` from the package entry ([#2587](https://github.com/greydragon888/real-router/issues/2587))

  `createDirectionTracker(router)` writes `data-nav-direction="forward" | "back"` on `<html>` on every leave, so exit and entry animations can key off the navigation direction. Install it before `router.usePlugin(browserPluginFactory())`: both listen to `popstate`, and the tracker has to see the event first. `destroy()` removes the listener and the attribute; without a `document` (SSR) it returns a no-op instance. The `DirectionTracker` type is exported alongside. The API is unstable — it may change in a minor release.

## 0.24.1

### Patch Changes

- [#2475](https://github.com/greydragon888/real-router/pull/2475) [`e01b1b2`](https://github.com/greydragon888/real-router/commit/e01b1b2ecc73bc9626b8805b78d620c78dbf6e49) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove the `useIsActiveRoute` composable, which nothing called ([#2425](https://github.com/greydragon888/real-router/issues/2425))

  It was never exported from `@real-router/vue` and no module imported it — its only importer was its own test — so no published surface changes. `<Link>` resolves active state through `createActiveSource` in its reactive `watch`, which is what it already did.

## 0.24.0

### Minor Changes

- [#2299](https://github.com/greydragon888/real-router/pull/2299) [`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45) Thanks [@greydragon888](https://github.com/greydragon888)! - Declare `@real-router/core` as a peer, not a dependency ([#2294](https://github.com/greydragon888/real-router/issues/2294))

  Core identifies a router by object identity in a module-level `WeakMap`, so two
  copies in one dependency tree mean two registries and a router built by one is
  refused by the other. As a plain `dependency` the second copy is installable by
  ordinary resolution: a caret range on a `0.x` version pins to the MINOR, and this
  package bumps its minor whenever core does.

  As a peer the installer keeps ONE copy. `@real-router/route-utils`,
  `@real-router/ssr-data-plugin` and `@real-router/rsc-server-plugin` already
  declared it this way; this finishes the migration for the rest.

  Applications that already list `@real-router/core` explicitly are unaffected.
  npm installs peers automatically since v7, and pnpm does when `auto-install-peers`
  is on (its default since v8). **Yarn does not** — a Yarn project must add
  `@real-router/core` to its own dependencies.

### Patch Changes

- [#2299](https://github.com/greydragon888/real-router/pull/2299) [`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45) Thanks [@greydragon888](https://github.com/greydragon888)! - A `<Link>` whose router core cannot read says so ([#2294](https://github.com/greydragon888/real-router/issues/2294))

  The href door accepts a `Router`-SHAPED object by contract, so an unregistered
  double keeps rendering the literal path in silence. A REAL router core cannot
  reach — wrapped in a `Proxy`, or built by a second copy of `@real-router/core` —
  took the same path, and silently stopped resolving `forwardTo`: the href was no
  longer where its click lands.

  The rendered href is unchanged. What is new is a `console.error` naming the two
  reachable causes, in the case that previously said nothing.

- Updated dependencies [[`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45), [`9b088dd`](https://github.com/greydragon888/real-router/commit/9b088dd8571f51da88c0703fef7b1d96bfaefa45)]:
  - @real-router/core@0.135.0
  - @real-router/sources@0.15.0

## 0.23.0

### Minor Changes

- [#2292](https://github.com/greydragon888/real-router/pull/2292) [`f9d41fc`](https://github.com/greydragon888/real-router/commit/f9d41fc60760436f6a1fd5d98744e368f6a78142) Thanks [@greydragon888](https://github.com/greydragon888)! - A `<Link>` href runs a plugin's `forwardState` interceptor ONCE

  The href door resolves through `forwardState` and then prints. Until now it
  printed through `router.buildPath`, which runs the same chain again one door
  lower ([#2087](https://github.com/greydragon888/real-router/issues/2087)), so a single href invoked every registered interceptor twice. It
  now prints through `PluginApi.buildPathResolved`, the seam-free printer.

  The rendered href is unchanged for an idempotent interceptor, which both
  first-party seam plugins are. A stateful one — a counter, a cache warmer, a
  logger — sees one invocation per href where it previously saw two.

### Patch Changes

- Updated dependencies [[`f9d41fc`](https://github.com/greydragon888/real-router/commit/f9d41fc60760436f6a1fd5d98744e368f6a78142)]:
  - @real-router/core@0.134.0
  - @real-router/sources@0.14.41

## 0.22.2

### Patch Changes

- Updated dependencies [[`907fa45`](https://github.com/greydragon888/real-router/commit/907fa45276873c40e802ba4d5f0f66d4ba1142e0)]:
  - @real-router/core@0.133.0
  - @real-router/sources@0.14.40

## 0.22.1

### Patch Changes

- [#2265](https://github.com/greydragon888/real-router/pull/2265) [`27e1ed7`](https://github.com/greydragon888/real-router/commit/27e1ed7c2c0cceca3c00670aa04136f306f744be) Thanks [@greydragon888](https://github.com/greydragon888)! - A rendered href no longer raises the commit-time param diagnostic ([#2248](https://github.com/greydragon888/real-router/issues/2248))

  With `@real-router/validation-plugin` installed, building an href for a route
  carrying app-level data in `params` printed `reportUndeclaredParamKey` on every
  first render of that route+key pair. That diagnostic is advice about a state you
  are about to COMMIT — core records the discriminator as "a predicate commits
  nothing", which is why `canNavigateTo` is silent despite sharing `navigate`'s
  form. An href commits nothing either.

  The render door now resolves the `forwardTo` chain through `forwardState` and
  prints with `buildPath`, instead of asking the committing producer for a whole
  `State` and keeping one string from it. Hrefs are unchanged — forwarding chains
  of any length included — and the channel-correctness refusal added in [#2250](https://github.com/greydragon888/real-router/issues/2250) is
  untouched, since it lives on the same seam.

## 0.22.0

### Minor Changes

- [#2257](https://github.com/greydragon888/real-router/pull/2257) [`e6373a8`](https://github.com/greydragon888/real-router/commit/e6373a8a2f71f745970e84f2966e639a29257fee) Thanks [@greydragon888](https://github.com/greydragon888)! - A `<Link>` to a `forwardTo` source renders the href its own click commits ([#2250](https://github.com/greydragon888/real-router/issues/2250))

  `buildHref` falls back to the resolving door (`buildNavigationState`) instead of
  `router.buildPath` when no URL plugin is installed. `buildPath` is the LITERAL
  form by record — it answers about the route it was NAMED, which is what lets a
  plugin build a state for an alias without being teleported off it — so the href
  for a forwarding route pointed at the source while the click landed on the
  target, and the URL plugin immediately rewrote the address bar.

  `router.buildPath` stays the `??` right-hand side: an unknown route answers
  `undefined` at the resolving door and THROWS there, and the adapters pin that
  throw. A router the plugin registry does not hold (a test double, a `Proxy`
  wrapper) keeps the literal path too.

  ⚠ **Visible with a URL plugin installed:** that plugin's `buildUrl` now also
  refuses a route's declared query name handed in `routeParams` (the channel guard
  [#1572](https://github.com/greydragon888/real-router/issues/1572), which the click has always refused), so such a `<Link>` renders no href
  rather than one its own click rejects. Pass it in `routeSearch`.

## 0.21.2

### Patch Changes

- Updated dependencies [[`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26)]:
  - @real-router/core@0.132.0
  - @real-router/sources@0.14.39

## 0.21.1

### Patch Changes

- Updated dependencies [[`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec)]:
  - @real-router/core@0.131.0
  - @real-router/sources@0.14.38

## 0.21.0

### Minor Changes

- [#2227](https://github.com/greydragon888/real-router/pull/2227) [`a0754b5`](https://github.com/greydragon888/real-router/commit/a0754b52e6803e6da1701832b3f71a6b5d1f341b) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll restoration keys a LOCATION, not a state's contents

  `scrollRestoration` built its storage key from the two param bags —
  `${state.name}:${canonicalJson({ ...state.params, ...state.search })}`. Two
  defects followed from that, and both are fixed by keying on `state.path`, the
  form core prints a location in.

  **One location had two keys.** `canonicalJson` is `JSON.stringify`, so the key
  depended on the TYPE of every value. The URL direction parses `?page=2` into the
  number `2` under the default `numberFormat: "auto"`, while an intent keeps the
  `"2"` the caller wrote. A user who reached `/docs?page=2` by clicking a
  `<Link>`, scrolled, and pressed F5 had the position saved under one key and read
  back under the other, so it restored to 0 — silently, because
  `loadStore()[key] ?? 0` cannot tell "nothing saved" from "saved under the other
  spelling".

  **A query twin erased its path slot.** `{ ...params, ...search }` let `search`
  win the spread, so `/items/1?id=9` and `/items/7?id=9` shared one bucket —
  core supports that shape deliberately (the `/items/:id?id` carve-out).

  ⚠ **The key format changes: positions already in `sessionStorage` are keyed
  under a form this release does not read.** There is no migration, and the key
  they sit under is the broken one — positions are already lost silently there.
  The first back-navigation after the upgrade lands at the top of the page, and
  the orphaned entries are overwritten as the user browses.

  ⚠ **Two states that share a URL now share a bucket.** A value that never reaches
  the URL — an undeclared param, a function, a `BigInt` — no longer separates
  them. For scroll restoration that is the definition of the same page, and it is
  the axis `history.scrollRestoration` keys on.

  **An unserializable param can no longer take scroll restoration offline.** The
  key is a string read, so `BigInt` and cyclic params cannot reach a serializer;
  the wrapper that caught them, skipped the capture and warned once is gone with
  the failure mode. The memoisation `WeakMap` is gone too — a property read is
  cheaper than the lookup that would guard it.

  Closes [#1923](https://github.com/greydragon888/real-router/issues/1923).

### Patch Changes

- [#2227](https://github.com/greydragon888/real-router/pull/2227) [`a0754b5`](https://github.com/greydragon888/real-router/commit/a0754b52e6803e6da1701832b3f71a6b5d1f341b) Thanks [@greydragon888](https://github.com/greydragon888)! - Three pieces of DOM-utility state now carry identity

  Each was state that outlives the thing it describes and is then read as if it
  still described it. The directory already carried the idea twice —
  `view-transitions.ts` has `scheduledVT` ([#781](https://github.com/greydragon888/real-router/issues/781)) and `scroll-restore.ts` has
  `scrollSettled` on the capture side ([#782](https://github.com/greydragon888/real-router/issues/782)); these are the places it was missing.

  **A stale scroll-restore loop could overwrite the current page.** The retry
  budget that resolves a late-mounting container was gated by `destroy()` alone,
  so nothing told loop _N_ that navigation _N+1_ had happened. With an unreachable
  target — a container that clamps short and keeps retrying — two loops ran
  concurrently and the older one wrote last: the moment the first container's
  layout grew, the PREVIOUS route's offset landed on the current page, permanently.
  With `behavior: "smooth"` the target-reached exit is disabled by design, so any
  two navigations within ten frames were a tug-of-war. Each restore now captures a
  token and retires when a newer one starts.

  **A second adapter bundle could remove the first's announcer element.** The
  ref-count and generation were module-scoped while the element they protect is
  found with `document.querySelector` — and a page running two adapter bundles,
  the micro-frontend case the ref-count exists for, does not share module scope.
  The second bundle took the `existing` branch, read its own generation (still 0,
  because only the create branch bumps it), passed the ownership guard, decremented
  its own count to zero and removed the live element: a silent screen reader for
  every sibling provider. Both counters now live on the DOM, which is the scope the
  element itself has.

  **A popstate with no transition mislabelled the next navigation.**
  `createDirectionTracker`'s flag was armed by any `popstate` on `globalThis` and
  cleared only by a `subscribeLeave`, so one the router never consumed —
  `history.back()` onto an entry resolving to the current state, or an entry pushed
  by a modal, a lightbox or an analytics shim — left it armed indefinitely and
  published `<html data-nav-direction="back">` on the next FORWARD navigation. The
  flag is now spent by the transition it belongs to, whether or not that transition
  reaches a leave phase: the tracker observes `TRANSITION_START` /
  `_SUCCESS` / `_ERROR` / `_CANCEL` through `getPluginApi`, the same door
  `@real-router/sources` uses, and a popstate arriving mid-transition is held for
  the replay the URL plugin defers it into.

  ⚠ **`createDirectionTracker` now requires a live `Router`** — it resolves the
  instance in core's internals registry. A `subscribeLeave`-shaped stand-in throws
  `Invalid router instance`. The utility is documented `unstable`, and no
  adapter's provider wires it; only direct callers are affected.

  Closes [#1924](https://github.com/greydragon888/real-router/issues/1924).

## 0.20.6

### Patch Changes

- Updated dependencies [[`abc5c11`](https://github.com/greydragon888/real-router/commit/abc5c11ca24cc9e445039593bbbfcc00c8f8a61b)]:
  - @real-router/route-utils@0.4.0
  - @real-router/sources@0.14.37

## 0.20.5

### Patch Changes

- Updated dependencies [[`be181b8`](https://github.com/greydragon888/real-router/commit/be181b876a28627aaac4d14f2ba3b4332f1623c8)]:
  - @real-router/core@0.130.0
  - @real-router/sources@0.14.36

## 0.20.4

### Patch Changes

- [#2216](https://github.com/greydragon888/real-router/pull/2216) [`6239b74`](https://github.com/greydragon888/real-router/commit/6239b74a483b31b093c2262d4e4e2b8de55de54c) Thanks [@greydragon888](https://github.com/greydragon888)! - `<RouteView>` flattens its slot tree without a spread

  `collectElements` flattened nested slot arrays by returning a fresh array per level and spreading it into the parent — `result.push(...normalizeChildren(child))`. The spread passes one argument per collected VNode, and V8 caps spread arguments by the stack remaining at the call, so a wide enough nested fragment threw `RangeError: Maximum call stack size exceeded` — a message that reads like infinite recursion rather than "too many children". The walk now accumulates into the caller's array, which also removes the intermediate array per nesting level on a path that runs on every `RouteView` render.

  Order and output are unchanged: the same markers, in the same slot order, and every non-marker entry still discarded.

  ⚠ **The `RangeError` is not why this changed.** A `<RouteView>` slot holds a handful of `<Match>` / `<Self>` / `<NotFound>` markers, so no real application approaches the width — measured here, the boundary sat between 400 000 and 500 000 VNodes in one nested array, and it drifted between runs because what gives out is stack, not a fixed argument limit. The reason is the per-level allocation; the overflow is simply the half a test can observe, and `route-view-slot-scale.stress.ts` pins it.

  This is the same shape `@real-router/core` removed from `getStaticPaths` ([#920](https://github.com/greydragon888/real-router/issues/920)), which carries a scale pin of its own. `react` and `preact` already write this walk as an accumulator, so the three adapters now agree.

  Closes [#2203](https://github.com/greydragon888/real-router/issues/2203).

- [`85ca007`](https://github.com/greydragon888/real-router/commit/85ca00758fe9507a8621825d30f678173263c662) Thanks [@greydragon888](https://github.com/greydragon888)! - `collectElements` reads the caller's `type` once

  The accumulator introduced in [#2203](https://github.com/greydragon888/real-router/issues/2203) asked the caller's VNode for `type` twice — once against `MARKER_TYPES` and once against `Fragment`. That is the [#2085](https://github.com/greydragon888/real-router/issues/2085) class: a caller-owned slot read more than once, where an accessor-backed or Proxy VNode can answer differently on the second read. The old shape read twice too, but from an element of an array core had built itself, so the slot was core's own.

  The read is hoisted into a local. Behaviour is unchanged; `read-count-authority` in core derives that site set across every package and no longer lists this one.

## 0.20.3

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0
  - @real-router/sources@0.14.35

## 0.20.2

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0
  - @real-router/sources@0.14.34

## 0.20.1

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0
  - @real-router/sources@0.14.33

## 0.20.0

### Minor Changes

- [#2191](https://github.com/greydragon888/real-router/pull/2191) [`d347e0b`](https://github.com/greydragon888/real-router/commit/d347e0bb0c2997bfdf75ae45d87473089699e614) Thanks [@greydragon888](https://github.com/greydragon888)! - `v-link` honours the anchor's `target`, and `<Link target>` defers for every value but `_self` ([#1834](https://github.com/greydragon888/real-router/issues/1834))

  The `v-link` directive had **no** `target` check at all: on
  `<a href="/report" target="_blank" v-link="...">` it called `preventDefault()`
  and navigated in-app on every value, measured — the new tab never opened. The
  directive form is where this matters most, because it attaches to an anchor the
  consumer authored themselves. It now applies the same rule as `<Link>`, on
  click **and** on <kbd>Enter</kbd>.

  `<Link>` rendered `target` correctly but compared `=== "_blank"` exactly, so
  `_top`, `_parent`, `_unfencedTop`, a named frame and even `_BLANK` were all
  intercepted. That compare is replaced by a shared `targetsAnotherContext()`
  predicate: unset, `""` and `_self` are the router's, every other value is the
  browser's — the same line React Router's `shouldProcessLinkClick` and TanStack
  Router's `handleClick` draw. An app in an iframe can now break out with
  `<Link target="_top">`.

  The `v-link` rule is anchor-only: a `<button v-link target="_blank">` or
  `<div v-link target="_blank">` still navigates in-app, because the browser would
  do nothing with the attribute there.

  The `use:link` / `v-link` narrowing is by `tagName`, not `instanceof
HTMLAnchorElement`: the constructor belongs to the realm the bundle loaded in,
  so an anchor built by an iframe's `contentDocument` or by a micro-frontend
  failed the check and had its `target="_blank"` click intercepted anyway. Same
  doctrine `applyLinkA11y` already followed for the same reason.

  ⚠ Behaviour change beyond the reported bug, and it is wider than the reported
  value. The split is by SPELLING, not by where the value resolves, so three
  spellings that name the current context anyway are now handed to the browser:
  `_parent` and `_top` fall back to `_self` in a document with no ancestor, and
  `_SELF` matches `_self` ASCII-case-insensitively. On an ordinary top-level page
  `<Link target="_top">` therefore reaches the same destination by a **full page
  load** rather than by an in-app transition. Resolving those properly means
  reproducing frame ancestry and keyword folding in the router; both reference
  routers decline, and the cost is a page load rather than a wrong destination.

  ⚠ `download` is unchanged and still not consulted; `<Link download>` performs a
  route transition. That is a policy question rather than a parity gap (neither
  router checks it either) and is tracked separately
  ([#2190](https://github.com/greydragon888/real-router/issues/2190)).

## 0.19.52

### Patch Changes

- [#2186](https://github.com/greydragon888/real-router/pull/2186) [`c3b5662`](https://github.com/greydragon888/real-router/commit/c3b566254822f5ac3e18c5e82734aea563947272) Thanks [@greydragon888](https://github.com/greydragon888)! - The link sleeve DEFINES the fragment option instead of assigning it ([#2141](https://github.com/greydragon888/real-router/issues/2141))

  `navigateWithHash` spreads the caller's extra options and then writes the
  fragment slot into the result, which has no own key for it — so a plain
  assignment walked the prototype. An ambient accessor an application or a polyfill
  put on `Object.prototype` took the value and the navigation ran without the
  fragment it was asked for; a getter-only one made the call throw. It goes through
  `putField` now.

  ⚠ `shared/dom-utils` feeds six packages — five by symlink and Angular by a
  git-tracked copy the sync script regenerates — so one unguarded write here
  multiplied by six. The dir's authority scan classifies COMPUTED-key writes only,
  which is why a literal slot like this one sat outside it.

- Updated dependencies [[`c3b5662`](https://github.com/greydragon888/real-router/commit/c3b566254822f5ac3e18c5e82734aea563947272), [`c3b5662`](https://github.com/greydragon888/real-router/commit/c3b566254822f5ac3e18c5e82734aea563947272)]:
  - @real-router/core@0.126.12

## 0.19.51

### Patch Changes

- [#2152](https://github.com/greydragon888/real-router/pull/2152) [`4ff995b`](https://github.com/greydragon888/real-router/commit/4ff995ba058f794aa5ea3dff2680c41d64a65e85) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop dead type re-exports from the shared dom-utils barrel ([#2150](https://github.com/greydragon888/real-router/issues/2150))

  Internal refactor with no published API change: `shared/dom-utils/index.ts`
  re-exported `ResolvedLinkTarget`, `ScrollRestorationMode`, `DirectionTracker`
  and `ViewTransitions`, which every consumer already imports from the module
  that declares them.

- Updated dependencies [[`4ff995b`](https://github.com/greydragon888/real-router/commit/4ff995ba058f794aa5ea3dff2680c41d64a65e85)]:
  - @real-router/core@0.126.6

## 0.19.50

### Patch Changes

- [#2109](https://github.com/greydragon888/real-router/pull/2109) [`44c6acb`](https://github.com/greydragon888/real-router/commit/44c6acb62c7f83002f47c561486815b875760a4a) Thanks [@greydragon888](https://github.com/greydragon888)! - `shallowEqual` decides membership from the list it counted ([#2064](https://github.com/greydragon888/real-router/issues/2064))

  Two prop bags with **disjoint** own-enumerable surfaces no longer compare equal,
  so the memoised `<Link>` re-renders instead of keeping the previous href and
  active class.

  The comparator counted own **enumerable** keys with `Object.keys` and then
  decided membership with `Object.prototype.hasOwnProperty`, which answers `true`
  for a key that is own but **not enumerable** — and, on a `Proxy`, for a key
  `ownKeys` never listed at all. The two predicates disagree on exactly the keys
  the count refuses to see. Membership now comes from the second key list, which
  the count already built and threw away.

  Measured, with the controls that make it a measurement:

  ```
  shallowEqual({a:"1"}, conceal({b:"2"}, {a:"1"}))   was true   → false
  shallowEqual({a:"1"}, proxyVouchingFor("a"))      was true   → false
  shallowEqual({a:"1"}, {a:"1"})                    true       → true
  shallowEqual({a:"1"}, {b:"2"})                    false      → false
  ```

  Reachability is narrow — an application has to hand `<Link routeParams>` a bag
  with a concealed or Proxy-vouched key — but the Proxy half is not hypothetical:
  Svelte 5's `$props()` reports own-ness for a key only its prototype has, on
  every render ([#1853](https://github.com/greydragon888/real-router/issues/1853)).

  The predicate family was re-measured on this site rather than inherited:
  `key in next`, `Object.hasOwn` and `propertyIsEnumerable` each leave at least
  one of the new cells red. Same shape core took for `recordsShallowEqual` in
  [#1815](https://github.com/greydragon888/real-router/issues/1815).

## 0.19.49

### Patch Changes

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0
  - @real-router/sources@0.14.30

## 0.19.48

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0
  - @real-router/sources@0.14.29

## 0.19.47

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0
  - @real-router/sources@0.14.28

## 0.19.46

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0
  - @real-router/sources@0.14.27

## 0.19.45

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0
  - @real-router/sources@0.14.26

## 0.19.44

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0
  - @real-router/sources@0.14.25

## 0.19.43

### Patch Changes

- [#2076](https://github.com/greydragon888/real-router/pull/2076) [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2) Thanks [@greydragon888](https://github.com/greydragon888)! - The scroll store reads a captured `Object.create` ([#2072](https://github.com/greydragon888/real-router/issues/2072))

  The scroll-position store and the canonical replacer build prototype-less records
  so a scroll key named after an `Object.prototype` member cannot collide with the
  chain. Both were built through the live `Object.create`; they now read a
  module-load capture ([#2072](https://github.com/greydragon888/real-router/issues/2072)).

  ⚠ Capture narrows the window from "any time after boot" to "before this module
  loads"; a shim evaluated ahead of the router still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)). It is robustness
  against polyfills, instrumentation, extensions and test doubles, not a security
  boundary.

- Updated dependencies [[`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2)]:
  - @real-router/core@0.120.1
  - @real-router/sources@0.14.24
  - @real-router/route-utils@0.3.1

## 0.19.42

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0
  - @real-router/sources@0.14.23

## 0.19.41

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0
  - @real-router/sources@0.14.22

## 0.19.40

> ⚠ **Never published** — there is no `0.19.40` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.19.41**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0
  - @real-router/sources@0.14.21

## 0.19.39

### Patch Changes

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0
  - @real-router/sources@0.14.20

## 0.19.38

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0
  - @real-router/sources@0.14.19

## 0.19.37

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0
  - @real-router/sources@0.14.18

## 0.19.36

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0
  - @real-router/sources@0.14.17

## 0.19.35

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0
  - @real-router/sources@0.14.16

## 0.19.34

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0
  - @real-router/sources@0.14.15

## 0.19.33

### Patch Changes

- [#2029](https://github.com/greydragon888/real-router/pull/2029) [`44939ea`](https://github.com/greydragon888/real-router/commit/44939eac3007454e3b1b681a6eb2888a107b8fc0) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link hash>` keeps the query it was told was unchanged ([#1925](https://github.com/greydragon888/real-router/issues/1925))

  Clicking a `<Link hash="…">` that points at the location you are already on no
  longer clears the query string.

  The helper asks the router "is this the same location?" and, when the answer is
  yes and only the fragment differs, adds `force: true` and `hashChange: true` so
  core's `SAME_STATES` check does not reject the transition. It then navigated
  with the caller's bare `routeSearch` — `undefined` for a link with no
  `routeSearch` prop, which means "no query" rather than "unchanged". From
  `/docs?tab=api` such a link landed on `/docs`, and every subscriber was told the
  transition was a hash change.

  ```jsx
  // on /docs?tab=api
  <Link routeName="docs" hash="install">
    Install
  </Link>
  // state.path before: /docs         — query gone, announced as a hash change
  // state.path now:    /docs?tab=api — the fragment rides in
  //                                    state.context.url.hash, as always
  ```

  The query the predicate is asked about and the query the navigation carries are
  now one named value, so they cannot drift apart.

  Unchanged: a link naming a **different** query is a different location, so the
  bypass does not arm and that query is the one that navigates; a link with no
  hash makes no claim of sameness and still means the location it names; and an
  explicit `routeSearch={{}}` still clears the query.

## 0.19.32

### Patch Changes

- [#2019](https://github.com/greydragon888/real-router/pull/2019) [`9fef6b5`](https://github.com/greydragon888/real-router/commit/9fef6b57debdf4f59e154c6a59d45c7ced230a6b) Thanks [@greydragon888](https://github.com/greydragon888)! - `useRouteEnter` docs: `transition.redirected` never fires ([#1983](https://github.com/greydragon888/real-router/issues/1983))

  The published JSDoc example branched on `route.transition.redirected` to show a
  "redirected from …" toast. `@real-router/core` never sets that field — it only
  ever carries what a caller passed as `{ redirected: true }` — so the branch is
  silently dead for a `forwardTo` redirect and for a guard that navigates
  elsewhere.

  Rewritten on `transition.from`, with the trap named. No check is needed on it
  inside this hook — the gate skips a mount that has no origin, so the handler
  never runs without one. (`from` itself IS absent on the first commit from
  `start()`; that is exactly the mount the gate skips.)

- Updated dependencies [[`9fef6b5`](https://github.com/greydragon888/real-router/commit/9fef6b57debdf4f59e154c6a59d45c7ced230a6b), [`9fef6b5`](https://github.com/greydragon888/real-router/commit/9fef6b57debdf4f59e154c6a59d45c7ced230a6b)]:
  - @real-router/core@0.111.2

## 0.19.31

### Patch Changes

- [#2013](https://github.com/greydragon888/real-router/pull/2013) [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll restoration survives a committed state with no `transition` ([#1976](https://github.com/greydragon888/real-router/issues/1976))

  Core's commit door commits a foreign State's **absent** `transition` rather than
  fabricating one ([#1792](https://github.com/greydragon888/real-router/issues/1792)), so the `router.subscribe` callback can be handed a
  committed state without the field. Both flat reads in `scroll-restore` threw
  there; absent now falls through to the plugin arm, the answer a state carrying
  no meta got before.

- [#2013](https://github.com/greydragon888/real-router/pull/2013) [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6) Thanks [@greydragon888](https://github.com/greydragon888)! - `useRouteExit` docs: `nextRoute.transition` is not a preview of the upcoming navigation ([#1976](https://github.com/greydragon888/real-router/issues/1976))

  The published JSDoc example read `transition.segments.deactivated` and `transition.redirected` off `nextRoute`. `nextRoute` is the PENDING
  target, and transition metadata is written at the COMMIT — before
  `@real-router/core` [#1976](https://github.com/greydragon888/real-router/issues/1976) the field was absent there and the example THREW;
  since [#1976](https://github.com/greydragon888/real-router/issues/1976) it carries the neutral default, so the example silently never fires.

  Replaced with a subtree test over `route.name` / `nextRoute.name`, plus a note
  pointing at the surfaces where the metadata is real. Docs only.

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6), [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/sources@0.14.14
  - @real-router/core@0.111.0

## 0.19.30

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0
  - @real-router/sources@0.14.13

## 0.19.29

### Patch Changes

- [#1995](https://github.com/greydragon888/real-router/pull/1995) [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195) Thanks [@greydragon888](https://github.com/greydragon888)! - Deciding intrinsics in the shared sources are captured at module load ([#1971](https://github.com/greydragon888/real-router/issues/1971))

  This package bundles `shared/dom-utils`, whose reads of
  `Object.keys` / `hasOwn` / `entries` / `values` / `getPrototypeOf` went to the
  live global and can be re-pointed after boot. They are now read once at module
  load, the doctrine `guards.ts` states for core and the sweep in [#1971](https://github.com/greydragon888/real-router/issues/1971) extended
  to the shared half.

  The reads decide what is on an object the module did not build, so a re-pointed
  intrinsic changes a verdict rather than a value.

  ⚠ **What capture does NOT buy**, stated because the doctrine states it: it
  narrows the window from "any time after boot" to "before the module loads". A
  shim evaluated ahead of the module still wins ([#1798](https://github.com/greydragon888/real-router/issues/1798)).
  This is robustness against polyfills, RUM/APM instrumentation, browser extensions
  and test doubles — not a security boundary, since re-pointing `Object.keys`
  already requires script execution.

  No behaviour change in a healthy environment: an intrinsic nobody touched answers
  the same either way.

- Updated dependencies [[`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195), [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195)]:
  - @real-router/core@0.109.2
  - @real-router/sources@0.14.12

## 0.19.28

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0
  - @real-router/sources@0.14.11

## 0.19.27

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0
  - @real-router/sources@0.14.10

## 0.19.26

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0
  - @real-router/sources@0.14.9

## 0.19.25

> ⚠ **Never published** — there is no `0.19.25` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.19.26**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0
  - @real-router/sources@0.14.8

## 0.19.24

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0
  - @real-router/sources@0.14.7

## 0.19.23

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0
  - @real-router/sources@0.14.6

## 0.19.22

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0
  - @real-router/sources@0.14.5

## 0.19.21

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0
  - @real-router/sources@0.14.4

## 0.19.20

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0
  - @real-router/sources@0.14.3

## 0.19.19

### Patch Changes

- [#1905](https://github.com/greydragon888/real-router/pull/1905) [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll restoration keeps its per-mount cache in a prototype-less record ([#1852](https://github.com/greydragon888/real-router/issues/1852))

  `createScrollRestoration`'s cache is keyed by `${route}:${json}`, a name the
  page never chose, and it was both READ (the skip-same-value check) and WRITTEN
  through a plain object — so both consulted `Object.prototype` under that name.
  Structurally the same class as core's channel bags; practically the hardest to
  reach, because the key always carries a colon and therefore cannot collide with
  any of `Object.prototype`'s twelve members. That is a REACHABILITY argument, and
  this repository has recorded twice that such arguments were wrong.

  Closed with `Object.create(null)` rather than core's `putField`, and the split
  is the point: core pays for the guarantee with a guarded write because its bags
  are read on every render, while this is a small cache read a few times per
  navigation, where the prototype-less form costs nothing measurable and needs no
  primitive imported.

  Part of [#1901](https://github.com/greydragon888/real-router/issues/1901).

- Updated dependencies [[`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855), [`ee5c63c`](https://github.com/greydragon888/real-router/commit/ee5c63c9901b9c9543af07843871c349567bb855)]:
  - @real-router/core@0.100.0
  - @real-router/sources@0.14.2

## 0.19.18

### Patch Changes

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966), [`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/sources@0.14.1
  - @real-router/core@0.99.0

## 0.19.17

### Patch Changes

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/sources@0.14.0
  - @real-router/core@0.98.0

## 0.19.16

### Patch Changes

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0
  - @real-router/sources@0.13.15

## 0.19.15

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0
  - @real-router/sources@0.13.14

## 0.19.14

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0
  - @real-router/sources@0.13.13

## 0.19.13

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0
  - @real-router/sources@0.13.12

## 0.19.12

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0
  - @real-router/sources@0.13.11

## 0.19.11

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0
  - @real-router/sources@0.13.10

## 0.19.10

### Patch Changes

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0
  - @real-router/sources@0.13.9

## 0.19.9

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0
  - @real-router/sources@0.13.8

## 0.19.8

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0
  - @real-router/sources@0.13.7

## 0.19.7

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0
  - @real-router/sources@0.13.6

## 0.19.6

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0
  - @real-router/sources@0.13.5

## 0.19.5

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0
  - @real-router/sources@0.13.4

## 0.19.4

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0
  - @real-router/sources@0.13.3

## 0.19.3

### Patch Changes

- Updated dependencies [[`f8ae8a6`](https://github.com/greydragon888/real-router/commit/f8ae8a6b34e587180dcdcfb0a21c5387309325f5)]:
  - @real-router/core@0.84.0
  - @real-router/sources@0.13.2

## 0.19.2

### Patch Changes

- Updated dependencies [[`585f435`](https://github.com/greydragon888/real-router/commit/585f4358d1beec9dccae8688d3878f5d589fad89)]:
  - @real-router/core@0.83.0
  - @real-router/sources@0.13.1

## 0.19.1

### Patch Changes

- [#1602](https://github.com/greydragon888/real-router/pull/1602) [`971630b`](https://github.com/greydragon888/real-router/commit/971630bc1d02f13cf2254205fb44f5c85fa7c576) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: `<Link hash>` no longer swallows hash-only navigation when the query is written as a string ([#1555](https://github.com/greydragon888/real-router/issues/1555))

  The same-route hash bypass in `navigateWithHash` decided "is this the link I am
  already on?" with its own `Object.is`-per-key comparison. The URL direction parses
  `?page=2` into the **number** `2`, while a `<Link routeSearch={{ page: "2" }}>`
  prop carries the string the consumer wrote — so the two never matched, the bypass
  did not fire, core rejected the click as `SAME_STATES`, and the fragment never
  changed. The link looked dead.

  The question now goes to `router.isActiveRoute`, which owns it: it carries the
  channel rule (RFC-4 M2) and the provenance-tolerant value comparison ([#1554](https://github.com/greydragon888/real-router/issues/1554)), so
  the two spellings of the same location compare equal because they print the same
  URL.

  No API change. The bypass still refuses to fire for a different route, a different
  path param or a genuinely different query value — `force: true` must never smuggle
  a real navigation through as a hash change.

## 0.19.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Adapt to the RFC-4 M2 params/search slot-shift ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  The `v-link` directive and the shared `navigateWithHash` / scroll-spy DOM helpers
  pass the query channel at navigate position 3 and options at position 4, matching
  core's new `navigate(name, params, search, opts)` signature.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link routeSearch>` query channel — RFC-4 M2 ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `<Link>` gains a `routeSearch?: SearchParams` prop — the path/query split's
  view-layer channel, parallel to `routeParams`. It feeds the URL query on click
  and `href`, and (with `ignoreQueryParams={false}`) the active-state check. The
  internal `useIsActiveRoute` composable gains a matching `search` argument at
  position 3 (`options` shifts to 4).

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link :to="NavigationTarget">` descriptor prop — RFC-4 M2 B2 ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `<Link>` gains a `:to="{ name, params?, search? }"` descriptor form, mutually
  exclusive with the channel props (`routeName`/`routeParams`/`routeSearch`). Vue's
  `defineComponent` props preclude a strict never-union, so the exclusion is a
  runtime contract via the shared `resolveLinkTarget` helper (`to` wins, dev-warn
  on conflict). `routeName` is now optional (was required). `routeOptions`/`hash`
  stay separate under both forms.

### Patch Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll-spy no longer drops the query string while you scroll

  The spy moves the hash by re-navigating to the SAME route, and it handed only
  the path bag: `navigate(state.name, state.params, undefined, opts)`. Slot 3 is
  the query channel since RFC-4 M2 ([#1548](https://github.com/greydragon888/real-router/issues/1548)), so a reader merely SCROLLING a page at
  `/docs?tab=api` had the URL silently rewritten to `/docs` — the query gone,
  without any interaction that asked for it. It now passes `state.search`, the
  query the user is already looking at.

  Fixed once in `shared/dom-utils/scroll-spy.ts`, so all six adapters get it.

- Updated dependencies [[`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507)]:
  - @real-router/core@0.82.0
  - @real-router/sources@0.13.0

## 0.18.4

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0
  - @real-router/sources@0.12.4

## 0.18.3

### Patch Changes

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0
  - @real-router/sources@0.12.3

## 0.18.2

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0
  - @real-router/sources@0.12.2

## 0.18.1

### Patch Changes

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0
  - @real-router/route-utils@0.3.0
  - @real-router/sources@0.12.1

## 0.18.0

### Minor Changes

- [#1511](https://github.com/greydragon888/real-router/pull/1511) [`203ffb1`](https://github.com/greydragon888/real-router/commit/203ffb18ea1cf059068d44b01bd410dca8544d9a) Thanks [@greydragon888](https://github.com/greydragon888)! - Align duplicate `<RouteView.NotFound>` to first-wins, matching `<RouteView.Match>` / `<RouteView.Self>` and the React/Preact/Solid adapters ([#1220](https://github.com/greydragon888/real-router/issues/1220)). Previously, when multiple `<RouteView.NotFound>` siblings were declared in one `RouteView`, the **last** one rendered (`appendFallback` picked `.at(-1)`); now `recordFallback` stores the **first** NotFound VNode (`slots.notFoundVNode ??= child`) and it renders. Prefer a single `<RouteView.NotFound>` per `RouteView`.

  Closes [#1439](https://github.com/greydragon888/real-router/issues/1439).

## 0.17.3

### Patch Changes

- [#1506](https://github.com/greydragon888/real-router/pull/1506) [`fb55d10`](https://github.com/greydragon888/real-router/commit/fb55d10215a73eff485fa29f4ea6b776b2fcd12c) Thanks [@greydragon888](https://github.com/greydragon888)! - Internalize the route-enter/exit window guards: `useRouteEnter`/`useRouteExit` (`injectRouteEnter`/`injectRouteExit`) now delegate to the shared `createRouteEnterGate` / `guardLeaveListener` primitives from `@real-router/sources` ([#1435](https://github.com/greydragon888/real-router/issues/1435)). Behavior-neutral — the public hook signatures are unchanged. Also corrects the exit-hook JSDoc: a rejected handler Promise surfaces the original error + `TRANSITION_ERROR`, not `TRANSITION_CANCELLED`.

- Updated dependencies [[`fb55d10`](https://github.com/greydragon888/real-router/commit/fb55d10215a73eff485fa29f4ea6b776b2fcd12c)]:
  - @real-router/sources@0.12.0

## 0.17.2

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0
  - @real-router/sources@0.11.5

## 0.17.1

### Patch Changes

- [#1495](https://github.com/greydragon888/real-router/pull/1495) [`9124e50`](https://github.com/greydragon888/real-router/commit/9124e50bdebb9a1755f887344d16f2c87cdcccb6) Thanks [@greydragon888](https://github.com/greydragon888)! - Refactor internal `buildHref` DOM helper to a positional hash argument ([#1442](https://github.com/greydragon888/real-router/issues/1442))

  `buildHref(router, name, params, hash?)` now takes the hash fragment positionally instead of wrapping it in an options object, mirroring the existing `navigateWithHash(router, name, params, hash)` signature and removing the `props.hash === undefined ? undefined : { hash }` boilerplate at the `<Link>` call site. Internal-only helper (not a public export) — no public API surface or runtime behavior change; rendered hrefs are identical.

- Updated dependencies [[`996a6da`](https://github.com/greydragon888/real-router/commit/996a6daf9a7092ea1b9878d245d663cbac8f265e)]:
  - @real-router/sources@0.11.4

## 0.17.0

### Minor Changes

- [#1492](https://github.com/greydragon888/real-router/pull/1492) [`983ef1d`](https://github.com/greydragon888/real-router/commit/983ef1d8b41f18040da91f43d8767875a358f8e5) Thanks [@greydragon888](https://github.com/greydragon888)! - Dev-only validation for `<HttpStatusCode>` invalid codes ([#1441](https://github.com/greydragon888/real-router/issues/1441))

  `<HttpStatusCode :code="N">` now logs a `console.error` in development when `code` is not an integer in `[100, 999]` — Node's `res.end()` rejects such values with "Invalid status code", so the warning surfaces the bad value at the source rather than at the response boundary. The value is still written to the sink (informational, not a block); the check is stripped from production via the `process.env.NODE_ENV` guard. Ports the validation that previously existed only in preact.

## 0.16.18

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0
  - @real-router/sources@0.11.2

## 0.16.17

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0
  - @real-router/sources@0.11.1

## 0.16.16

### Patch Changes

- [#1424](https://github.com/greydragon888/real-router/pull/1424) [`de242f5`](https://github.com/greydragon888/real-router/commit/de242f5b0178a574c0d3edc8cb29769931bc3f85) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(vue): gate `useRouteEnter` / `useRouteExit` on `<KeepAlive>` deactivation ([#1221](https://github.com/greydragon888/real-router/issues/1221))

  Under Vue's native `<KeepAlive>` a component is deactivated (not unmounted) when
  navigated away from, and its effect scope stays alive. Neither `useRouteEnter` (a
  `watch(route)`) nor `useRouteExit` (a `subscribeLeave`) gated on
  activated/deactivated state, so a sleeping page's handlers kept running on
  unrelated app navigations — a kept-alive page's analytics fired on foreign navs,
  and worst, a sleeping page's **async** (Promise-returning) exit handler was
  spliced into every navigation's leave cycle and blocked the whole app. Both
  composables now track `onActivated` / `onDeactivated` (which only fire under
  KeepAlive — inert otherwise) and skip the handler while deactivated. A deactivated
  page fires neither enter nor exit; waking a kept-alive page does NOT re-fire enter
  (it was never unmounted, so reactivation is not a mount — use Vue's native
  `onActivated` for a "re-run on show" hook).

- [#1424](https://github.com/greydragon888/real-router/pull/1424) [`de242f5`](https://github.com/greydragon888/real-router/commit/de242f5b0178a574c0d3edc8cb29769931bc3f85) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(vue): wire `<Link>` to the shared active-name selector fast path ([#1416](https://github.com/greydragon888/real-router/issues/1416))

  `<Link>` built a per-link `createActiveRouteSource` for every link — the [#1250](https://github.com/greydragon888/real-router/issues/1250)
  fast path landed only in the never-called `useIsActiveRoute` composable, so vue
  was the one adapter where K default-options links held K `router.subscribe`
  handles (a ~10k-link page hit the emitter's listener cap). The shared
  `createActiveSource` fast/slow builder (promoted to `@real-router/sources`, where
  it is now shared with the angular directives too) backs BOTH `<Link>`'s reactive
  `watch` and `useIsActiveRoute`, so a default-options link resolves active state
  through ONE per-router `createActiveNameSelector` subscription. Single source of truth for the fast/slow
  decision, so the two callers can no longer drift (the drift that caused [#1416](https://github.com/greydragon888/real-router/issues/1416)).
  Also adds the missing `routeName !== ""` guard the composable's copy lacked
  (empty name stays on the slow path). A paramless `<Link>` to a param route is now
  name-only active while a param instance is active — aligning vue with the react /
  preact / solid / svelte / angular adapters.

- [#1424](https://github.com/greydragon888/real-router/pull/1424) [`de242f5`](https://github.com/greydragon888/real-router/commit/de242f5b0178a574c0d3edc8cb29769931bc3f85) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(vue): isolate a throwing `<Link>` @click handler from navigation ([#1352](https://github.com/greydragon888/real-router/issues/1352))

  `<Link>` invoked the user's `@click` handler(s) with no exception isolation and
  before its own `preventDefault` + navigate, so a throwing handler propagated out
  of `handleClick` and the navigation never ran — a throwing `onClick` silently
  prevented the Link from navigating, and in the array form (Vue's compiled
  multi-handler / `v-on` merge) it also aborted the remaining sibling handlers.
  Each user handler now runs through `invokeUserOnClick` (try/catch →
  `console.error` + continue), matching native `<a>` (logs a throwing click
  listener, still performs the default action) and the codebase's adapter-callback
  isolation norm. The handler's own `preventDefault()` still blocks navigation (it
  runs before any throw), so the `defaultPrevented` contract is unchanged.

- Updated dependencies [[`de242f5`](https://github.com/greydragon888/real-router/commit/de242f5b0178a574c0d3edc8cb29769931bc3f85)]:
  - @real-router/sources@0.11.0

## 0.16.15

### Patch Changes

- [#1393](https://github.com/greydragon888/real-router/pull/1393) [`ea2d08a`](https://github.com/greydragon888/real-router/commit/ea2d08ae04f527d2e544a09e599aa65d7221b835) Thanks [@greydragon888](https://github.com/greydragon888)! - Strictly-decoded `<Link hash>` fragment ([#1211](https://github.com/greydragon888/real-router/issues/1211)) — the copy-from-`location.hash` tolerance (E.1) is removed

  `encodeFragmentInline` (the `<Link hash>` fallback-path encoder, used when no URL plugin is present) previously probed for a percent escape and decode+re-encoded it (audit E.1 — "realistic consumers paste hashes out of `location.hash`"). It is now the trivial `encodeURI(s).replace(/#/g, "%23")` — byte-identical to the plugin layer's `encodeHashFragment`, obeying one strict contract. `<Link hash="a%20b">` renders `#a%2520b` (the literal fragment `a%20b`), not `#a%20b`. **Breaking** for consumers who passed raw, percent-encoded `location.hash` — pass a decoded fragment (`hash="a b"`). Part of the wave-2 hash cluster FORM axis.

## 0.16.14

### Patch Changes

- [#1384](https://github.com/greydragon888/real-router/pull/1384) [`7e7610e`](https://github.com/greydragon888/real-router/commit/7e7610e887e14073afae600fdd05088107876fa2) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix two `shared/dom-utils` regressions that ship into this adapter ([#1216](https://github.com/greydragon888/real-router/issues/1216), [#1217](https://github.com/greydragon888/real-router/issues/1217))

  - **[#1216](https://github.com/greydragon888/real-router/issues/1216) (scroll-spy):** the container-scoped `MutationObserver` cannot observe its own container's removal (a mutation of the container's parent), so a remounted scroll container was never re-observed. The router-subscribe callback now re-resolves + re-observes on navigation when the tracked container has detached — navigation is exactly when route-tied containers mount/die. Preserves the [#780](https://github.com/greydragon888/real-router/issues/780) container-scoped observation.
  - **[#1217](https://github.com/greydragon888/real-router/issues/1217) (route-announcer):** the shared `aria-live` element + ref-count were not scoped to a generation, so after a host wiped the element without calling `destroy()`, a stale instance's `destroy()` removed the newly-created element (deleted by selector) and drove the ref-count negative. A generation token now gates each instance's teardown, and removal uses the captured element ref.

## 0.16.13

### Patch Changes

- Updated dependencies [[`2e5bb3d`](https://github.com/greydragon888/real-router/commit/2e5bb3d6e26524745fd1539b56b64ed708a23910)]:
  - @real-router/core@0.74.0
  - @real-router/sources@0.10.13

## 0.16.12

### Patch Changes

- Updated dependencies [[`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab), [`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab)]:
  - @real-router/core@0.73.0
  - @real-router/sources@0.10.12

## 0.16.11

### Patch Changes

- Updated dependencies [[`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33)]:
  - @real-router/core@0.72.0
  - @real-router/sources@0.10.11

## 0.16.10

### Patch Changes

- Updated dependencies [[`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2), [`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2)]:
  - @real-router/core@0.71.0
  - @real-router/sources@0.10.10

## 0.16.9

### Patch Changes

- Updated dependencies [[`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da), [`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da)]:
  - @real-router/core@0.70.0
  - @real-router/sources@0.10.9

## 0.16.8

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/core@0.69.0
  - @real-router/sources@0.10.8
  - @real-router/route-utils@0.2.7

## 0.16.7

### Patch Changes

- Updated dependencies [[`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730)]:
  - @real-router/core@0.68.0
  - @real-router/sources@0.10.7

## 0.16.6

### Patch Changes

- Updated dependencies [[`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3)]:
  - @real-router/core@0.67.0
  - @real-router/sources@0.10.6

## 0.16.5

### Patch Changes

- Updated dependencies [[`e07838f`](https://github.com/greydragon888/real-router/commit/e07838f7ad20e5bb3352735bb11f260f686d7c22)]:
  - @real-router/core@0.66.0
  - @real-router/sources@0.10.5

## 0.16.4

### Patch Changes

- Updated dependencies [[`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47)]:
  - @real-router/core@0.65.0
  - @real-router/sources@0.10.4

## 0.16.3

### Patch Changes

- Updated dependencies [[`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8), [`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8)]:
  - @real-router/core@0.64.0
  - @real-router/sources@0.10.3

## 0.16.2

### Patch Changes

- [#1257](https://github.com/greydragon888/real-router/pull/1257) [`0bcc3e0`](https://github.com/greydragon888/real-router/commit/0bcc3e05e92df549d9bc03764866d670f9f1b274) Thanks [@greydragon888](https://github.com/greydragon888)! - Adopt the `createActiveNameSelector` fast path for `<Link>` active state ([#1250](https://github.com/greydragon888/real-router/issues/1250))

  - `useIsActiveRoute` resolves default-options active state (no custom params, non-strict, `ignoreQueryParams`, no `hash`) through the per-router shared `createActiveNameSelector` — one `router.subscribe` for any number of distinct-`routeName` links — instead of a per-instance `createActiveRouteSource` (a `BaseSource` + its own subscription each). Fewer subscriptions ⇒ lower mount cost and less retained heap, with per-nav active-state notifications unchanged (the selector keeps its `areRoutesRelated` pre-filter + only-changed diff). Direct port of the svelte ([#1101](https://github.com/greydragon888/real-router/issues/1101)) / angular ([#1104](https://github.com/greydragon888/real-router/issues/1104)) / react ([#1248](https://github.com/greydragon888/real-router/issues/1248)) / preact ([#1249](https://github.com/greydragon888/real-router/issues/1249)) fast paths. `useRefFromSource` is narrowed to the `subscribe` + `getSnapshot` methods it actually consumes, so the fast path can bridge a two-method selector wrapper without a dead `destroy`. The full argument surface (custom params, strict, `ignoreQueryParams: false`, hash) still uses `createActiveRouteSource`.

## 0.16.1

### Patch Changes

- Updated dependencies [[`25d6fd8`](https://github.com/greydragon888/real-router/commit/25d6fd856c68d8d75cecd14815972415480a7677)]:
  - @real-router/core@0.63.0
  - @real-router/sources@0.10.2

## 0.16.0

### Minor Changes

- [#1086](https://github.com/greydragon888/real-router/pull/1086) [`f0d9c7a`](https://github.com/greydragon888/real-router/commit/f0d9c7a23a30a8a6e0f4f080b7901c735a4a9072) Thanks [@greydragon888](https://github.com/greydragon888)! - Expose announcer options on `RouterProvider`'s `announceNavigation` prop ([#1065](https://github.com/greydragon888/real-router/issues/1065))

  `announceNavigation` now accepts `boolean | RouteAnnouncerOptions`. Pass an
  object — `{ prefix?, getAnnouncementText? }` — to customize the screen-reader
  announcement text; the callback falls back to the default `h1 → title →
route-name` chain when it returns an empty string or throws. `true` keeps the
  previous default behavior, so the change is fully backward compatible. Mirrors
  the same addition on `@real-router/react` and `@real-router/preact`.

  ```ts
  h(
    RouterProvider,
    {
      router,
      announceNavigation: {
        getAnnouncementText: (route) => `Now on ${route.name}`,
      },
    },
    { default: () => h(App) },
  );
  ```

## 0.15.14

### Patch Changes

- [#1061](https://github.com/greydragon888/real-router/pull/1061) [`aeda6eb`](https://github.com/greydragon888/real-router/commit/aeda6eb4b7628f63696123f73ebfeebbadb66d8b) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix per-request router leak in the `v-link` directive stack under SSR ([#779](https://github.com/greydragon888/real-router/issues/779))

  `RouterProvider` pushed its router onto the module-level `v-link` directive
  stack unconditionally in `setup()`, but the release runs in `onScopeDispose`,
  which never fires during `renderToString` (the canonical per-request SSR flow
  never calls `app.unmount()`). The stack therefore grew by one entry per request
  and strong-referenced every per-request router — a leak `router.dispose()`
  cannot clear. The push is now guarded to the browser (`typeof document`), since
  the directive only ever runs in mounted client DOM; the client and hydration
  contract is unchanged.

## 0.15.13

### Patch Changes

- [#1055](https://github.com/greydragon888/real-router/pull/1055) [`772ab91`](https://github.com/greydragon888/real-router/commit/772ab9131a73289adde9ee277159a08346d166f2) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix route announcer silencing other providers on teardown — ref-count the shared aria-live element ([#783](https://github.com/greydragon888/real-router/issues/783))

  `createRouteAnnouncer` reuses a single shared `[data-real-router-announcer]` aria-live element across all instances, but `destroy()` removed it **unconditionally**. With more than one `RouterProvider` in the same document (micro-frontends — the same multi-provider scenario `scroll-restore`'s `storageKey` exists for), the first provider's `destroy()` detached the shared element while the remaining providers kept writing `textContent` to the now-orphaned node → screen-reader silence, with no signal.

  A module-scoped instance counter now removes the shared element only when the last holder is destroyed. `destroy()` also gained an idempotency guard so repeated calls decrement the count exactly once.

- [#1055](https://github.com/greydragon888/real-router/pull/1055) [`772ab91`](https://github.com/greydragon888/real-router/commit/772ab9131a73289adde9ee277159a08346d166f2) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix scroll restoration writing a foreign position when two navigations land in one frame ([#782](https://github.com/greydragon888/real-router/issues/782))

  `createScrollRestoration` captures the `previousRoute` scroll position synchronously inside `router.subscribe`, but the snap/restore effect runs a frame later in `requestAnimationFrame`. When two navigations commit in the same frame (`await router.navigate(b); await router.navigate(c)` — a typical programmatic redirect under optimistic sync), the second `subscribe` ran before the first navigation's rAF snapped the viewport to the top, so it read the position of the route **before** `previousRoute` and stored it under `previousRoute`'s key — overwriting `previousRoute`'s honest value. A later back to that route then landed at the wrong position.

  A `scrollSettled` flag now marks the window between `TRANSITION_SUCCESS` and the matching rAF as unsettled; capture is skipped while unsettled, so `previousRoute`'s previously-stored position survives the transit. A genuine user scroll captured in that sub-frame window is physically impossible, so nothing real is lost.

- [#1055](https://github.com/greydragon888/real-router/pull/1055) [`772ab91`](https://github.com/greydragon888/real-router/commit/772ab9131a73289adde9ee277159a08346d166f2) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix scroll-spy `scrollContainer` pinned at creation — late-mounted/changed containers now honoured ([#780](https://github.com/greydragon888/real-router/issues/780))

  `createScrollSpy`'s `scrollContainer` getter resolved the `IntersectionObserver` root and `MutationObserver` target **once at construction**, despite the option doc claiming resolution "on every event". A container that mounted after the spy was created — the canonical "scroll-spy on a separate route" config, and **always** the case under Angular (the spy is wired at bootstrap, before any component renders) — was never picked up: `root` stayed at the window viewport forever, so the spy computed the active zone against the wrong geometry and wrote the wrong hash to the URL.

  `reconcile()` now compares the resolved container against the one the current observer pair was built with; on a change it rebuilds the `IntersectionObserver` (new root) and re-points the `MutationObserver` (new target), re-scanning anchors under the new scope. The getter is consulted at creation and re-consulted on every reconcile (DOM mutation), so late-mounted and swapped containers are honoured.

- [#1055](https://github.com/greydragon888/real-router/pull/1055) [`772ab91`](https://github.com/greydragon888/real-router/commit/772ab9131a73289adde9ee277159a08346d166f2) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix View Transitions: a stale success resolver no longer clobbers the next navigation's transition ([#781](https://github.com/greydragon888/real-router/issues/781))

  `createViewTransitions` schedules the `TRANSITION_SUCCESS` deferred-resolver via `setTimeout(0)`, which unconditionally set `currentVT = null` when it ran. If the next navigation started in the task-queue window after success (e.g. `await router.navigate(b); router.navigate(c)`), its leave opened a new view transition and set `currentVT` to it — then the previous success's stale `setTimeout` fired and reset the reference back to `null`. A subsequent cancellation then read `null` and skipped nothing, so a stale animation (old DOM snapshot → cancelled state) leaked; `destroy()` in that window also could not skip it.

  The resolver now captures the transition it belongs to and only clears `currentVT` when it is still that same transition (`if (currentVT === scheduledVT)`), so a concurrent navigation's transition survives. Router behaviour is unchanged — the deferred still resolves; only the harmful visual clobber is removed.

## 0.15.12

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0
  - @real-router/sources@0.10.1
  - @real-router/route-utils@0.2.5

## 0.15.11

### Patch Changes

- [#1024](https://github.com/greydragon888/real-router/pull/1024) [`2caf59f`](https://github.com/greydragon888/real-router/commit/2caf59fa2e5d71a47349be96e1b93f6276d048c7) Thanks [@greydragon888](https://github.com/greydragon888)! - Stop splitting the active-route source cache key for a no-params `<Link>` ([#776](https://github.com/greydragon888/real-router/issues/776))

  The `<Link>` `routeParams` prop now defaults to `undefined` (not `EMPTY_PARAMS`) before the active-route source call. `@real-router/sources` keys the cache as `params === undefined ? "" : canonicalJson(params)`, so a no-params `<Link routeName="x">` and a manual `useIsActiveRoute("x")` now share ONE cached source (one router subscription) instead of splitting into two entries (`"{}"` vs `""`). Navigation and href building default to `EMPTY_PARAMS` locally; active-state, href and navigation behaviour are unchanged.

## 0.15.10

### Patch Changes

- [#1022](https://github.com/greydragon888/real-router/pull/1022) [`e458bbb`](https://github.com/greydragon888/real-router/commit/e458bbbb9cc622b944c45c800e65bf93d6048849) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(vue): RouterErrorBoundary mounted after an error shows the fallback ([#778](https://github.com/greydragon888/real-router/issues/778))

  `RouterProvider` now eagerly creates the per-router error source at mount, so a navigation error that fires BEFORE a `RouterErrorBoundary` mounts (a lazily-loaded app shell, a failed boot navigation — the ordinary load order) is captured and surfaced once the boundary mounts. Previously the boundary created the error source lazily on mount — after the error had already fired with no subscriber — so the fallback never appeared. Pairs with the [#765](https://github.com/greydragon888/real-router/issues/765) reconnect-reconcile fix: the boundary's `createDismissableError` catches up to the already-captured error on first subscribe.

- Updated dependencies [[`e458bbb`](https://github.com/greydragon888/real-router/commit/e458bbbb9cc622b944c45c800e65bf93d6048849)]:
  - @real-router/sources@0.10.0

## 0.15.9

### Patch Changes

- Updated dependencies [[`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7)]:
  - @real-router/sources@0.9.0

## 0.15.8

### Patch Changes

- [#991](https://github.com/greydragon888/real-router/pull/991) [`cbc707f`](https://github.com/greydragon888/real-router/commit/cbc707fde74c3d0091f9b41ef3051a7e247852a6) Thanks [@greydragon888](https://github.com/greydragon888)! - Stabilize `<Link>` `routeParams` by content to cut per-navigation re-render cost ([#990](https://github.com/greydragon888/real-router/issues/990))

  The Vue `<Link>` now collapses structurally-equal `routeParams` to a stable
  reference with `shallowEqual` (Object.is per key, order-insensitive — the same
  contract as the React adapter's `Link` `memo` comparator) instead of hashing
  them with `canonicalJson` on every navigation.

  A parent that hands an inline `:routeParams="{ id }"` literal allocates a fresh
  object on each render; previously every navigation re-ran `canonicalJson`
  (`JSON.stringify` + key sort) **and** recomputed `buildHref`. Now same-shape
  navigations skip both — the `href` and active-class derivations only recompute
  when params content actually changes.

  Measured **+19.3%** navigation throughput on the Link-heavy `vs-tanstack` Vue
  benchmark (168.95 → 201.49 hz, formal `vitest bench` same-session A/B, RME
  ±0.9%; Apple M3 Pro / jsdom), and ~28% on an isolated 20-`Link` micro-bench.

  No public API or behavior change. Nested-object param **values** are compared by
  reference (shallow) rather than deep-serialized, so a parent that mutates a
  nested params object in place — or hands a fresh deep-equal nested object and
  relies on it being treated as unchanged — should stabilize it with a
  `ref`/`computed`, exactly as already documented for the React `Link`.

## 0.15.7

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0
  - @real-router/sources@0.8.10
  - @real-router/route-utils@0.2.4

## 0.15.6

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0
  - @real-router/sources@0.8.9

## 0.15.5

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0
  - @real-router/sources@0.8.8

## 0.15.4

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0
  - @real-router/sources@0.8.7

## 0.15.3

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0
  - @real-router/sources@0.8.6

## 0.15.2

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0
  - @real-router/sources@0.8.5
  - @real-router/route-utils@0.2.3

## 0.15.1

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0
  - @real-router/sources@0.8.4

## 0.15.0

### Minor Changes

- [#695](https://github.com/greydragon888/real-router/pull/695) [`51b993e`](https://github.com/greydragon888/real-router/commit/51b993e7877e2b12f4e6ca0b8078f7ab4629501f) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix scroll restoration not firing on browser back/forward under navigation-plugin ([#694](https://github.com/greydragon888/real-router/issues/694))

  Since [#657](https://github.com/greydragon888/real-router/issues/657) lifted `replace` into `TransitionMeta`, a history **traversal** (back/forward) under `navigation-plugin` now arrives with `transition.replace === true` — a traversal reuses an existing history entry, which is replace-shaped at the history level. `createScrollRestoration` evaluated its replace-skip guard _before_ the back/traverse restore branch, so every back/forward navigation was swallowed and the saved scroll position was never restored.

  Reordered the restore decision tree so `reload` and `back`/`traverse` restore branches run **before** the genuine in-place-replace skip (`router.navigate({ replace: true })`, `navigateToNotFound` still skip as before).

  Also hardened restore for a custom `scrollContainer` that mounts or lays out a few frames after the navigation settles (heavy routes): restore now re-applies the scroll across a bounded frame budget until the container exists and the position sticks, instead of a single best-effort `scrollTo` that could clamp to 0 against not-yet-laid-out content.

- [#695](https://github.com/greydragon888/real-router/pull/695) [`51b993e`](https://github.com/greydragon888/real-router/commit/51b993e7877e2b12f4e6ca0b8078f7ab4629501f) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `scrollSpy` prop to `RouterProvider` — router-coordinated `IntersectionObserver` URL hash spy ([#575](https://github.com/greydragon888/real-router/issues/575))

  New top-level `scrollSpy?: ScrollSpyOptions` prop wires `createScrollSpy(router, options)` from `shared/dom-utils/`. The URL hash tracks the topmost visible anchor as the user scrolls, syncing `state.context.url.hash` so sibling `<Link hash>` highlights re-evaluate via the standard `createActiveRouteSource` pipeline.

  ```vue
  <RouterProvider :router="router" :scroll-spy="{ selector: '[id]:is(h2,h3)' }">
    <!-- Your app -->
  </RouterProvider>
  ```

  Emits a forced same-route transition with `{ hash, replace: true, force: true, hashChange: true }` — same write API as `<Link hash>` ([#532](https://github.com/greydragon888/real-router/issues/532)), `replace: true` so the spy doesn't pollute history. Three anti-flicker gates (`isTransitioning`, `coolingDown` cleared on `scrollend` or 500 ms fallback, `selfEmitting`).

  Reactive — toggling via ref creates/destroys the utility through the shared `watchToggleableUtility(deps, factory)` helper (now wires four utilities: announcer / scroll-restorer / scroll-spy / view-transitions). Watched by primitive fields (`selector`, `rootMargin`), so inline objects with the same values do not thrash; `scrollContainer` getter is invoked lazily inside the utility and excluded from watched sources.

  Requires `browser-plugin` or `navigation-plugin`. Under `hash-plugin` / `memory-plugin` / no URL plugin → warn-once + NOOP. SSR / browsers without `IntersectionObserver` = NOOP.

  Behaviour identical to the React adapter — see [Scroll Spy guide](https://github.com/greydragon888/real-router/wiki/Scroll-Spy).

## 0.14.0

### Minor Changes

- [#658](https://github.com/greydragon888/real-router/pull/658) [`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f) Thanks [@greydragon888](https://github.com/greydragon888)! - **BREAKING CHANGE (behaviour):** scroll-restoration disambiguation under `browser-plugin` ([#658](https://github.com/greydragon888/real-router/issues/658))

  `createScrollRestoration` (used by `<RouterProvider scrollRestoration>`) now disambiguates push, replace, and reload transitions under `@real-router/browser-plugin` using the portable `state.transition.replace` / `state.transition.reload` flags introduced in `@real-router/core`. Before this release the utility had no portable way to read `replace` under browser-plugin, so it called `scrollToHashOrTop` on **every** transition. After this release:
  - Programmatic replace (`navigate(..., { replace: true })`, OAuth callbacks, params canonicalization, `navigateToNotFound()`, auto-force-from-`UNKNOWN_ROUTE`) → **skip** (scroll position preserved)
  - Programmatic reload (`navigate(..., { reload: true })`) → **restore** from `sessionStorage`
  - Forward push (`<Link>` without `replace`), browser back/forward (popstate), F5 cross-document → `scrollToHashOrTop` (unchanged)

  Under `@real-router/navigation-plugin` there is no behaviour change — every existing branch (`replace` / `reload` / `traverse` / `direction === "back"`) remains active.

  Opt-out for the legacy snap-on-every-transition behaviour: `scrollRestoration={{ mode: "top" }}`.

  This release also bundles the updated `transition.replace` core field; existing code reading `state.context.navigation.navigationType` is unaffected.

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0
  - @real-router/sources@0.8.3

## 0.13.0

### Minor Changes

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `<ClientOnly>` and `<ServerOnly>` SSR-aware components ([#604](https://github.com/greydragon888/real-router/issues/604))

  Two paired components for opt-in client/server rendering boundaries.
  Built on `ref` + `onMounted` — slots `default` and `fallback` switch
  based on the mount state. Server emits the SSR-side branch, client
  matches it on first paint, then `onMounted` flips the rendered slot.

  ```vue
  <ClientOnly>
    <BrowserApiWidget />
    <template #fallback>
      <Skeleton />
    </template>
  </ClientOnly>
  ```

  Or with the render function:

  ```ts
  import { h } from "vue";
  import { ClientOnly } from "@real-router/vue";

  h(
    ClientOnly,
    {},
    {
      default: () => h(BrowserApiWidget),
      fallback: () => h(Skeleton),
    },
  );
  ```

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `<HttpStatusCode :code="N"/>` + `<HttpStatusProvider>` + `createHttpStatusSink()` to `/ssr` ([#611](https://github.com/greydragon888/real-router/issues/611))

  Render-time HTTP status declaration for SSR. Vue-native idioms (`provide` / `inject` via `InjectionKey`). Sink writer fires in `setup()`, component renders nothing.

  ```vue-html
  <HttpStatusProvider :sink="sink">
    <RouterProvider :router="router">
      <App />
    </RouterProvider>
  </HttpStatusProvider>

  <!-- inside NotFound.vue -->
  <HttpStatusCode :code="404" />
  ```

  ```ts
  const sink = createHttpStatusSink();
  const html = await renderToString(createSSRApp(App));
  response.status(sink.code ?? 200).send(html);
  ```

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - `defer()` consumers + `/ssr` subpath split ([#611](https://github.com/greydragon888/real-router/issues/611))

  Mirrors the React Stage 1 + Stage 0a roll-out ([#609](https://github.com/greydragon888/real-router/issues/609) / [#610](https://github.com/greydragon888/real-router/issues/610)). Vue ships
  three new SSR-feature exports under `@real-router/vue/ssr`:
  - `useDeferred<T>(key)` — reads the promise published by the loader at
    `state.context.ssrDataDeferred[key]`.
  - `<Await name="key">` — `defineComponent` with `async setup()` and a
    scoped slot exposing the resolved value.
  - `<Streamed fallback>` — alias for native `<Suspense>` matching
    cross-adapter naming.

  Idiom: `defineComponent` + `async setup()` + native `<Suspense>`.

  **`<ClientOnly>` / `<ServerOnly>` migrated to `/ssr`**:

  ```diff
  - import { ClientOnly, ServerOnly } from "@real-router/vue";
  + import { ClientOnly, ServerOnly } from "@real-router/vue/ssr";
  ```

  **Wire-format**: consumes the NDJSON-shaped `<script>__rrDefer__("key",
json)</script>` settle scripts emitted by `@real-router/ssr-data-plugin/server`'s
  `injectDeferredScripts` — server-side loaders return `defer({ critical,
deferred })` once.

  **Streaming behaviour**: chunked HTTP, `<Suspense>` blocking (no OOO
  placeholders) — 🟡 DX-only — formal API.

  **Breaking change** (pre-1.0, allowed in `minor`): `ClientOnly`/`ServerOnly`
  removed from main entry.

### Patch Changes

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Guard against throwing `getAnnouncementText` in `createRouteAnnouncer` ([#628](https://github.com/greydragon888/real-router/issues/628))

  A user-provided `getAnnouncementText` callback that throws was propagating
  the exception up through `router.subscribe`'s listener loop, tearing down
  sibling listeners and breaking navigation tracking elsewhere. The shared
  `resolveText` helper now wraps the callback in try/catch, logs the error
  via `console.error` with a `[real-router]` prefix, and falls through to
  the built-in resolution chain (`<h1>` textContent → `document.title` →
  route name → pathname).

  User-visible effect: a buggy custom announcer resolver no longer breaks
  router subscriptions — the announcer announces the fallback text and
  logs the underlying error so the bug surfaces in dev tools.

  Discovered during the React audit (`review-2026-05-10` §5.7, MED
  severity). Applied to `shared/dom-utils/route-announcer.ts` and the
  git-tracked Angular copy.

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `shallowEqual` asymmetry on disjoint-key records ([#627](https://github.com/greydragon888/real-router/issues/627))

  `shallowEqual({ a: undefined }, { b: "" })` returned `true` while
  `shallowEqual({ b: "" }, { a: undefined })` returned `false`. The inner loop
  read missing keys via bracket access as `undefined` and falsely matched
  `prev[key] === undefined`. Added a `hasOwnProperty` guard mirroring React's
  own `shallowEqual` (`packages/shared/shallowEqual.js`).

  The helper is inlined from `shared/dom-utils/link-utils.ts` via the symlink
  graph, so this adapter receives the fix in lockstep with the other 5
  adapters.

  User-visible effect: `<Link routeParams={{ a: undefined }} />` no longer
  compares equal to `<Link routeParams={{ b: undefined }} />` — re-render now
  matches the documented `shallowEqual` contract (key-order-insensitive,
  `Object.is` per key).

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0
  - @real-router/sources@0.8.2

## 0.12.1

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0
  - @real-router/sources@0.8.1

## 0.12.0

### Minor Changes

- [#569](https://github.com/greydragon888/real-router/pull/569) [`5b1eae9`](https://github.com/greydragon888/real-router/commit/5b1eae9e115f5cdf45f4365f3d0bcf5625297140) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll restoration: rename `mode: "manual"` → `"native"`, add `behavior` and `storageKey` options ([#534](https://github.com/greydragon888/real-router/issues/534))

  `<RouterProvider>` now watches `scrollRestoration?.behavior` and `scrollRestoration?.storageKey` as primitive deps and forwards them to `createScrollRestoration` on remount. Mode `"manual"` renamed to `"native"` (semantic clarity — utility hands off to browser-native restore, opposite of DOM `history.scrollRestoration === "manual"`).

## 0.11.0

### Minor Changes

- [#567](https://github.com/greydragon888/real-router/pull/567) [`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `hash` support to `<Link>` and `useIsActiveRoute` ([#532](https://github.com/greydragon888/real-router/issues/532))
  - `<Link>` accepts an optional `hash?: string` prop that builds a URL with
    the fragment via the URL plugin's `router.buildUrl(name, params, { hash })`
    extension and, on click, calls the `navigateWithHash` helper. The helper
    auto-bypasses SAME_STATES (`force: true, hashChange: true`) when the same
    route is navigated to with a different fragment, so anchor-style same-path
    links update both URL and `state.context.url.hashChanged`.
  - `useIsActiveRoute(name, params, strict?, ignoreQueryParams?, hash?)` gains
    an optional fifth `hash` argument. When provided, the returned
    `ShallowRef<boolean>` is `true` iff the route matches AND
    `state.context.url.hash` equals the requested fragment exactly — distinct
    hashes get distinct cache entries in `@real-router/sources` (see its
    changeset).

### Patch Changes

- [#567](https://github.com/greydragon888/real-router/pull/567) [`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534) Thanks [@greydragon888](https://github.com/greydragon888)! - SSR-safe anchor lookup in `createScrollRestoration` ([#532](https://github.com/greydragon888/real-router/issues/532))

  `createScrollRestoration` now reads the anchor target from
  `state.context.url.hash` (decoded, populated by the URL plugins) when
  available, falling back to `globalThis.location.hash` otherwise. Removes a
  race between the adapter's commit and the browser's hash update.

- Updated dependencies [[`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534)]:
  - @real-router/sources@0.8.0

## 0.10.1

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0
  - @real-router/sources@0.7.3
  - @real-router/route-utils@0.2.2

## 0.10.0

### Minor Changes

- [#555](https://github.com/greydragon888/real-router/pull/555) [`6965977`](https://github.com/greydragon888/real-router/commit/69659772cd4f3c49d570ea1d7a2abec07da7dbed) Thanks [@greydragon888](https://github.com/greydragon888)! - Narrow `useRoute()` ref return so `route.value` is non-nullable; throw a clear error when the router has no active state ([#535](https://github.com/greydragon888/real-router/issues/535))

  `useRoute()` now throws `"useRoute called with no active route. Did you forget to await router.start() before rendering, or is the router stopped/disposed?"` when invoked before `router.start()` resolves. `route` is typed as `Readonly<Ref<State<P>>>` (non-nullable inner value) so `route.value.params.id` is direct in scripts, `{{ route.params.id }}` in templates. `useRouteNode(name)` is unchanged.

## 0.9.0

### Minor Changes

- [#552](https://github.com/greydragon888/real-router/pull/552) [`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `useRouteExit` and `useRouteEnter` composables ([#547](https://github.com/greydragon888/real-router/issues/547))

  Vue parity with the React adapter ([#544](https://github.com/greydragon888/real-router/issues/544), [#548](https://github.com/greydragon888/real-router/issues/548)). Identical API surface and types; idiomatic Vue implementation uses `onScopeDispose` and `watch` instead of `useEffect`.
  - **`useRouteExit(handler, options?)`** — wraps `router.subscribeLeave` with reentrant abort pre-check and same-route skip (default `true`). Cleanup is bound to the component's effect scope via `onScopeDispose`.
  - **`useRouteEnter(handler, options?)`** — fires `handler` once when the component mounts as a result of a navigation. Skip-initial via `watch(route)` (`immediate: false` by default), skip-same-route via `route.transition.from === route.name`. Reads from `useRoute()` (`{ route, previousRoute }: ShallowRefs`).

  ```ts
  import { useRouteExit, useRouteEnter } from "@real-router/vue";

  useRouteExit(async ({ signal }) => {
    await api.saveDraft(formState.value, { signal });
  });

  useRouteEnter(({ route, previousRoute }) => {
    analytics.track("page_enter", {
      route: route.name,
      from: previousRoute.name,
    });
  });
  ```

  **Handler-reactivity caveat:** Vue composables run **once** in `setup()`; the handler is captured at hook-call time and is not swapped between renders. To vary behavior over time, read refs/computeds **inside** the handler body. See `packages/vue/CLAUDE.md` for details.

  Types exported: `RouteExitContext`, `RouteExitHandler`, `UseRouteExitOptions`, `RouteEnterContext`, `RouteEnterHandler`, `UseRouteEnterOptions`.

- [#552](https://github.com/greydragon888/real-router/pull/552) [`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `viewTransitions` prop on `<RouterProvider>` for View Transitions API integration ([#498](https://github.com/greydragon888/real-router/issues/498))

  Opt in with `<RouterProvider :router="router" :view-transitions="true">` to animate route transitions via the browser's View Transitions API. The prop is a boolean — utility is either enabled or no-op (SSR, Firefox without VT support). Reactive — toggling the prop at runtime creates/destroys the utility.

  Customization is pure CSS via `::view-transition-*` pseudo-elements and `view-transition-name`. See the [View Transitions wiki page](https://github.com/greydragon888/real-router/wiki/View-Transitions) for patterns.

  The utility lives in `shared/dom-utils/` as `createViewTransitions(router)` — same architectural pattern as `createScrollRestoration` ([#497](https://github.com/greydragon888/real-router/issues/497)).

### Patch Changes

- Updated dependencies [[`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2)]:
  - @real-router/core@0.50.2

## 0.8.0

### Minor Changes

- [#539](https://github.com/greydragon888/real-router/pull/539) [`2f39d54`](https://github.com/greydragon888/real-router/commit/2f39d54f82dfb62da5309d8520d4c7d8281c52d6) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `<RouteView.Self>` slot for the parent-as-list pattern ([#538](https://github.com/greydragon888/real-router/issues/538))

  `RouteView.Self` is a marker `defineComponent` (mirrors `Match`/`NotFound`)
  that renders its slot content when the active route name equals the parent
  `RouteView`'s `nodeName` and no descendant `Match` is active.

  ```vue
  <RouteView nodeName="users">
    <RouteView.Self>
      <UsersList />
    </RouteView.Self>
    <RouteView.Match segment="profile">
      <UserProfile />
    </RouteView.Match>
  </RouteView>
  ```

  Priority: `Match` → `Self` → `NotFound`. Multiple `Self` follow first-wins.
  Optional `fallback` prop (`VNode | () => VNode`) wraps children in
  `<Suspense>`. Compatible with the existing `keepAlive` modes on the
  parent `RouteView`.

## 0.7.0

### Minor Changes

- [#502](https://github.com/greydragon888/real-router/pull/502) [`dcfd9cc`](https://github.com/greydragon888/real-router/commit/dcfd9cc2578c22449d2653d25d0b09a0fdb74681) Thanks [@greydragon888](https://github.com/greydragon888)! - Add opt-in scroll restoration via `RouterProvider.scrollRestoration` ([#497](https://github.com/greydragon888/real-router/issues/497))

  New `scrollRestoration?: ScrollRestorationOptions` prop on `RouterProvider`. Restores scroll position on back navigation, scrolls to top or hash on push. Supports `manual` / `top` / `restore` modes and a custom scroll container.

  ```vue
  <RouterProvider :router="router" :scroll-restoration="{ mode: 'restore' }">
    <!-- ... -->
  </RouterProvider>
  ```

  Backed by the shared `createScrollRestoration` utility in `shared/dom-utils` — same pattern as `createRouteAnnouncer`. Direction is read from `@real-router/navigation-plugin`'s `state.context.navigation`; position is persisted across reloads via `sessionStorage` + `pagehide`.

## 0.6.3

### Patch Changes

- [#500](https://github.com/greydragon888/real-router/pull/500) [`6ae6ffa`](https://github.com/greydragon888/real-router/commit/6ae6ffa65205437bd09a92892c182b676fffb3b9) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix per-Match `keepAlive` when used as template boolean shorthand ([#500](https://github.com/greydragon888/real-router/issues/500))

  Template usage like `<RouteView.Match segment="dashboard" keepAlive>` was not
  preserving state across navigation. Vue compiles boolean-shorthand attributes
  to an empty string and only promotes them to `true` when the receiving prop is
  declared with `type: Boolean`. `Match` is a render-null marker — its props are
  inspected directly on the VNode without going through the cast pipeline, so
  the raw `""` reached `RouteView` and failed the strict `=== true` check,
  causing the component to fall through to the non-keepAlive render path.

  `detectPerMatchKA` and `renderWithPerMatchKA` now accept the three values Vue's
  own runtime treats as `true` for Boolean props: `true`, `""`, and the
  hyphenated attribute name. Programmatic `h(RouteView.Match, { keepAlive: true })`
  continues to work unchanged.

## 0.6.2

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0
  - @real-router/sources@0.7.2

## 0.6.1

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0
  - @real-router/sources@0.7.1

## 0.6.0

### Minor Changes

- [#479](https://github.com/greydragon888/real-router/pull/479) [`1107380`](https://github.com/greydragon888/real-router/commit/11073804666e724008847c6b34b20b445f1d6f39) Thanks [@greydragon888](https://github.com/greydragon888)! - Add generic type parameter to `useRoute<P>()` / `RouteContext<P>` ([#464](https://github.com/greydragon888/real-router/issues/464))

  `useRoute<P>()` now accepts an optional generic so `route.value?.params` is typed without `as` casts. `RouteContext<P>` is likewise generic, defaulting to `Params`. Runtime is unchanged — the cast happens once inside the composable.

  ```typescript
  type SearchParams = { q: string; sort: string } & Params;

  const { route } = useRoute<SearchParams>();
  const q = route.value?.params.q; // typed as string
  ```

### Patch Changes

- Updated dependencies [[`1107380`](https://github.com/greydragon888/real-router/commit/11073804666e724008847c6b34b20b445f1d6f39)]:
  - @real-router/sources@0.7.0

## 0.5.1

### Patch Changes

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - refactor: RouterErrorBoundary uses shared `createDismissableError` from `@real-router/sources` — removes local `dismissedVersion` state duplication ([#467](https://github.com/greydragon888/real-router/issues/467))

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: memory leak in `useRouterTransition`/`useRouterError` via shared cached source ([#467](https://github.com/greydragon888/real-router/issues/467))

  Migrated internal composables to `getTransitionSource` / `getErrorSource` from `@real-router/sources` — `useRouterTransition` previously created a fresh eager-source per mount (no WeakMap cache), leaking a router subscription on every unmount. Multiple consumers now share one router subscription.

- Updated dependencies [[`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3), [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3), [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3)]:
  - @real-router/sources@0.6.0

## 0.5.0

### Minor Changes

- [#468](https://github.com/greydragon888/real-router/pull/468) [`5dddc5c`](https://github.com/greydragon888/real-router/commit/5dddc5c364efa265124c217c60a04b860f8d716b) Thanks [@greydragon888](https://github.com/greydragon888)! - Audit-driven hardening of @real-router/vue ([#462](https://github.com/greydragon888/real-router/issues/462))
  - **Nested `<RouterProvider>`:** the `v-link` directive now uses a router stack (LIFO) instead of a single `_router` global. Inner providers push on mount and release on unmount, restoring the outer router for `v-link` instances still mounted in the parent scope. Previously, nested providers left the directive pointing at a torn-down router. New `pushDirectiveRouter(router): () => void` is the preferred API; `setDirectiveRouter(...)` is kept for tests and replaces the top of the stack
  - **`<RouterProvider>` `announceNavigation`:** now reactive. Toggling the prop at runtime creates/destroys the announcer accordingly. Previously the prop was read only inside `onMounted`, so post-mount toggles silently no-op'd
  - **`<Link>`:** set `inheritAttrs: false` and manually invoke `attrs.onClick` inside `handleClick`. Vue's compiled templates pass multiple `@click` handlers as an _array_; the previous implementation only invoked function values and silently dropped array cases, leading to double-invocation when attrs fall-through combined with the explicit `onClick`. Arrays are iterated and the loop exits early on `preventDefault()`
  - **`<Link>`:** `isActive` now drives a local `shallowRef` backed by `createActiveRouteSource` with `flush: "sync"`. Resubscription happens only when `routeName` / `routeParams` / `activeStrict` / `ignoreQueryParams` actually change — the prior `useIsActiveRoute` composable resubscribed on any reactive read inside the source factory
  - **`v-link` directive:** validates the binding value before attaching handlers. Missing `value` or missing `name: string` logs a descriptive error and skips wiring — prevents crashes inside click/keydown handlers. Single `handlers` WeakMap replaces two parallel click/keydown maps
  - **`<RouteView>`:** cache per-Match `keepAlive` detection by slot output identity. Steady-state navigations skip the O(n) `elements.some(...)` scan when the parent has not re-rendered the default slot
  - **`useRouteNode`:** derive `route`/`previousRoute` as `computed` over the source snapshot instead of mirroring through two `shallowRef`s with a sync `watch`. Consumers now see a stable reference when the underlying source emits the same snapshot (idempotent or out-of-node navigation)
  - **`RouteContext` types:** `route` / `previousRoute` are now typed as `Readonly<Ref<State | undefined>>` instead of `ShallowRef<State | undefined>`. `useRoute` still returns `shallowRef`-backed values, while `useRouteNode` returns `computed`-derived ones — both satisfy the new `Readonly<Ref>` contract. Consumers that only read `.value` are unaffected
  - **Shared `setupRouteProvision`:** extracted between `RouterProvider` and `createRouterPlugin` so both paths share identical subscription lifecycle. `createRouterPlugin` now cleans up via Vue 3.5's `app.onUnmount` when available (falls back to GC on older 3.3–3.4)
  - **Stress coverage:** expanded suites for keepalive cycling, link mass rendering, mount/unmount lifecycle, subscription fan-out, `shouldUpdate` cache, transition-hook stress, v-link directive stress

  No runtime behavior change for the documented public API aside from the nested-provider fix and the `announceNavigation` reactivity fix.

## 0.4.1

### Patch Changes

- Updated dependencies [[`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38)]:
  - @real-router/core@0.48.0
  - @real-router/sources@0.5.1
  - @real-router/route-utils@0.2.1

## 0.4.0

### Minor Changes

- [#443](https://github.com/greydragon888/real-router/pull/443) [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/internal-source` export condition for monorepo-internal src resolution ([#431](https://github.com/greydragon888/real-router/issues/431))

  A new scoped export condition `@real-router/internal-source` is added to the package exports. Monorepo-internal TypeScript checking (via `tsconfig.json` `customConditions`) and Vitest (via the `workspaceSourceAliases` helper) now resolve `@real-router/*` imports to their `src/*.ts` files directly — no `dist/` artifacts required.

  External consumers (Vite, Webpack, Node.js) don't recognize this scoped condition name, so they continue to resolve via `import` / `require` → `dist/` exactly as before. The `@real-router/internal-source` entry is invisible to non-monorepo tools and doesn't change published package behavior.

  This structurally eliminates the race condition that caused flaky CI type-checks ([#431](https://github.com/greydragon888/real-router/issues/431)) and makes the monorepo resilient to incomplete `.d.ts` generation from tsdown + rolldown RC ([#425](https://github.com/greydragon888/real-router/issues/425)).

### Patch Changes

- Updated dependencies [[`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97), [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97), [`7801bad`](https://github.com/greydragon888/real-router/commit/7801bad69d20728a0816f4d84c42cb8fbcf30a97)]:
  - @real-router/core@0.47.0
  - @real-router/route-utils@0.2.0
  - @real-router/sources@0.5.0

## 0.3.6

### Patch Changes

- [#440](https://github.com/greydragon888/real-router/pull/440) [`5e38674`](https://github.com/greydragon888/real-router/commit/5e386740ae11bba7fe9b5227b59aac4750b80819) Thanks [@greydragon888](https://github.com/greydragon888)! - Replace `dom-utils` workspace package with symlinked shared sources ([#437](https://github.com/greydragon888/real-router/issues/437))

  Internal refactor: `dom-utils` infrastructure (tsdown config, package.json exports, docs) has been removed. Shared DOM utilities now live as bare source files in `shared/dom-utils/`, accessed through a `src/dom-utils` symlink inside this package. Imports use local paths (`./dom-utils/index.js`, `../dom-utils/index.js`). No API changes, no bundle size difference — end users see no change.

## 0.3.5

### Patch Changes

- Updated dependencies [[`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1), [`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1)]:
  - @real-router/core@0.46.0
  - @real-router/sources@0.4.4
  - @real-router/route-utils@0.1.14

## 0.3.4

### Patch Changes

- [#424](https://github.com/greydragon888/real-router/pull/424) [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `"development"` export condition that broke Vite consumers ([#421](https://github.com/greydragon888/real-router/issues/421))

- Updated dependencies [[`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33), [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33), [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33)]:
  - @real-router/core@0.45.2
  - @real-router/route-utils@0.1.13
  - @real-router/sources@0.4.3

## 0.3.3

### Patch Changes

- [#419](https://github.com/greydragon888/real-router/pull/419) [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c) Thanks [@greydragon888](https://github.com/greydragon888)! - Exclude `src/` from npm tarball to prevent Vite resolving source files ([#418](https://github.com/greydragon888/real-router/issues/418))

- Updated dependencies [[`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c), [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c), [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c)]:
  - @real-router/core@0.45.1
  - @real-router/route-utils@0.1.12
  - @real-router/sources@0.4.2

## 0.3.2

### Patch Changes

- [#414](https://github.com/greydragon888/real-router/pull/414) [`db93554`](https://github.com/greydragon888/real-router/commit/db93554700e9156b92559662ad1370ad94d0e50b) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix unpublished `dom-utils` leaking into npm dependencies ([#413](https://github.com/greydragon888/real-router/issues/413))

  Moved `dom-utils` from `dependencies` to `devDependencies` and added `alwaysBundle` to inline it into the build output. Previously, `npm install @real-router/vue` failed with `ETARGET: No matching version found for dom-utils`.

## 0.3.1

### Patch Changes

- Updated dependencies [[`027fd5f`](https://github.com/greydragon888/real-router/commit/027fd5f300b6abdd365580f7f2d0c1229822f76f)]:
  - @real-router/core@0.45.0
  - dom-utils@0.2.7
  - @real-router/sources@0.4.1
  - @real-router/route-utils@0.1.11

## 0.3.0

### Minor Changes

- [#392](https://github.com/greydragon888/real-router/pull/392) [`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add per-Match `keepAlive` support to `RouteView` ([#391](https://github.com/greydragon888/real-router/issues/391))

  `<RouteView.Match>` now accepts an optional `keepAlive` prop for granular control over which routes preserve state. Previously, `keepAlive` was only available on the root `<RouteView>` (all-or-nothing). Per-Match keepAlive uses a persistent `<KeepAlive>` instance with wrapper components to maintain Vue's cache across navigations.

  ```vue
  <RouteView nodeName="">
    <RouteView.Match segment="dashboard" keepAlive>
      <Dashboard />  <!-- State preserved -->
    </RouteView.Match>
    <RouteView.Match segment="settings">
      <Settings />  <!-- Unmounts normally -->
    </RouteView.Match>
  </RouteView>
  ```

  Root-level `<RouteView keepAlive>` behavior is unchanged.

### Patch Changes

- Updated dependencies [[`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc), [`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc)]:
  - @real-router/core@0.44.0
  - @real-router/sources@0.4.0
  - dom-utils@0.2.6
  - @real-router/route-utils@0.1.10

## 0.2.4

### Patch Changes

- Updated dependencies [[`b73ba6e`](https://github.com/greydragon888/real-router/commit/b73ba6e5bbdc4e7628491d0b382b7c2827fbd780)]:
  - @real-router/core@0.43.0
  - @real-router/route-utils@0.1.9
  - dom-utils@0.2.5
  - @real-router/sources@0.3.3

## 0.2.3

### Patch Changes

- Updated dependencies [[`7f92e19`](https://github.com/greydragon888/real-router/commit/7f92e190053646c02c7263001fffbcdcaaa550e8)]:
  - @real-router/core@0.42.0
  - dom-utils@0.2.4
  - @real-router/sources@0.3.2
  - @real-router/route-utils@0.1.8

## 0.2.2

### Patch Changes

- [#381](https://github.com/greydragon888/real-router/pull/381) [`c305929`](https://github.com/greydragon888/real-router/commit/c3059292e6e5c17dfa59888110a78c5284cbc5ef) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix Link component crash on render with invalid routeName ([#372](https://github.com/greydragon888/real-router/issues/372))

  `<Link routeName="nonexistent">` no longer throws during render. Renders `<a>` without `href` attribute and logs `console.error` with the invalid route name.

## 0.2.1

### Patch Changes

- Updated dependencies [[`fce4316`](https://github.com/greydragon888/real-router/commit/fce43162adc4423bb4423eacd23c91f19e99b7f0)]:
  - @real-router/core@0.41.0
  - dom-utils@0.2.3
  - @real-router/sources@0.3.1
  - @real-router/route-utils@0.1.7

## 0.2.0

### Minor Changes

- [#370](https://github.com/greydragon888/real-router/pull/370) [`36bff43`](https://github.com/greydragon888/real-router/commit/36bff43b21e065feeb0cc488b5a72873cac4e514) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `RouterErrorBoundary` component for declarative navigation error handling ([#366](https://github.com/greydragon888/real-router/issues/366))

  New `defineComponent` that shows a fallback alongside slot children when a navigation error occurs. Uses `watch({ immediate: true })` for `onError` callback, `computed` for visible error, and `shallowRef` for dismissed state. Auto-resets on successful navigation.

### Patch Changes

- Updated dependencies [[`36bff43`](https://github.com/greydragon888/real-router/commit/36bff43b21e065feeb0cc488b5a72873cac4e514)]:
  - @real-router/sources@0.3.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`fb7d2e1`](https://github.com/greydragon888/real-router/commit/fb7d2e1fe128b69249395bc691110a078cf5d440)]:
  - @real-router/core@0.40.0
  - dom-utils@0.2.2
  - @real-router/sources@0.2.7

## 0.1.1

### Patch Changes

- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
- Updated dependencies [d1ebff8]
  - @real-router/core@0.39.0
  - dom-utils@0.2.1
  - @real-router/sources@0.2.6
  - @real-router/route-utils@0.1.6

## 0.1.0

### Minor Changes

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `announceNavigation` prop to RouterProvider ([#337](https://github.com/greydragon888/real-router/issues/337))

  WCAG-compliant screen reader announcements on route change. When enabled, a visually hidden `aria-live="assertive"` region announces each navigation, and focus moves to the first `<h1>` on the new page.

  ```ts
  h(RouterProvider, { router, announceNavigation: true }, () => [...])
  ```

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/vue` — Vue 3 integration for Real-Router ([#291](https://github.com/greydragon888/real-router/issues/291))

  New package providing Vue 3 bindings with composables and components:
  - `RouterProvider`, `Link`, `RouteView` components with `keepAlive` support
  - `useRouter`, `useRoute`, `useRouteNode`, `useNavigator`, `useRouteUtils`, `useRouterTransition` composables
  - Pure TypeScript implementation using `defineComponent` and `h()`
  - Automatic cleanup via Vue's lifecycle hooks
  - Single entry point

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `createRouterPlugin()` for `app.use()` installation ([#329](https://github.com/greydragon888/real-router/issues/329))

  New Vue Plugin factory as an alternative to `<RouterProvider>`. Enables the standard `app.use(createRouterPlugin(router))` pattern.

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `fallback` prop to `RouteView.Match` for Suspense support ([#325](https://github.com/greydragon888/real-router/issues/325))

  When `fallback` is provided, matched content is automatically wrapped in Vue's `<Suspense>`. Works with both `keepAlive` and non-keepAlive modes.

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `v-link` directive for navigation on any DOM element ([#330](https://github.com/greydragon888/real-router/issues/330))

  New `vLink` directive that adds navigation behavior with `shouldNavigate` checks, a11y attributes, Enter key support, and `cursor: pointer`.

### Patch Changes

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Extract shared DOM utilities into dom-utils package ([#342](https://github.com/greydragon888/real-router/issues/342))

  Internal refactoring — no public API changes. `shouldNavigate`, `buildHref`, `buildActiveClassName`, `applyLinkA11y` moved from local code into shared private `dom-utils` package.
