# @real-router/angular

## 0.34.0

### Minor Changes

- [#3540](https://github.com/greydragon888/real-router/pull/3540) [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce) Thanks [@greydragon888](https://github.com/greydragon888)! - Export `RouteUtils` and the option types of `provideRealRouter` ([#3454](https://github.com/greydragon888/real-router/issues/3454))

  A library can put `injectRouteUtils` into a function of its own, `export const injectUtils = () => injectRouteUtils()`, and emit declarations. Under pnpm TypeScript refused that with TS2883: `RouteUtils`, which the function returns, had no name to import from the adapter.

  New types:

  - `RouteUtils`
  - `ScrollRestorationOptions` and `ScrollSpyOptions`, which the fields `scrollRestoration` and `scrollSpy` of `RealRouterOptions` take

### Patch Changes

- Updated dependencies [[`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce), [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce), [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce)]:
  - @real-router/core@0.201.0
  - @real-router/route-utils@0.5.0
  - @real-router/sources@0.23.0

## 0.33.0

### Minor Changes

- [#3522](https://github.com/greydragon888/real-router/pull/3522) [`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f) Thanks [@greydragon888](https://github.com/greydragon888)! - Open the parent of an index route from an `<a realLink [hash]>` ([#3320](https://github.com/greydragon888/real-router/issues/3320))

  An index route and its parent have one URL under the default `trailingSlash`, and `@real-router/core` takes them for two pages now. On the page of `users.index`, `<a realLink [routeName]="'users'" [hash]="'team'">` opens `users` at `#team`. Without `force: true` or `reload: true` in its `routeOptions`, it moved the fragment of `users.index`.

  On a 404, a `realLink` to the route of its URL opens that page. Without these options core refused it with `SAME_STATES`.

  **Breaking Change:** to move the fragment of an index route, name that route: `<a realLink [routeName]="'users.index'" [hash]="'team'">`.

  `createDirectionTracker` takes the address of a 404 page from the URL plugin. Under `browser-plugin` it could label a Back from the 404 `"forward"`. Under `hash-plugin`, or with a `base`, it could label `"back"` the first `navigate()` after a Back had closed a dialog over the 404.

### Patch Changes

- Updated dependencies [[`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f)]:
  - @real-router/core@0.198.0

## 0.32.0

### Minor Changes

- [#3493](https://github.com/greydragon888/real-router/pull/3493) [`7ab58aa`](https://github.com/greydragon888/real-router/commit/7ab58aa8ac402544b3d2359927a9f1a47c1fb597) Thanks [@greydragon888](https://github.com/greydragon888)! - `<navigation-announcer>` announces a page by its own `<h1>`, and waits for it ([#3351](https://github.com/greydragon888/real-router/issues/3351))

  It took the first `<h1>` of the document, two frames after the navigation. With `animate.leave` on the page that was the `<h1>` of the page on its way out: "Navigated to Home" was said on About, and the `<h1>` of About did not get the focus. An `<h1>` in the header of the application was announced in place of that of the page. A page whose code or data was loading was announced by `document.title`, and its `<h1>` did not get the focus either.

  - The `<h1>` of a page is one that was not on the screen, with that text, when the user left the last page. The announcer passes over a hidden `<h1>` and one that is `inert`.
  - It waits for that `<h1>` for up to a second. A text of `getAnnouncementText` is announced at once, and the focus alone waits.
  - An `<h1>` that comes later than the page, or gets its text later, leaves the focus to a user who has pressed something meanwhile, and to a field that the page has focused. On a page that opens with no `<h1>` on the screen it leaves it to a button or a dialog that the page has focused, too.
  - A page that the user comes back to from one that had not been announced yet is announced again.
  - Under ZoneJS the wait asks for no change detection: it goes on outside of Angular's zone, where `[getAnnouncementText]` is called, too.

  **Breaking Change:** the announcement may come later than two frames after the navigation, and the focus may move later than the announcement.

  - A page without an `<h1>`, in an application that has shown one, is announced by its title after a second, and not at all if the user leaves it before that. An `<h1>` that all the pages share is announced after half a second. Give each page an `<h1>` outside of the part that loads, or its text by `getAnnouncementText`.
  - An `<h1>` that comes later than the page did not take the focus before. Now it takes it also from a field that had it when the user left the last page: a filter that is focused before the first record of its list opens, a search box that opens its page as the user tabs to it. Focus the filter after the navigation, and open the page of the search box at the first letter.
  - A page that a dialog makes `inert` as it opens is announced by its title, unless the dialog has an `<h1>`.

## 0.31.1

### Patch Changes

- Updated dependencies [[`eab54b4`](https://github.com/greydragon888/real-router/commit/eab54b43c8c4e58e80baf17f7e9a9675b7890f92)]:
  - @real-router/sources@0.22.0

## 0.31.0

### Minor Changes

- [#3489](https://github.com/greydragon888/real-router/pull/3489) [`87f963f`](https://github.com/greydragon888/real-router/commit/87f963f21684596487b978a1898191c757dddb3c) Thanks [@greydragon888](https://github.com/greydragon888)! - `<navigation-announcer>` announces the page that a link opens after a first page that did not open ([#3364](https://github.com/greydragon888/real-router/issues/3364))

  A guard can refuse the first page, or no route can match its address under `allowNotFound: false`. The application renders then over a router that runs and shows no page, and a link opens one. The announcer took that page for the page load: it said nothing, and the focus did not move to the `<h1>`.

  - The page load is the page that `start()` opens, or the one that a guard sends it to. It is not announced, as before.
  - When that page does not open, the next one is a navigation, whoever opens it: a link, the application, `navigateToNotFound(path)`. It is announced, and its `<h1>` takes the focus, as after any link.
  - Another `start()` after the failure loads the page anew, and its page is not announced.

  **Breaking Change:** a page that the application itself opens after the failure is announced, too.

  - On a login page that `router.navigate("login")` opens then, the `<h1>` takes the focus from a field with `autofocus`. To leave the focus in the field, redirect in the guard, or open the page with `router.start("/login")`.
  - The page that a `start` interceptor opens by a second `next()` is announced, though `start()` ends with it. To keep it silent, redirect in the guard; for an address that no route matches, ask `api.matchPath(path)` first and call `next()` once.

## 0.30.1

### Patch Changes

- [#3485](https://github.com/greydragon888/real-router/pull/3485) [`f238077`](https://github.com/greydragon888/real-router/commit/f238077179c26e20a73c13cdcba1b7cd71160ff9) Thanks [@greydragon888](https://github.com/greydragon888)! - An `effect()` that navigates does not run again for what an exit handler reads ([#3463](https://github.com/greydragon888/real-router/issues/3463))

  The signals that a handler of `injectRouteExit` read became dependencies of the `effect()` that had called `router.navigate()`. A handler that counts the saves under way with `saves.set(saves() + 1)`, and back as they end, made that effect run again and again. What a handler reads is no longer a dependency of the effect.

## 0.30.0

### Minor Changes

- [#3482](https://github.com/greydragon888/real-router/pull/3482) [`2ea8d33`](https://github.com/greydragon888/real-router/commit/2ea8d33c5da42e30fa32d9666de96c174dc711d2) Thanks [@greydragon888](https://github.com/greydragon888)! - `<navigation-announcer>` announces new pages only, and the field that the user is changing keeps the focus ([#3349](https://github.com/greydragon888/real-router/issues/3349))

  It took each navigation for a new page: the first `<h1>` got the focus, unless its text had just been announced. A search field that writes `?q=` as the user types kept the "c" of "cart", a `<select>` that sorts a list lost the focus, and a hash that `scrollSpy` wrote took it out of the field that the user was in.

  - A new page is another route, or another path of the same route. It is announced, and its `<h1>` takes the focus, as before.
  - When a field or a `<select>` that the user is changing opens a new page, as the search box of a header does, the page is announced and the focus stays in the field. Enter, or a click outside of it, ends the change: a page that opens after that has the focus on its `<h1>`.
  - `getAnnouncementText` gets the state of the moment. A page that writes its query as it opens is announced once, with the query, and a page left within two frames is not announced.

  **Breaking Change:** a navigation that changes the query or the hash alone, or goes to the page shown again with `reload` or `force`, is not announced, does not call `getAnnouncementText` and moves no focus.

  - To tell of page 2, of a new order or of the number of results, write it into a `role="status"` element of your own.
  - A button that goes, or gets `disabled`, together with the old content takes the focus along: "Next" on the last page, "Retry" after a failure. Move the focus to the `<h1>` yourself, or keep the button and set `aria-disabled`.
  - So does the field that opened a page when its panel closes after that.

### Patch Changes

- [#3482](https://github.com/greydragon888/real-router/pull/3482) [`2ea8d33`](https://github.com/greydragon888/real-router/commit/2ea8d33c5da42e30fa32d9666de96c174dc711d2) Thanks [@greydragon888](https://github.com/greydragon888)! - The `scrollSpy` of `provideRealRouter` takes `/guide/` and `/guide` for one page ([#3349](https://github.com/greydragon888/real-router/issues/3349))

  `trailingSlash: "preserve"`, the default, keeps the slash of the address that is opened, and the router prints none when the app navigates. So the first change of the query looked like a move to another page. The spy forgot the section that the user was on, and the hash could name another one: when the user came back to a tab whose list the new query had sorted, for one.

## 0.29.2

### Patch Changes

- [#3471](https://github.com/greydragon888/real-router/pull/3471) [`a9f3f82`](https://github.com/greydragon888/real-router/commit/a9f3f82da246a5b6d9c57c86b013c82e00f7b0e3) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollSpy` follows the scroll box of the page, the tab or the dialog that the app shows now ([#3346](https://github.com/greydragon888/real-router/issues/3346))

  - **With a scroll box of its own on each page**, as with `scrollContainer: () => document.querySelector("main")`, the URL kept a section of the page before, `/about#home-5`, and did not follow the reader on the next one. The spy now goes over to the box that the function names, and the next page gets the hashes that it gets when it is opened directly: also when its box comes with the data, when the page before leaves with an animation, and when it has no box and scrolls the window. Tabs that unmount their boxes, or hide them with `hidden` or `display: none`, are followed as well. Where two boxes both stay on the screen, as two panes do or tabs that hide with `visibility: hidden`, the spy goes over with the reader's next scroll at the latest.
  - **While a dialog or a panel with a scroll box of its own is open** and the function names it, the sections that the reader comes to in it get into the URL. Once it has closed, the URL names the section of the page again; only a page that scrolls the window and has no section at all keeps the one of the dialog, as before. A tab that was hidden names its section again when it comes back, and has no hash if it had none.
  - At a URL that no route matches the spy tried to write a hash, and the app got a navigation error, which `<router-error-boundary>` showed. It writes nothing there now.
  - An element that has left the page counts as `null`, that is as the window, for `scrollRestoration` too. When the function still answered with such a box, the next page was not scrolled to its top.
  - **With `scrollRestoration`, a link that closes a panel with a path and a scroll box of its own opens the page at its top.** The link takes the hash of the address along, and that one names a section of the panel now. Close the panel by going back, or by a link with `[routeOptions]="{ replace: true }"`, and the page stays where it was.
  - `scrollContainer` is called more often: at each look at the page, after each navigation, when its box comes on the screen or leaves it, and at each `scroll` event of another box. Keep it cheap, as a `querySelector` is, and let it name the box of the page alone: `document.querySelector(".scroll")` also finds a side bar of that class that stands first in the document. It is called on a page without the box, too, and should answer `null` there: an error that it throws is an uncaught one.
  - The hashes of these pages are commits of the router, as all others are: with `viewTransitions` each runs a transition, and with a `<navigation-announcer>` one that comes seven seconds or more after the last announcement moves the focus to the `<h1>` ([#3349](https://github.com/greydragon888/real-router/issues/3349)).
  - Not covered yet: an app that keeps the box in a variable that nothing clears, and a reader who goes on less than 250 ms after the data have brought it. The next page then keeps the hash of the page before last until the reader goes to another one ([#3462](https://github.com/greydragon888/real-router/issues/3462)).
  - The spy is about 1.2 kB larger (minified, brotli).

## 0.29.1

### Patch Changes

- [#3465](https://github.com/greydragon888/real-router/pull/3465) [`dfff4d1`](https://github.com/greydragon888/real-router/commit/dfff4d1e4238cde2d98c15154f766f4dd05dbc6f) Thanks [@greydragon888](https://github.com/greydragon888)! - `injectRouteExit` runs only for a component that has been rendered ([#3447](https://github.com/greydragon888/real-router/issues/3447))

  A page that calls `injectRouteExit` and sends the visitor on from its constructor, as in "not signed in, go to login", ran its own exit handler before Angular had created its view. A handler that reads `viewChild.required()` threw `NG0951` there, the router refused the redirect, and the visitor stayed on the page.

  - The handler of a component or a directive now runs for a leave that begins once Angular has rendered it. A page that is left earlier runs nothing, so its handler no longer refuses or delays the redirect. That covers a redirect from the constructor of the page, from `ngOnInit`, `ngAfterViewInit` or an `effect()` as the page opens, and from those of a component inside it. A redirect from `afterNextRender()` or later runs the handler, as before.
  - A layout that opens together with its page, at the URL the app opens at or in a section that a link opens, does not hear such a redirect either.
  - A page that an error in its constructor, or in the constructor of a component inside it, keeps off the screen no longer holds the visitor.
  - Three kinds of component on the page run their handler from the next task on at the latest, and no longer at once: one that an error, or a `detach()` above it, keeps Angular from rendering; one that the app renders with a `detectChanges()` of its own; and one that calls `injectRouteExit` when it is already on the page.
  - On the server the handler of a component or a directive does not run. A call anywhere else, in a root service for example, works as before.
  - A test renders a component before it leaves the page: `fixture.detectChanges()`.

## 0.29.0

### Minor Changes

- [#3436](https://github.com/greydragon888/real-router/pull/3436) [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf) Thanks [@greydragon888](https://github.com/greydragon888)! - The adapter needs Angular 22.1.3 or later ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  **Breaking Change:** the peer dependencies are `@angular/core` and `@angular/common` `>=22.1.3`, where they were `>=22.0.0`. `<route-view>` now removes a page as the router leaves it. Before 22.1.3 an effect that removes its own page fails inside Angular (`view[EFFECTS] is not iterable`), and a page that navigates from an effect does just that.

  **Migration:** `ng update @angular/cli@^22 @angular/core@^22`. An application that stays on an earlier release keeps `@real-router/angular` 0.28.

- [#3443](https://github.com/greydragon888/real-router/pull/3443) [`a1dd931`](https://github.com/greydragon888/real-router/commit/a1dd9317494ae7508b07181759a9c67ab995773a) Thanks [@greydragon888](https://github.com/greydragon888)! - `<route-view>` shows `routeNotFound` ahead of `routeSelf` on a 404 ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  Both match there in a view whose `[routeNode]` follows the route. `routeSelf` came first, so such a view showed the index page of a section at an unknown URL when it had no `routeMatch`.

  - To show that page at an unknown URL, put it in `routeNotFound`.

### Patch Changes

- [#3436](https://github.com/greydragon888/real-router/pull/3436) [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf) Thanks [@greydragon888](https://github.com/greydragon888)! - An effect that has navigated no longer runs again because a link on the screen changed its state ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  `realLink` and `realLinkActive` read their signals inside the effect that made the navigation, so the effect came to depend on the links of the page. "Not signed in, go to login" then ran again as the visitor opened another page, and sent them back.

- [#3436](https://github.com/greydragon888/real-router/pull/3436) [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf) Thanks [@greydragon888](https://github.com/greydragon888)! - A page that the router has left runs for no other route, and `navigateToNotFound()` from a page shows `routeNotFound` ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  The router went to the not-found page at the same URL, and the screen kept the page that had found no record. A page of a nested `<route-view>` went, and left its layout empty. And when the visitor left a page, Angular ran its effects once more for the route of the next one: a page that looks its record up by `id` looked up the `id` of the next page, and sent the router to the not-found page if there was none. Now `<route-view>` stops a page as soon as the router leaves it, and opens the next one in a microtask behind the announcement of the navigation.

  - **A page keeps the route it was shown for** until it is gone: `injectRoute()` and `injectRouteNode()` answer with it in `ngOnDestroy`, and with the page's own route in its constructor.
  - **A page may send the visitor on as it opens**, from its constructor, `ngOnInit`, an effect or an `injectRouteEnter` handler. On a page that a link had opened, core refused that with `REENTRANT_NAVIGATION`. A component that stays on the screen, such as a layout or a page whose `id` has changed, still defers the call: `queueMicrotask(() => router.navigate("login"))`.
  - **On a server** a page that asks for the 404 is answered with the not-found page and the status of its `<http-status-code>`. The answer was 200 with the page itself, or with an empty layout where the page was in a nested `<route-view>`.
  - A page that redirects from its constructor at the URL the application opens at no longer stays beside the next one, and a page whose `ngOnDestroy` throws no longer keeps the next one from opening.
  - `injectRouteEnter()` no longer depends on what else reads the route. It runs for the navigation that opened the page, and in a component created on the page later, such as a dialog, as that one is created.
  - A `<route-view>` whose `[routeNode]` follows the route shows `routeNotFound` on a 404. The page of the section stayed there under `Segment contains invalid characters`.
  - Two pages that send the visitor to each other as they open stop after thirty redirects in a row: the view is empty until the next navigation, and an error names the route. At the URL the application opens at, Angular itself ends them, with `NG0103`. When one of the two waits first, for an `await` or an async guard, nothing stops them.

  What an application or its tests may have to change:

  - Straight after `router.navigate()` returns, a view that changes its page is empty. Read the DOM after `await router.navigate(…)`, and what a page starts as it opens, such as the answer of a mocked request, after `await fixture.whenStable()`.
  - A `router.subscribe()` listener that reads the DOM finds the page before or an empty view, and `document.title` is still that of the page before. Let it wait for a microtask, and one added ahead of `provideRealRouter` for a task.
  - An effect of a page that has not run yet when the visitor leaves does not run. Save a draft in the handler, not in the effect.
  - A `<route-view>` without `routeNotFound` is empty when its page asks for the 404, as at any URL the router does not know.
  - An answer that comes after the visitor has left the page opens the 404 over the next one, where it went unseen before. Compare `router.getState()?.path` with the path of the request before calling `navigateToNotFound()`.
  - After `force: true` onto the page shown and after `replace()` of the route table, `injectRoute()` updates, as after any other navigation, and `injectRouteEnter()` with `skipSameRoute: false` runs for the `force`. An effect that reads the route and itself makes such a call no longer stops: let it read the path through a `computed`.
  - A `replace()` of the route table that drops the route of the page shown puts `routeNotFound` on the screen until the next navigation lands. To keep the page, leave its route in the new table.
  - After `force: true` onto the page shown, what a loader of `@real-router/ssr-data-plugin` published in `routeState().route.context` is gone until it runs again, as after a `reload`. Call `invalidate(router, "data")` ahead of the navigation.
  - A page shown by an `@if` or `@switch` of your own can run once more for the route of the next page, when it reads the route from another source than the condition does. The 404 it asks for then covers the next page, where it went unseen before. Read both from one source, or show the page with `<route-view>`.
  - A handler that runs in the injection context of its own component, `runInInjectionContext(this.injector, …)`, and both navigates and aborts a request there, navigates outside of it.

- Updated dependencies [[`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf), [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf), [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf)]:
  - @real-router/core@0.193.1
  - @real-router/sources@0.21.0

## 0.28.3

### Patch Changes

- [#3439](https://github.com/greydragon888/real-router/pull/3439) [`e69e605`](https://github.com/greydragon888/real-router/commit/e69e6055185fc2d77518c0f7943e0d1f1af1d95f) Thanks [@greydragon888](https://github.com/greydragon888)! - `provideRealRouter(router, { scrollSpy })` names the section on the screen while the page keeps changing, too ([#3428](https://github.com/greydragon888/real-router/issues/3428))

  - **Beside something that never stops changing**, an `@for` over a log or a reply that streams in, say, no section of the next page was active for as long as it changed, however far the reader scrolled: the spy looked for new headings only once the page had not changed for 250 ms. It now finds them within 250 ms, and looks for them again before it names a section. A page that is drawn anew all the time is followed as well.
  - **After a link that names no section**, such as a `realLink` with `hash=""`, no entry became active if an element that `selector` matches came right before the spy looked, about 0.7 s after the click, and soon went, or was drawn anew all the time, or if a log beside the text kept scrolling its own box. The same happened to a reader who had scrolled past a heading when the page added another one far below right after that. The section is named now.
  - An element around the page (`<main id="content">` under the selector `[id]`) no longer gets into the URL when the reader scrolls right after a redraw, nor when the last element with an `id` is not rendered, as a closed `<dialog>` or a data `<script>` is not.
  - A section that is drawn anew under the same `id` counts as the same one. A heading that the page adds below the current section waits for the reader to scroll; it used to take over once the page was quiet. One that stands nearer to the top of the active zone, inside the current box or in a column beside it still takes over. So a title beside the text that `selector` matches, such as the heading of a floating table of contents, can stay the current section until then: keep it out of `selector`.
  - After a link without a `hash` the spy now waits until the page has come to rest, as it does after the others. The first section gets into the URL up to 0.4 s later: in about 0.65 s instead of 0.4 s on a page that nothing scrolls. A reader who starts to scroll up within that time gets the section once the scroll stops.
  - While the page keeps changing, the spy reads it about four times a second, and more often where sections come and go: each time it calls `scrollContainer` and looks for `selector`. An element without an `id` no longer keeps the section below it out of the URL.
  - The spy is about 0.4 kB larger (minified, brotli).

## 0.28.2

### Patch Changes

- [#3419](https://github.com/greydragon888/real-router/pull/3419) [`74b6491`](https://github.com/greydragon888/real-router/commit/74b649148e1e764fff589df9fe59721c66180eb1) Thanks [@greydragon888](https://github.com/greydragon888)! - `provideRealRouter(router, { scrollSpy })` keeps the section that a link or an address names, and names the section on the screen after a link that names none ([#3369](https://github.com/greydragon888/real-router/issues/3369), [#3370](https://github.com/greydragon888/real-router/issues/3370))

  - **A click on an entry of the table of contents could make another entry active**, and so could opening the address of a section: the next heading took over when sections are short, and the last sections of a page lost to the one before them. The section that a `realLink` with a `hash`, or an opened address, names now stays in the URL and stays active until the reader scrolls. It can be any element with that `id` that is not hidden, whether or not `selector` matches it.
  - **After a link that names no section**, such as a `realLink` with `hash=""` or an outdated `hash`, no entry was active until the reader reached the next section. The section in the active zone is now named once the page has come to rest, also when the new page puts new ids on the headings of the old one. The section that a reader scrolls to while a guard holds a navigation is no longer lost either.
  - **A hash that no element of the page has is now replaced after such a link too**, about 0.7 s after the click, if an anchor stands in the active zone. A link to `#signup` that only opens a dialog loses its hash that way. Give the dialog the `id`, and the hash stays until the reader scrolls. Until now such a hash was replaced on a page opened at it, and after a link that scrolled the page.
  - Once the reader scrolls, the next section takes over as soon as the current one has left the active zone. It was named late, or not at all, when its heading had been in the zone before that, or had gone by in one jump (End, Page Down). An element around the current section (`<main id="content">` under the selector `[id]`) and a title that stands still while the page scrolls no longer take over.
  - With `scrollRestoration`, a link that changes only the query no longer moves the hash to the next section when sections are short.
  - An outdated hash is replaced later than before: in about 0.7 s instead of 0.2 s on a page opened at it, and instead of 0.4 s after a link that scrolls the page. A scroll that begins within half a second of opening a page at a hash is followed once it has stopped.
  - The spy is about 1.6 kB larger (minified, brotli).

## 0.28.1

### Patch Changes

- [#3398](https://github.com/greydragon888/real-router/pull/3398) [`c558afb`](https://github.com/greydragon888/real-router/commit/c558afbf4d2552886d225e03d83564b90f20e27d) Thanks [@greydragon888](https://github.com/greydragon888)! - With the `scrollRestoration` option of `provideRealRouter()`, a page opened in a background tab no longer takes the position of the page before it ([#512](https://github.com/greydragon888/real-router/issues/512))

  A browser draws no frames in a background tab, so a page that the app opens there, as on a sign-out timer, is not scrolled to its place yet. When the document was reloaded or left at that moment, the position of the page before was saved under the new page too. With `navigation-plugin` and a router that starts after the bootstrap, as under `provideClientRouter()`, the new page then opened scrolled to it after the reload or Back. A position is now saved only for the page that it belongs to.

## 0.28.0

### Minor Changes

- [#3362](https://github.com/greydragon888/real-router/pull/3362) [`b7515fe`](https://github.com/greydragon888/real-router/commit/b7515feb529ae0a7fb12f55c7382fb837a5bfde5) Thanks [@greydragon888](https://github.com/greydragon888)! - `provideClientRouter()` boots the application when its first page does not open ([#3294](https://github.com/greydragon888/real-router/issues/3294))

  A guard that refused the first page in the browser made `bootstrapApplication()` reject, and the application did not start. It now renders over a router that runs and shows no page, and a link, Back or `router.navigate("login")` opens one. The same holds when no route matches the address under `allowNotFound: false`, and when a guard or a route's codec throws. A refusal writes nothing; an error that a guard or a codec threw goes to the router's logger as `[angular] the first page did not open`.

  **Breaking Change:**

  - A `catch` on `bootstrapApplication()` does not hear of such a page. Listen to `onTransitionError`, or ask `router.getState()`.
  - The application can render before the router shows a page. `injectRoute()`, `injectRouteEnter()` and `injectDeferred()` throw then, so a root component that calls one still fails the bootstrap, now with that error. Read the page there through `injectRouteNode("")`, whose `route` may be `undefined`.
  - `startServerRouter()` resolves when a guard redirects by `router.navigate("login")`, and the server renders the login page at the address the request asked for. It rejected with `CANCELLED`. To answer with an HTTP redirect, let the guard refuse, and redirect where the server handles that rejection.

  State from the server that does not parse, and a loader that fails after its page opened, reject the bootstrap as before.

  Update `@real-router/core` along with this package: over earlier versions both functions reject as before.

### Patch Changes

- Updated dependencies [[`b7515fe`](https://github.com/greydragon888/real-router/commit/b7515feb529ae0a7fb12f55c7382fb837a5bfde5), [`b7515fe`](https://github.com/greydragon888/real-router/commit/b7515feb529ae0a7fb12f55c7382fb837a5bfde5)]:
  - @real-router/core@0.191.0
  - @real-router/ssr-utils@0.11.0

## 0.27.1

### Patch Changes

- [#3347](https://github.com/greydragon888/real-router/pull/3347) [`2c4fea7`](https://github.com/greydragon888/real-router/commit/2c4fea7004777e3759652ca947176c8e5919ce50) Thanks [@greydragon888](https://github.com/greydragon888)! - `<navigation-announcer>` follows its `[prefix]` and `[getAnnouncementText]` bindings ([#3335](https://github.com/greydragon888/real-router/issues/3335))

  - The component read both inputs once, when it was created. A binding that changed later, as with the language, had no effect, and every page was still announced in the old one. Both are now read at each announcement, so even one that is already waiting has the new text. An `@if` that was there to create the component again is no longer needed.
  - A page opened right after the component is created is announced once the first 100 ms are over. Its text is now written at that moment, with the heading that the page has then. When several pages wait, `getAnnouncementText` is called for the last one only.
  - Within seven seconds of an announcement, another `prefix` or `getAnnouncementText` can give the same page another text, as after a language switch. The next change of the query or of the hash then announces the page again and moves the focus to its heading.

## 0.27.0

### Minor Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `<router-error-boundary>` gives the error template and `(onError)` the error as it was thrown ([#3088](https://github.com/greydragon888/real-router/issues/3088))

  **Breaking Change:** `ErrorContext.$implicit` and the `error` of the `onError` payload were typed `RouterError` and are `RouterError | Error`; so is the `error` of the re-exported `RouterErrorSnapshot`, beside its `null`. `@real-router/core` now hands on what was thrown: when a `canActivate` guard throws an `AuthError`, the boundary gets it as it is, where it got a `RouterError` coded `CANNOT_ACTIVATE`. A handler that reads `payload.error.code`, or declares `error: RouterError`, stops compiling, unless `strictTemplates` is off.

  A template keeps compiling: `let-error` is `any` there, and `{{ error.code }}` renders nothing for an error without a `code`. Look for it by hand.

  - The template is also shown for a navigation that fails before its transition starts, such as a `forwardTo` callback that throws or `navigateToDefault()` with no default route. The payload's `toRoute` is `null` then.

  **Migration:**

  ```diff
  + import { RouterError } from "@real-router/core";

    template: `
      <router-error-boundary [errorTemplate]="errorTpl"></router-error-boundary>
      <ng-template #errorTpl let-error>
  -     <p>{{ error.code }}</p>
  +     <p>{{ labelOf(error) }}</p>
      </ng-template>
    `,

  + labelOf(error: RouterError | Error): string {
  +   return error instanceof RouterError ? error.code : error.name;
  + }
  ```

### Patch Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `realLink` removes an `href` it can no longer build, and logs the error ([#2853](https://github.com/greydragon888/real-router/issues/2853))

  - An `<a realLink>` whose URL stopped being buildable, when its `routeParams` lost a path param for one, kept the `href` of its previous target. The attribute is removed now, and comes back with the next URL that can be built. An anchor without an `href` takes no focus.
  - The console said `Route "user" is not defined` for any URL that could not be built. It says so only about a route the router does not have now. For any other cause it logs `[real-router] The href of route "user" could not be built. The element will render without an href attribute.` with the error.
  - Without a URL plugin, an anchor whose click fails got the path of the route it names. It gets no `href` now, and the cause is logged: a query param in `routeParams`, which belongs in `routeSearch`, a `forwardTo` callback that throws or returns something other than the name of a route, or a forward to a route whose URL cannot be built.

  A test that fails on any `console.error` can now fail on the anchors of the last item.

- Updated dependencies [[`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2)]:
  - @real-router/ssr-utils@0.10.0
  - @real-router/core@0.190.0
  - @real-router/sources@0.20.0

## 0.26.2

### Patch Changes

- [#3333](https://github.com/greydragon888/real-router/pull/3333) [`d50c06b`](https://github.com/greydragon888/real-router/commit/d50c06bf9d6cc233b377d9a0440675c91456457f) Thanks [@greydragon888](https://github.com/greydragon888)! - Of two `realLink`s that open in this tab, one inside the other, only the inner one opens its route ([#3328](https://github.com/greydragon888/real-router/issues/3328))

  - A click on the inner link opened both routes, the outer one last, so the page ended there.
  - A click event is taken once, by one link. A test that sends the same event object again opens nothing the second time: make an object for each click.

## 0.26.1

### Patch Changes

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove code in the DOM helpers that no use of the adapter reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - The `RealLink` warning about a router this copy of core did not build no longer catches a throw from reading the router's brand.
  - The accessibility attributes `RealLinkActive` sets no longer guard against a missing element: the directive always gets its host element.
  - `NavigationAnnouncer` no longer stamps a generation on `<html>` and on its region, and its teardown no longer guards a second call: each component releases the region it captured, once.
  - The announcer region goes into `<body>` with no fallback to `<html>`: on a document without `<body>`, creating the region throws.
  - With `viewTransitions`, the helper no longer tracks whether the navigation succeeded: core aborts the leave signal of a navigation that does not succeed, and never of one that does.
  - With `scrollSpy`, the spy no longer checks for `document` or for an empty `selector`: `provideRealRouter` creates no spy for an empty `selector`, and the `IntersectionObserver` check covers a server.
  - With `scrollRestoration`, a replace is read from `transition.replace` alone: under `navigation-plugin` every `"replace"` navigation type comes with it.

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove code in the adapter's internal helpers that no use of the adapter reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - The signal bridge behind `injectRouteNode`, `injectIsActiveRoute`, `injectRouterTransition`, `RouterErrorBoundary` and the `ROUTE` token unsubscribes on destroy and no longer calls the source's `destroy()` inside a `try`/`finally`. `RealLink`, `RealLinkActive`, `RouteView` and the source `injectRoute` uses to commit its component tear down the same way. Every source they take is cached, its `destroy()` a no-op, or lazy, leaving the router with its last listener, so nothing a consumer sees changes.
  - `injectRouter`, `injectNavigator` and `injectRoute` throw outside a `provideRealRouter` context on the `null` Angular answers for a token no injector provides. A provider whose value is `undefined` no longer counts as a missing one.
  - The content-stable `routeParams` of `RealLink` and `RealLinkActive` no longer checks for a first value: two absent params compare equal on their own.

## 0.26.0

### Minor Changes

- [#3287](https://github.com/greydragon888/real-router/pull/3287) [`cd541cd`](https://github.com/greydragon888/real-router/commit/cd541cd63809f996c0aff1bd23ac51fbddb91718) Thanks [@greydragon888](https://github.com/greydragon888)! - Start the server render's router before Angular creates the application: `startServerRouter` and `provideClientRouter` in `@real-router/angular/ssr` replace `provideRealRouterFactory` ([#2891](https://github.com/greydragon888/real-router/issues/2891))

  - `startServerRouter(context, setup)` clones `setup.baseRouter`, starts the clone and resolves to the `ApplicationConfig` that provides it, which `main.server.ts` merges into the server's configuration. A render that serves a request starts the router at the request's path and query, with the request's `signal` as its `abortSignal` dependency, and writes the state it reached to `TransferState`. A render without one — the build's route extraction, its app shell and each `RenderMode.Prerender` page — starts it at `"/"` with `deps(null)`, so a prerendered page renders the page of `"/"`.
  - A start that rejects — a guard's refusal, a loader's not-found, redirect or timeout — rejects the promise with that same value before Angular creates the application, so no `ErrorHandler` of Angular's sees it.
  - A request that closed before the call rejects the promise with a `RouterError` coded `CANCELLED`, and no router is built for it. A client that goes away while the router starts stops the router, and the start rejects with `CANCELLED`. A client that goes away after the start leaves the router its state, and `abortSignal` aborts.
  - The router is disposed when Angular destroys the render's platform, whether its start resolved or rejected.
  - `provideClientRouter(setup)` is the browser's provider. It clones `baseRouter` with `deps` and `plugins`, hydrates from the state the server wrote to `TransferState`, or with none starts at the browser's address — under a URL plugin, as the plugin reads it, `base` included — and is disposed with the application. In a server render it can recognize — one `startServerRouter` serves, or one with a `REQUEST` — it throws.
  - New optional peer `@angular/ssr >=22.2.6`, the first release that handles the bootstrap function's rejection when the client has gone away before the render; before it, that rejection — `startServerRouter`'s among them — can reach `unhandledRejection`.

  **Breaking Change:** `provideRealRouterFactory`, `RealRouterFactoryOptions`, `RequestDepsFactory` and `RequestPluginsFactory` are removed. The server and the browser each take their own plugin list, so the `plugins(request)` form is gone; the browser's `deps` is a value, and the server's need not return `abortSignal`: the request's `signal` replaces it. `scrollRestoration`, `scrollSpy` and `viewTransitions` go to `provideClientRouter`. Provide it in `main.ts` only, not in the configuration `main.ts` and `main.server.ts` share.

  **Migration:**

  ```ts
  // app.config.ts, the configuration main.ts and main.server.ts share:
  // remove provideRealRouterFactory({ baseRouter, plugins, deps })

  // main.server.ts
  const bootstrap = async (context: BootstrapContext) =>
    bootstrapApplication(
      App,
      mergeApplicationConfig(
        serverConfig,
        await startServerRouter(context, {
          baseRouter,
          plugins: [ssrDataPluginFactory(loaders)],
          deps: (request) => ({
            currentUser: readUser(request?.headers.get("cookie")),
          }),
        }),
      ),
      context,
    );

  export default bootstrap;

  // main.ts
  bootstrapApplication(
    App,
    mergeApplicationConfig(appConfig, {
      providers: [
        provideClientRouter({
          baseRouter,
          plugins: [browserPluginFactory(), ssrDataPluginFactory(loaders)],
          deps: { currentUser: readUser(document.cookie) },
        }),
      ],
    }),
  );
  ```

### Patch Changes

- Updated dependencies [[`cd541cd`](https://github.com/greydragon888/real-router/commit/cd541cd63809f996c0aff1bd23ac51fbddb91718), [`cd541cd`](https://github.com/greydragon888/real-router/commit/cd541cd63809f996c0aff1bd23ac51fbddb91718)]:
  - @real-router/core@0.188.0
  - @real-router/ssr-utils@0.9.0

## 0.25.4

### Patch Changes

- [#3259](https://github.com/greydragon888/real-router/pull/3259) [`b413bef`](https://github.com/greydragon888/real-router/commit/b413bef8299ac4e633ace13298537f62785bf937) Thanks [@greydragon888](https://github.com/greydragon888)! - Complete hydration after the application's first render ([#3234](https://github.com/greydragon888/real-router/issues/3234))

  - `provideRealRouter` and `provideRealRouterFactory` call `router.completeHydration?.()` after the first render, in `afterNextRender`. `@real-router/ssr-utils`' `hydrateRouter` adds that member when the address shows another state than the server rendered, and the call moves the router to the state the address shows. The step's body runs a microtask after the call, so a commit which triggers `appRef.tick()` does not run inside the render pass (NG0101). A router without the member is not affected, and on the server the callback does not run.
  - `NavigationAnnouncer` and the view transitions treat the commit that completes hydration on the server's page as part of the page load: it is neither announced nor animated. A step to another page is announced and animated as any navigation is.
  - Scroll restoration captures no position on the commit that completes hydration: the position on screen belongs to the entry the browser opened. Until then, a navigation away from the state the server rendered, and a `pagehide`, save the position under that entry as well as under the server's path.

- Updated dependencies [[`b413bef`](https://github.com/greydragon888/real-router/commit/b413bef8299ac4e633ace13298537f62785bf937)]:
  - @real-router/ssr-utils@0.8.0

## 0.25.3

### Patch Changes

- Updated dependencies [[`de90d87`](https://github.com/greydragon888/real-router/commit/de90d87cba9dbe3a82403eeedca51eeabf2e8ddf)]:
  - @real-router/sources@0.19.0

## 0.25.2

### Patch Changes

- Updated dependencies [[`2d543b7`](https://github.com/greydragon888/real-router/commit/2d543b7094e4f3bfba61251a84249bc174ee557c)]:
  - @real-router/sources@0.18.0

## 0.25.1

### Patch Changes

- [#3092](https://github.com/greydragon888/real-router/pull/3092) [`3c90943`](https://github.com/greydragon888/real-router/commit/3c909435bd0d41ec21aaeb070c4baddb8a5a7e37) Thanks [@greydragon888](https://github.com/greydragon888)! - Reorder relative imports of `injectNavigator`, `injectRoute` and `injectRouter` for `eslint-plugin-import-x` 4.19; behavior is unchanged ([#3089](https://github.com/greydragon888/real-router/issues/3089))

  The import from `../providers` now comes before the sibling imports.

- Updated dependencies [[`3c90943`](https://github.com/greydragon888/real-router/commit/3c909435bd0d41ec21aaeb070c4baddb8a5a7e37)]:
  - @real-router/core@0.173.2

## 0.25.0

### Minor Changes

- [#3046](https://github.com/greydragon888/real-router/pull/3046) [`b4fb7c5`](https://github.com/greydragon888/real-router/commit/b4fb7c570fe4c32ff64a460d57ce05a8066c8c59) Thanks [@greydragon888](https://github.com/greydragon888)! - Move the fragment when an `<a realLink [hash]>` prints the page's URL with other values ([#3040](https://github.com/greydragon888/real-router/issues/3040))

  An `<a realLink [hash]>` to the page the router shows, asking for another fragment without `force: true` or `reload: true` in `routeOptions`, did not move the fragment when its values differed from the page's but printed the same URL — for example an empty array under any `arrayFormat`, `null` under `nullFormat: "hidden"`, a query key a plugin injects such as a persistent param, or the parent of an index route at the page's URL. Core refused the navigation as `SAME_STATES`: `RealLink` swallowed the rejection, and only error observers saw it — `RouterErrorBoundary` rendered its fallback, a plugin's `onTransitionError` received it. Such a click now re-commits the page with the new fragment and `force: true, hashChange: true`, and reports no error.

  **BREAKING CHANGE:** the bypass on such a click commits the page's name, params and query, not the link's. Before this change a bypass always carried the query the link was checked against. Nothing to migrate: the click was refused before.

  - Unchanged: a link whose values match the page, a link whose `routeOptions` carry `force: true` or `reload: true`, and a link on a 404 page.
  - `force` and `hashChange` are defined on the navigation options as `hash` is ([#2141](https://github.com/greydragon888/real-router/issues/2141)), so an accessor on `Object.prototype` can neither swallow them nor make the click throw.

## 0.24.14

### Patch Changes

- Updated dependencies [[`c42b364`](https://github.com/greydragon888/real-router/commit/c42b364b25e08edcfb12ee9b8b667e3978686425), [`c42b364`](https://github.com/greydragon888/real-router/commit/c42b364b25e08edcfb12ee9b8b667e3978686425)]:
  - @real-router/core@0.172.0
  - @real-router/ssr-utils@0.7.0

## 0.24.13

### Patch Changes

- Updated dependencies [[`af793d0`](https://github.com/greydragon888/real-router/commit/af793d00c2186938f44963662677519c7b68c1c5)]:
  - @real-router/ssr-utils@0.6.0

## 0.24.12

### Patch Changes

- Updated dependencies [[`5a41522`](https://github.com/greydragon888/real-router/commit/5a41522698f7e08132efe5f932f1dcd9591e39ae), [`5a41522`](https://github.com/greydragon888/real-router/commit/5a41522698f7e08132efe5f932f1dcd9591e39ae)]:
  - @real-router/core@0.171.0
  - @real-router/ssr-utils@0.5.0

## 0.24.11

### Patch Changes

- Updated dependencies [[`457cfcf`](https://github.com/greydragon888/real-router/commit/457cfcfa5936bb7a37001e5e908be4089d3b0aee)]:
  - @real-router/ssr-utils@0.4.0

## 0.24.10

### Patch Changes

- Updated dependencies [[`1e507e0`](https://github.com/greydragon888/real-router/commit/1e507e035dd898e4b22fc574277cd563446427ae)]:
  - @real-router/sources@0.17.0

## 0.24.9

### Patch Changes

- Updated dependencies [[`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265), [`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265)]:
  - @real-router/core@0.158.0
  - @real-router/sources@0.16.0

## 0.24.8

### Patch Changes

- [#2914](https://github.com/greydragon888/real-router/pull/2914) [`6c94619`](https://github.com/greydragon888/real-router/commit/6c94619efe5248b3c4e8c24cb2a7c7b1663d4c3d) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollRestoration` restores the saved position on Back and Forward under `@real-router/browser-plugin` and `@real-router/memory-plugin` ([#2912](https://github.com/greydragon888/real-router/issues/2912))

  `mode: "restore"`, the default, read a step through history only from `state.context.navigation`, which `@real-router/navigation-plugin` alone writes. browser-plugin and memory-plugin commit a step as a replace, so under them Back and Forward — memory-plugin's `back()`, `forward()` and `go()` — took the replace skip and left the scroll where the page being left had it. The utility now also reads `state.context.browser.source` and `state.context.memory.direction`, and restores the position saved for the location, or the top when none is saved.

  - Under browser-plugin, a fragment navigation — an in-page anchor, `location.hash = …` — and Back from its entry onto the page it was made on still leave the scroll where it is. When that Back is the second of two quick Backs across the entry, pressed while an async guard of the landing route holds the first, it restores the page's saved position.
  - Without a `scrollContainer`, a restore is re-applied on each frame, for at most ten more, until the page is tall enough to hold the position, instead of one write that clamps short while the page still grows. A scroll the user makes during those frames is overridden.
  - A container restore stops at the first frame where the container can hold the position. A `behavior: "smooth"` restore into a container that already can writes once, instead of on every frame of the budget.
  - A navigation that commits while a restore is pending retires it, before its first write too, unless it is a replace on the same route that neither steps through history nor reloads — a scroll-spy update, a query synced into the URL. A push used to leave a container restore running, and it wrote the previous route's position onto the new page once that page grew.
  - Under jsdom, which lays nothing out, a restore of a saved position above 1 px calls `scrollTo` on each of up to 11 frames instead of once — a window restore, and an instant container restore whose stubbed `scrollTo` sets `scrollTop` to it. A test counting the calls sees it; stubbing `scrollHeight` and `clientHeight` so that the target can hold the position brings it back to one call.

  Under `@real-router/hash-plugin`, Back and Forward still leave the scroll where it was: the plugin publishes no step through history.

## 0.24.7

### Patch Changes

- [#2888](https://github.com/greydragon888/real-router/pull/2888) [`f4d68e9`](https://github.com/greydragon888/real-router/commit/f4d68e9c760568baf7a39c36713b4a90ddd9837e) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` labels the navigation after a URL plugin's return `forward` ([#2879](https://github.com/greydragon888/real-router/issues/2879))

  A URL plugin now holds the write of a navigation that commits while the plugin's return travels, so that return's `popstate` finds another address than the router's and arms the tracker's flag, with no transition behind it. The tracker spends such a flag when the next transition starts at the router's address: `<html data-nav-direction>` reads `forward` there, not `back`. A flag a transition's end passes on is left alone, so a Back replayed after another keeps `back`. Upgrade together with the URL plugin.

## 0.24.6

### Patch Changes

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - Announce the first navigation after `<navigation-announcer>` is created ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  The announcer leaves out the initial page load — the commit of `router.start()` on a router that had committed nothing when the announcer was created. It skipped the first navigation it observed instead, so with the router started before bootstrap or in an app initializer, the first navigation after `NavigationAnnouncer` was created was never announced. A `start()` after `stop()` on a router that had committed by then changes the page without a load, and is still announced. The same class of defect as [#2796](https://github.com/greydragon888/real-router/issues/2796).

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` labels a Back pressed while another is held `back` ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  A `popstate` that arrives while a transition is in flight belongs to the traversal a URL plugin starts after that transition. When the held transition left after it, or a navigation to another address was refused in the meantime, that `popstate`'s flag was spent, and its traversal landed labelled `forward`. Each traversal keeps its own flag now: the transition in flight spends only its own, and a refusal spends the waiting one unless it names another address. The same class of defect as [#2796](https://github.com/greydragon888/real-router/issues/2796).

  A Back that waits behind one a guard refuses or cancels quietly is dropped when the URL plugin returns to the entry the router shows, and its flag ends with that return: the next navigation is labelled `forward`. Before, a Back that waited behind a refused one left the next navigation labelled `back`.

- Updated dependencies [[`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c), [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c)]:
  - @real-router/core@0.151.0

## 0.24.5

### Patch Changes

- [#2783](https://github.com/greydragon888/real-router/pull/2783) [`9213241`](https://github.com/greydragon888/real-router/commit/9213241980e2a73002420032ab4a1760d85e6db1) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` keeps the transition in flight through a refusal that starts no transition ([#2779](https://github.com/greydragon888/real-router/issues/2779))

  Core reports a navigation it refuses before starting one (`SAME_STATES` or `ROUTE_NOT_FOUND`, for instance) on `TRANSITION_ERROR`, and may do so while another transition is in flight. The tracker read any `TRANSITION_ERROR` as the end of the transition in flight, so a Back was published as `<html data-nav-direction="forward">` when such a refusal came in while an async `canDeactivate` guard held the Back, or while a navigation the Back then cancelled was in flight. It now settles on an error only when it is the transition's own, the one whose `toState` carries that transition's `context`; with no transition in flight every error settles, as before.

  When a listener registered before the tracker ends a transition inside `TRANSITION_START` — by aborting its signal or stopping the router — the tracker hears the end before the start and takes the transition to be in flight until the next navigation, as before. An unrelated refusal no longer cuts that short.

- Updated dependencies [[`9213241`](https://github.com/greydragon888/real-router/commit/9213241980e2a73002420032ab4a1760d85e6db1)]:
  - @real-router/sources@0.15.1

## 0.24.4

### Patch Changes

- [#2759](https://github.com/greydragon888/real-router/pull/2759) [`53a724f`](https://github.com/greydragon888/real-router/commit/53a724f16eee7997ec063554e4f28e2f21e1b3f0) Thanks [@greydragon888](https://github.com/greydragon888)! - `a[realLink]` without a URL plugin keeps an href that starts with `//` on the page's own origin ([#2758](https://github.com/greydragon888/real-router/issues/2758))

  Without a URL plugin the href is the router path, and an href that starts with `//` names a host — the one a modifier click, a middle click or "open in new tab" follows. Such a path, a splat value that begins with `/` under `urlParamsEncoding: "uri"` or `"none"`, now gets the `/.` prefix the URL plugins give it.

- Updated dependencies [[`53a724f`](https://github.com/greydragon888/real-router/commit/53a724f16eee7997ec063554e4f28e2f21e1b3f0)]:
  - @real-router/core@0.148.1

## 0.24.3

### Patch Changes

- [#2745](https://github.com/greydragon888/real-router/pull/2745) [`5f3acac`](https://github.com/greydragon888/real-router/commit/5f3acac2de96d2acc066260457c16b46852fba5b) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` keeps the navigation after a refused Back or Forward labelled `forward` ([#2740](https://github.com/greydragon888/real-router/issues/2740))

  The URL plugins take the browser back to the entry a refused Back or Forward started from, and that return fires a `popstate` that no transition follows. The tracker armed its flag on it and published `<html data-nav-direction="back">` on the next forward navigation. A `popstate` that lands on the URL of the router's current state — built with the URL plugin's `buildUrl` — no longer arms it. Without a URL plugin, or when `buildUrl` throws, every `popstate` arms it, as before.

## 0.24.2

### Patch Changes

- [#2630](https://github.com/greydragon888/real-router/pull/2630) [`3606c0a`](https://github.com/greydragon888/real-router/commit/3606c0a5460e2041b21a3ac6e01b6f76b4b5e99f) Thanks [@greydragon888](https://github.com/greydragon888)! - Keep the `/ssr` entry's sources in `src/ssr/` ([#2627](https://github.com/greydragon888/real-router/issues/2627))

  The seven source files of `@real-router/angular/ssr` move from `ssr/` to `src/ssr/`; `ssr/` keeps only the entry's `ng-package.json`, which points at them. Every tool that reads the package's `src/` — coverage, Sonar, CodeQL, jscpd, turbo's task keys — now reads the `/ssr` entry as well.

  No API change: the built `.mjs` and `.d.ts` files are byte-identical. The `/ssr` source maps name `src/ssr/…` as their sources.

## 0.24.1

### Patch Changes

- [`97dab26`](https://github.com/greydragon888/real-router/commit/97dab26d53c6d104b758e8c3b084b11559958571) Thanks [@greydragon888](https://github.com/greydragon888)! - Ship `dist/` only: the tarball no longer carries the `ssr/` sources or a second copy of the README ([#2628](https://github.com/greydragon888/real-router/issues/2628))

  - `ssr/` held the TypeScript sources of the `/ssr` entry. `@real-router/angular/ssr` resolves to `dist/`, whose sourcemaps embed those sources, so no import, bundler or debugger read them. The one visible difference: "Go to Definition" on a `/ssr` symbol now opens its declaration file, as it already did for the main entry.
  - `dist/README.md` was ng-packagr's copy of the package README, which already ships at the package root.

  No API change: every export resolves to the same file as before.

## 0.24.0

### Minor Changes

- [#2596](https://github.com/greydragon888/real-router/pull/2596) [`ad392c3`](https://github.com/greydragon888/real-router/commit/ad392c326af936a61f7e66afbc7b33cae1151802) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `sourceToSignal` from the public entry ([#2590](https://github.com/greydragon888/real-router/issues/2590))

  It took a `RouterSource<T>`, so calling it meant importing `@real-router/sources` — the package the adapters are built on, not one an application uses. Read router state through the adapter's functions: `injectRoute`, `injectRouteNode`, `injectRouterTransition`, `injectIsActiveRoute`. They are built on the same bridge, which stays internal. A custom binding over `@real-router/sources` is adapter-author work.

## 0.23.0

### Minor Changes

- [#2588](https://github.com/greydragon888/real-router/pull/2588) [`6868ada`](https://github.com/greydragon888/real-router/commit/6868adacfd7d7deee8467ea662f21db5251d9543) Thanks [@greydragon888](https://github.com/greydragon888)! - Export `createDirectionTracker` from the package entry ([#2587](https://github.com/greydragon888/real-router/issues/2587))

  `createDirectionTracker(router)` writes `data-nav-direction="forward" | "back"` on `<html>` on every leave, so exit and entry animations can key off the navigation direction. Install it before `router.usePlugin(browserPluginFactory())`: both listen to `popstate`, and the tracker has to see the event first. `destroy()` removes the listener and the attribute; without a `document` (SSR) it returns a no-op instance. The `DirectionTracker` type is exported alongside. The API is unstable — it may change in a minor release.

## 0.22.2

### Patch Changes

- [#2553](https://github.com/greydragon888/real-router/pull/2553) [`4900d48`](https://github.com/greydragon888/real-router/commit/4900d489f2a0d371bebfc89115fee14c799c061d) Thanks [@greydragon888](https://github.com/greydragon888)! - Build `src/dom-utils` through a symlink to the shared sources ([#2552](https://github.com/greydragon888/real-router/issues/2552))

  `src/dom-utils` links to `shared/dom-utils`, as in the other framework adapters, instead of holding a copy that a `prebundle` script regenerated before every build. The published package is byte-identical to the previous build.

## 0.22.1

### Patch Changes

- [#2408](https://github.com/greydragon888/real-router/pull/2408) [`c4c47b6`](https://github.com/greydragon888/real-router/commit/c4c47b66aec487ad637d921bd17b25d1d28debad) Thanks [@greydragon888](https://github.com/greydragon888)! - A bootstrap comment names where the hydration scratchpad lives ([#2361](https://github.com/greydragon888/real-router/issues/2361))

  `provideRealRouterFactory`'s comment said `hydrateRouter` writes
  `RouterInternals.hydrationState`; the scratchpad now lives in
  `@real-router/ssr-utils`. No behaviour change.

- Updated dependencies [[`c4c47b6`](https://github.com/greydragon888/real-router/commit/c4c47b66aec487ad637d921bd17b25d1d28debad), [`c4c47b6`](https://github.com/greydragon888/real-router/commit/c4c47b66aec487ad637d921bd17b25d1d28debad)]:
  - @real-router/core@0.141.0
  - @real-router/ssr-utils@0.3.0

## 0.22.0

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

## 0.21.0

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

## 0.20.2

### Patch Changes

- Updated dependencies [[`907fa45`](https://github.com/greydragon888/real-router/commit/907fa45276873c40e802ba4d5f0f66d4ba1142e0)]:
  - @real-router/core@0.133.0
  - @real-router/sources@0.14.40

## 0.20.1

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

## 0.20.0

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

## 0.19.2

### Patch Changes

- Updated dependencies [[`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26)]:
  - @real-router/core@0.132.0
  - @real-router/sources@0.14.39

## 0.19.1

### Patch Changes

- Updated dependencies [[`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec)]:
  - @real-router/core@0.131.0
  - @real-router/sources@0.14.38

## 0.19.0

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

## 0.18.5

### Patch Changes

- Updated dependencies [[`abc5c11`](https://github.com/greydragon888/real-router/commit/abc5c11ca24cc9e445039593bbbfcc00c8f8a61b)]:
  - @real-router/route-utils@0.4.0
  - @real-router/sources@0.14.37

## 0.18.4

### Patch Changes

- Updated dependencies [[`be181b8`](https://github.com/greydragon888/real-router/commit/be181b876a28627aaac4d14f2ba3b4332f1623c8)]:
  - @real-router/core@0.130.0
  - @real-router/sources@0.14.36

## 0.18.3

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0
  - @real-router/sources@0.14.35

## 0.18.2

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0
  - @real-router/sources@0.14.34

## 0.18.1

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0
  - @real-router/sources@0.14.33

## 0.18.0

### Minor Changes

- [#2191](https://github.com/greydragon888/real-router/pull/2191) [`d347e0b`](https://github.com/greydragon888/real-router/commit/d347e0bb0c2997bfdf75ae45d87473089699e614) Thanks [@greydragon888](https://github.com/greydragon888)! - `realLink` defers to the browser for every anchor `target` but `_self` ([#1834](https://github.com/greydragon888/real-router/issues/1834))

  The directive compared `anchor.target === "_blank"` exactly, so `_top`,
  `_parent`, `_unfencedTop`, a named frame and even `_BLANK` were intercepted — an
  app in an iframe could not break out with `<a realLink target="_top">`. That
  compare is replaced by a shared `targetsAnotherContext()` predicate: unset, `""`
  and `_self` are the router's, every other value is the browser's — the same line
  React Router's `shouldProcessLinkClick` and TanStack Router's `handleClick`
  draw.

  ⚠ Behaviour change beyond the reported bug, and it is wider than the reported
  value. The split is by SPELLING, not by where the value resolves, so three
  spellings that name the current context anyway are now handed to the browser:
  `_parent` and `_top` fall back to `_self` in a document with no ancestor, and
  `_SELF` matches `_self` ASCII-case-insensitively. On an ordinary top-level page
  `<Link target="_top">` therefore reaches the same destination by a **full page
  load** rather than by an in-app transition. Resolving those properly means
  reproducing frame ancestry and keyword folding in the router; both reference
  routers decline, and the cost is a page load rather than a wrong destination.

  ⚠ `download` is unchanged and still not consulted; `<a realLink download>`
  performs a route transition. That is a policy question rather than a parity gap
  (neither router checks it either) and is tracked separately
  ([#2190](https://github.com/greydragon888/real-router/issues/2190)).

## 0.17.52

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

## 0.17.51

### Patch Changes

- [`889ff3b`](https://github.com/greydragon888/real-router/commit/889ff3b757c10ae37c93a05d73b223b4d4711917) Thanks [@greydragon888](https://github.com/greydragon888)! - Published type declarations no longer masquerade as CommonJS ([#2155](https://github.com/greydragon888/real-router/issues/2155))

  ng-packagr copies this package's manifest into `dist/package.json`, and Node
  reads a file's module format from the nearest manifest above it — so the shipped
  `dist/types/*.d.ts` resolved as CommonJS while `dist/fesm2022/*.mjs` is ESM.
  `attw` reported `Masquerading as CJS` on both node16 rows, for
  `@real-router/angular` and `@real-router/angular/ssr` alike; both now report
  `ESM`, matching `@angular/router`. The generated manifest declares
  `"type": "module"` and drops the nested `exports` field that Node ignores in a
  non-root manifest. Nothing in the package's source or public API changed.

## 0.17.50

### Patch Changes

- [#2152](https://github.com/greydragon888/real-router/pull/2152) [`4ff995b`](https://github.com/greydragon888/real-router/commit/4ff995ba058f794aa5ea3dff2680c41d64a65e85) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop dead type re-exports from the shared dom-utils barrel ([#2150](https://github.com/greydragon888/real-router/issues/2150))

  Internal refactor with no published API change: `shared/dom-utils/index.ts`
  re-exported `ResolvedLinkTarget`, `ScrollRestorationMode`, `DirectionTracker`
  and `ViewTransitions`, which every consumer already imports from the module
  that declares them.

- Updated dependencies [[`4ff995b`](https://github.com/greydragon888/real-router/commit/4ff995ba058f794aa5ea3dff2680c41d64a65e85)]:
  - @real-router/core@0.126.6

## 0.17.49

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

## 0.17.48

### Patch Changes

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0
  - @real-router/sources@0.14.30

## 0.17.47

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0
  - @real-router/sources@0.14.29

## 0.17.46

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0
  - @real-router/sources@0.14.28

## 0.17.45

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0
  - @real-router/sources@0.14.27

## 0.17.44

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0
  - @real-router/sources@0.14.26

## 0.17.43

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0
  - @real-router/sources@0.14.25

## 0.17.42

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

- Updated dependencies [[`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2), [`5a672d3`](https://github.com/greydragon888/real-router/commit/5a672d314016f9f88e4ccb8f548f9b757dd998f2)]:
  - @real-router/core@0.120.1
  - @real-router/sources@0.14.24
  - @real-router/ssr-utils@0.2.2
  - @real-router/route-utils@0.3.1

## 0.17.41

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0
  - @real-router/sources@0.14.23

## 0.17.40

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0
  - @real-router/sources@0.14.22

## 0.17.39

> ⚠ **Never published** — there is no `0.17.39` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.17.40**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0
  - @real-router/sources@0.14.21

## 0.17.38

### Patch Changes

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0
  - @real-router/sources@0.14.20

## 0.17.37

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0
  - @real-router/sources@0.14.19

## 0.17.36

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0
  - @real-router/sources@0.14.18

## 0.17.35

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0
  - @real-router/sources@0.14.17

## 0.17.34

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0
  - @real-router/sources@0.14.16

## 0.17.33

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0
  - @real-router/sources@0.14.15

## 0.17.32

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

## 0.17.31

### Patch Changes

- [#2013](https://github.com/greydragon888/real-router/pull/2013) [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll restoration survives a committed state with no `transition` ([#1976](https://github.com/greydragon888/real-router/issues/1976))

  Core's commit door commits a foreign State's **absent** `transition` rather than
  fabricating one ([#1792](https://github.com/greydragon888/real-router/issues/1792)), so the `router.subscribe` callback can be handed a
  committed state without the field. Both flat reads in `scroll-restore` threw
  there; absent now falls through to the plugin arm, the answer a state carrying
  no meta got before.

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6), [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/sources@0.14.14
  - @real-router/core@0.111.0

## 0.17.30

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0
  - @real-router/sources@0.14.13

## 0.17.29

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

- Updated dependencies [[`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195), [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195), [`b202851`](https://github.com/greydragon888/real-router/commit/b202851411afb5a66af5db36d67086e5d628d195)]:
  - @real-router/core@0.109.2
  - @real-router/sources@0.14.12
  - @real-router/ssr-utils@0.2.1

## 0.17.28

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0
  - @real-router/sources@0.14.11

## 0.17.27

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0
  - @real-router/sources@0.14.10

## 0.17.26

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0
  - @real-router/sources@0.14.9

## 0.17.25

> ⚠ **Never published** — there is no `0.17.25` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.17.26**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0
  - @real-router/sources@0.14.8

## 0.17.24

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0
  - @real-router/sources@0.14.7

## 0.17.23

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0
  - @real-router/sources@0.14.6

## 0.17.22

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0
  - @real-router/sources@0.14.5

## 0.17.21

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0
  - @real-router/sources@0.14.4

## 0.17.20

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0
  - @real-router/sources@0.14.3

## 0.17.19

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

## 0.17.18

### Patch Changes

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966), [`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/sources@0.14.1
  - @real-router/core@0.99.0

## 0.17.17

### Patch Changes

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/sources@0.14.0
  - @real-router/core@0.98.0

## 0.17.16

### Patch Changes

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0
  - @real-router/sources@0.13.15

## 0.17.15

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0
  - @real-router/sources@0.13.14

## 0.17.14

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0
  - @real-router/sources@0.13.13

## 0.17.13

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0
  - @real-router/sources@0.13.12

## 0.17.12

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0
  - @real-router/sources@0.13.11

## 0.17.11

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0
  - @real-router/sources@0.13.10

## 0.17.10

### Patch Changes

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0
  - @real-router/sources@0.13.9

## 0.17.9

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0
  - @real-router/sources@0.13.8

## 0.17.8

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0
  - @real-router/sources@0.13.7

## 0.17.7

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0
  - @real-router/sources@0.13.6

## 0.17.6

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0
  - @real-router/sources@0.13.5

## 0.17.5

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0
  - @real-router/sources@0.13.4

## 0.17.4

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0
  - @real-router/sources@0.13.3

## 0.17.3

### Patch Changes

- Updated dependencies [[`f8ae8a6`](https://github.com/greydragon888/real-router/commit/f8ae8a6b34e587180dcdcfb0a21c5387309325f5)]:
  - @real-router/core@0.84.0
  - @real-router/sources@0.13.2

## 0.17.2

### Patch Changes

- Updated dependencies [[`585f435`](https://github.com/greydragon888/real-router/commit/585f4358d1beec9dccae8688d3878f5d589fad89)]:
  - @real-router/core@0.83.0
  - @real-router/sources@0.13.1

## 0.17.1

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

## 0.17.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Adapt to the RFC-4 M2 params/search slot-shift ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `RealLink` navigation and the git-tracked copy of the shared `navigateWithHash` /
  scroll-spy DOM helpers pass the query channel at navigate position 3 and options at
  position 4, matching core's new `navigate(name, params, search, opts)` signature.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - `[realLink routeSearch]` query channel — RFC-4 M2 ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  The `RealLink` directive gains a `routeSearch` signal input — the path/query
  split's view-layer channel, parallel to `routeParams`. It feeds the URL query on
  click and `href`, and (with `[ignoreQueryParams]="false"`) the active-state check.
  `injectIsActiveRoute` gains a matching `search` argument at position 3 (`options`
  shifts to 4). `RealLinkActive` stays styling-only (no `routeSearch`, parity with
  its no-`hash` policy).

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - `[realLink] [to]` descriptor input — RFC-4 M2 B2 ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `RealLink` gains a `[to]="{ name, params?, search? }"` descriptor input, mutually
  exclusive with the channel inputs (`routeName`/`routeParams`/`routeSearch`).
  Directive inputs are independent signals (no union), so the exclusion is a
  runtime contract via the shared `resolveLinkTarget` helper (`to` wins, dev-warn
  on conflict). `routeOptions`/`hash` stay separate under both forms.

### Patch Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll-spy no longer drops the query string while you scroll

  The spy moves the hash by re-navigating to the SAME route, and it handed only
  the path bag: `navigate(state.name, state.params, undefined, opts)`. Slot 3 is
  the query channel since RFC-4 M2 ([#1548](https://github.com/greydragon888/real-router/issues/1548)), so a reader merely SCROLLING a page at
  `/docs?tab=api` had the URL silently rewritten to `/docs` — the query gone,
  without any interaction that asked for it. It now passes `state.search`, the
  query the user is already looking at.

  Fixed once in `shared/dom-utils/scroll-spy.ts`, so all six adapters get it.

- Updated dependencies [[`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507), [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507)]:
  - @real-router/core@0.82.0
  - @real-router/sources@0.13.0
  - @real-router/ssr-utils@0.2.0

## 0.16.5

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0
  - @real-router/sources@0.12.4

## 0.16.4

### Patch Changes

- [#1544](https://github.com/greydragon888/real-router/pull/1544) [`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427) Thanks [@greydragon888](https://github.com/greydragon888)! - Update SSR helper import to `@real-router/ssr-utils` ([#1543](https://github.com/greydragon888/real-router/issues/1543))

  Internal refactor — `provideRealRouterFactory`'s use of `hydrateRouter` /
  `serializeRouterState` now comes from the new `@real-router/ssr-utils`
  package instead of the removed `@real-router/core/utils` subpath. No public
  API change; `@real-router/ssr-utils` is added as a runtime dependency.

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427), [`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0
  - @real-router/ssr-utils@0.1.0
  - @real-router/sources@0.12.3

## 0.16.3

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0
  - @real-router/sources@0.12.2

## 0.16.2

### Patch Changes

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0
  - @real-router/route-utils@0.3.0
  - @real-router/sources@0.12.1

## 0.16.1

### Patch Changes

- [#1517](https://github.com/greydragon888/real-router/pull/1517) [`65cfd52`](https://github.com/greydragon888/real-router/commit/65cfd525f217722682280e45257269079022138e) Thanks [@greydragon888](https://github.com/greydragon888)! - Cover RouteView fallback resolution with real AOT unit tests, drop the `v8 ignore` ([#1512](https://github.com/greydragon888/real-router/issues/1512))

  No runtime changes (comment-only edit in `RouteView.ts`). The package's vitest config now runs two projects in one pass — the existing JIT suite plus a new `tests/aot/` project compiled by `@analogjs/vite-plugin-angular` — so the Self/NotFound fallback arms and the [#1439](https://github.com/greydragon888/real-router/issues/1439) first-wins duplicate-marker semantics are executed and asserted for real (mutation-validated), instead of being excluded from coverage.

## 0.16.0

### Minor Changes

- [#1511](https://github.com/greydragon888/real-router/pull/1511) [`203ffb1`](https://github.com/greydragon888/real-router/commit/203ffb18ea1cf059068d44b01bd410dca8544d9a) Thanks [@greydragon888](https://github.com/greydragon888)! - Align duplicate `routeNotFound` templates to first-wins, matching `routeMatch` / `routeSelf` and the React/Preact/Solid/Vue adapters ([#1220](https://github.com/greydragon888/real-router/issues/1220)). Previously, when multiple `<ng-template routeNotFound>` markers were projected into one `<route-view>`, the **last** one rendered (`notFounds().at(-1)`); now the **first** does (`notFounds().at(0)`).

  This removes the previously-documented ability to override an inherited `routeNotFound` template by re-declaring it lower in the projected content — prefer a single `routeNotFound` per `<route-view>`.

  Closes [#1439](https://github.com/greydragon888/real-router/issues/1439).

## 0.15.0

### Minor Changes

- [#1506](https://github.com/greydragon888/real-router/pull/1506) [`fb55d10`](https://github.com/greydragon888/real-router/commit/fb55d10215a73eff485fa29f4ea6b776b2fcd12c) Thanks [@greydragon888](https://github.com/greydragon888)! - Internalize the route-enter/exit window guards: `injectRouteEnter` / `injectRouteExit` now delegate to the shared `createRouteEnterGate` / `guardLeaveListener` primitives from `@real-router/sources` ([#1435](https://github.com/greydragon888/real-router/issues/1435)). The public function signatures are unchanged.

  This also **fixes a spurious `injectRouteEnter` re-fire** unique to Angular: because Angular's `effect()` tracks signals read inside the handler, a handler-read signal changing _without_ a navigation previously re-ran the effect and re-invoked the enter handler for the same route — contrary to the documented "fire once per nav-driven mount" contract. The enter dispatch is now wrapped in `untracked(...)` so the effect depends only on the route source and no longer re-runs (nor re-fires the handler) on a handler-read signal change — bringing Angular to once-per-mount parity with the other five adapters (minor bump: an observable runtime behavior change, though it only affects handlers that both read a signal and relied on the out-of-contract re-fire).

  Also corrects the exit-hook JSDoc: a rejected handler Promise surfaces the original error + `TRANSITION_ERROR`, not `TRANSITION_CANCELLED`.

### Patch Changes

- Updated dependencies [[`fb55d10`](https://github.com/greydragon888/real-router/commit/fb55d10215a73eff485fa29f4ea6b776b2fcd12c)]:
  - @real-router/sources@0.12.0

## 0.14.2

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0
  - @real-router/sources@0.11.5

## 0.14.1

### Patch Changes

- [#1495](https://github.com/greydragon888/real-router/pull/1495) [`9124e50`](https://github.com/greydragon888/real-router/commit/9124e50bdebb9a1755f887344d16f2c87cdcccb6) Thanks [@greydragon888](https://github.com/greydragon888)! - Refactor internal `buildHref` DOM helper to a positional hash argument ([#1442](https://github.com/greydragon888/real-router/issues/1442))

  `buildHref(router, name, params, hash?)` now takes the hash fragment positionally instead of wrapping it in an options object, mirroring the existing `navigateWithHash(router, name, params, hash)` signature and simplifying the `RealLink` href `computed`. Internal-only helper — the git-tracked `src/dom-utils/` copy is kept byte-identical to `shared/dom-utils/`. No public API surface or runtime behavior change; rendered hrefs are identical.

- Updated dependencies [[`996a6da`](https://github.com/greydragon888/real-router/commit/996a6daf9a7092ea1b9878d245d663cbac8f265e)]:
  - @real-router/sources@0.11.4

## 0.14.0

### Minor Changes

- [#1492](https://github.com/greydragon888/real-router/pull/1492) [`983ef1d`](https://github.com/greydragon888/real-router/commit/983ef1d8b41f18040da91f43d8767875a358f8e5) Thanks [@greydragon888](https://github.com/greydragon888)! - Dev-only validation for `<http-status-code>` invalid codes ([#1441](https://github.com/greydragon888/real-router/issues/1441))

  `<http-status-code [code]="N">` now logs a `console.error` in development when `code` is not an integer in `[100, 999]` — Node's `res.end()` rejects such values with "Invalid status code", so the warning surfaces the bad value at the source rather than at the response boundary. The value is still written to the sink (informational, not a block); the check is gated by `isDevMode()` rather than `process.env.NODE_ENV`, which ng-packagr does not replace (`process` is undefined in the browser). Ports the validation that previously existed only in preact.

## 0.13.20

### Patch Changes

- [#1490](https://github.com/greydragon888/real-router/pull/1490) [`6b150c2`](https://github.com/greydragon888/real-router/commit/6b150c2a2c86310604c9476cbf8ca7012cf7cf38) Thanks [@greydragon888](https://github.com/greydragon888)! - Prime the per-request error source in `provideRealRouterFactory` (SSR/SSG) ([#1232](https://github.com/greydragon888/real-router/issues/1232))

  `provideRealRouterFactory` did not eagerly create the per-request error source, so a navigation error firing after a successful `start()` but before a lazily-rendered `RouterErrorBoundary` mounts was invisible — the boundary created its error source lazily on init, after the error, and stayed silent. `provideRealRouter` (SPA) already primed it ([#778](https://github.com/greydragon888/real-router/issues/778)); the factory path lacked the symmetric call. The prime now runs inside the async bootstrap initializer (not a `provideEnvironmentInitializer`) so a router-clone failure — e.g. a disposed `baseRouter` — stays on the Option-A async-reject path instead of becoming a synchronous bootstrap throw.

## 0.13.19

### Patch Changes

- [#1487](https://github.com/greydragon888/real-router/pull/1487) [`1b928b3`](https://github.com/greydragon888/real-router/commit/1b928b37cf6f88908799120535364cd443a3a596) Thanks [@greydragon888](https://github.com/greydragon888)! - Route `injectIsActiveRoute` through the shared `createActiveSource` fast/slow builder ([#1437](https://github.com/greydragon888/real-router/issues/1437))

  `injectIsActiveRoute` called `createActiveRouteSource` directly, so a default-options call always took the slow per-`(router, name)` cached source with its own router subscription — instead of the shared per-router `createActiveNameSelector` fast path the directives (`RealLink`, `RealLinkActive`) already use. Routing it through `createActiveSource` gives the fast path (one shared subscription for any number of distinct-name consumers); the active-state result is identical. Also removes the now-unused `internal/buildActiveRouteOptions.ts`. ([#1437](https://github.com/greydragon888/real-router/issues/1437))

## 0.13.18

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0
  - @real-router/sources@0.11.2

## 0.13.17

### Patch Changes

- [#1469](https://github.com/greydragon888/real-router/pull/1469) [`6e6dbf8`](https://github.com/greydragon888/real-router/commit/6e6dbf88597cd0a951ef3d7ebb1c43a42eaf3d99) Thanks [@greydragon888](https://github.com/greydragon888)! - perf(angular): commit route-reactive UI synchronously to remove the ~0.6-0.9 ms felt-wall nav latency ([#1466](https://github.com/greydragon888/real-router/issues/1466))

  Under zoneless change detection the router notifies synchronously from `router.navigate()`, but any route state read in a template only re-renders on Angular's **asynchronously scheduled** CD flush — a ~0.6-0.9 ms idle gap between the click and the DOM commit (`navMsWall ≫ navMsTask`). `@angular/router` avoids it by activating its `<router-outlet>` imperatively in-task; the adapter deferred.

  Two commits close it by rendering in the click task (the source callbacks fire outside Angular CD, so a local `detectChanges()` is safe — the same philosophy as `RealLink`'s existing direct-DOM write):

  - **`RouteView`** — `detectChanges()` after the route-node source updates, so the `@if (activeTemplate())` outlet swap commits in-task (route-switch navigations).
  - **`injectRoute` / `injectRouteNode`** — sync-commit the consuming component on route change, so route-state displays (`{{ params.id }}`, active content, route name) commit in-task even when the outlet template doesn't swap (same-route param changes, RouteView-less views). Uses the cached route source (a shared subscription) and an optional `ChangeDetectorRef` (environment-context usage stays deferred).

  Same-session A/B on the cross-router benchmark (Apple M3 Pro): `navMsWall` collapses to ≈ its CPU cost across every per-nav scenario — nav-latency **0.97 → 0.07 (~13×)**, active-links **0.73 → 0.08 (~9×)**, param-nav **0.77 → 0.10 (~8×)**, nested-switch **0.84 → 0.12 (~7×)**, nav-churn **1.02 → 0.08 (~13×)**. real-router now leads `@angular/router` on felt nav latency by ~3-13× (it was up to ~4× behind on the plain-link case). The route-view/leaf render simply lands in-task now, so CPU-metric sweeps tick up a few µs while staying 3-11× ahead. Behaviour is otherwise identical.

## 0.13.16

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0
  - @real-router/sources@0.11.1

## 0.13.15

### Patch Changes

- [#1424](https://github.com/greydragon888/real-router/pull/1424) [`de242f5`](https://github.com/greydragon888/real-router/commit/de242f5b0178a574c0d3edc8cb29769931bc3f85) Thanks [@greydragon888](https://github.com/greydragon888)! - refactor(angular): import `createActiveSource` from `@real-router/sources` ([#1416](https://github.com/greydragon888/real-router/issues/1416))

  The fast/slow active-source builder moved to `@real-router/sources` (one shared
  copy for all adapters). `RealLink` and `RealLinkActive` now import
  `createActiveSource` from there; the local `internal/createActiveSource.ts` copy
  (and its test) is removed. No behavior change — the builder's logic and signature
  are unchanged (`buildActiveRouteOptions` stays for `injectIsActiveRoute`).

- Updated dependencies [[`de242f5`](https://github.com/greydragon888/real-router/commit/de242f5b0178a574c0d3edc8cb29769931bc3f85)]:
  - @real-router/sources@0.11.0

## 0.13.14

### Patch Changes

- [#1393](https://github.com/greydragon888/real-router/pull/1393) [`ea2d08a`](https://github.com/greydragon888/real-router/commit/ea2d08ae04f527d2e544a09e599aa65d7221b835) Thanks [@greydragon888](https://github.com/greydragon888)! - Strictly-decoded `<Link hash>` fragment ([#1211](https://github.com/greydragon888/real-router/issues/1211)) — the copy-from-`location.hash` tolerance (E.1) is removed

  `encodeFragmentInline` (the `<Link hash>` fallback-path encoder, used when no URL plugin is present) previously probed for a percent escape and decode+re-encoded it (audit E.1 — "realistic consumers paste hashes out of `location.hash`"). It is now the trivial `encodeURI(s).replace(/#/g, "%23")` — byte-identical to the plugin layer's `encodeHashFragment`, obeying one strict contract. `<Link hash="a%20b">` renders `#a%2520b` (the literal fragment `a%20b`), not `#a%20b`. **Breaking** for consumers who passed raw, percent-encoded `location.hash` — pass a decoded fragment (`hash="a b"`). Part of the wave-2 hash cluster FORM axis.

## 0.13.13

### Patch Changes

- [#1384](https://github.com/greydragon888/real-router/pull/1384) [`7e7610e`](https://github.com/greydragon888/real-router/commit/7e7610e887e14073afae600fdd05088107876fa2) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix two `shared/dom-utils` regressions that ship into this adapter ([#1216](https://github.com/greydragon888/real-router/issues/1216), [#1217](https://github.com/greydragon888/real-router/issues/1217))

  - **[#1216](https://github.com/greydragon888/real-router/issues/1216) (scroll-spy):** the container-scoped `MutationObserver` cannot observe its own container's removal (a mutation of the container's parent), so a remounted scroll container was never re-observed. The router-subscribe callback now re-resolves + re-observes on navigation when the tracked container has detached — navigation is exactly when route-tied containers mount/die. Preserves the [#780](https://github.com/greydragon888/real-router/issues/780) container-scoped observation.
  - **[#1217](https://github.com/greydragon888/real-router/issues/1217) (route-announcer):** the shared `aria-live` element + ref-count were not scoped to a generation, so after a host wiped the element without calling `destroy()`, a stale instance's `destroy()` removed the newly-created element (deleted by selector) and drove the ref-count negative. A generation token now gates each instance's teardown, and removal uses the captured element ref.

## 0.13.12

### Patch Changes

- Updated dependencies [[`2e5bb3d`](https://github.com/greydragon888/real-router/commit/2e5bb3d6e26524745fd1539b56b64ed708a23910)]:
  - @real-router/core@0.74.0
  - @real-router/sources@0.10.13

## 0.13.11

### Patch Changes

- Updated dependencies [[`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab), [`67ac26a`](https://github.com/greydragon888/real-router/commit/67ac26a943389fa85c888e21699c164aaa43a7ab)]:
  - @real-router/core@0.73.0
  - @real-router/sources@0.10.12

## 0.13.10

### Patch Changes

- Updated dependencies [[`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33), [`a3f60ce`](https://github.com/greydragon888/real-router/commit/a3f60cef1f4034430230133aeb21bac970979f33)]:
  - @real-router/core@0.72.0
  - @real-router/sources@0.10.11

## 0.13.9

### Patch Changes

- Updated dependencies [[`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2), [`4416900`](https://github.com/greydragon888/real-router/commit/4416900d1dde1d6e7948a1ea3b3fdede8db256d2)]:
  - @real-router/core@0.71.0
  - @real-router/sources@0.10.10

## 0.13.8

### Patch Changes

- Updated dependencies [[`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da), [`13504a6`](https://github.com/greydragon888/real-router/commit/13504a638f614c5b24b73a68dc367ecb48dee7da)]:
  - @real-router/core@0.70.0
  - @real-router/sources@0.10.9

## 0.13.7

### Patch Changes

- Updated dependencies [[`381c597`](https://github.com/greydragon888/real-router/commit/381c5974fd0899390f37bc0b793f2c728f494fa3)]:
  - @real-router/core@0.69.0
  - @real-router/sources@0.10.8
  - @real-router/route-utils@0.2.7

## 0.13.6

### Patch Changes

- Updated dependencies [[`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730), [`0b229e8`](https://github.com/greydragon888/real-router/commit/0b229e88bd57029dab2a7df32189fb52f247f730)]:
  - @real-router/core@0.68.0
  - @real-router/sources@0.10.7

## 0.13.5

### Patch Changes

- Updated dependencies [[`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3), [`3561406`](https://github.com/greydragon888/real-router/commit/3561406478cc5d00a012eebeca656e1b3b3d61d3)]:
  - @real-router/core@0.67.0
  - @real-router/sources@0.10.6

## 0.13.4

### Patch Changes

- Updated dependencies [[`e07838f`](https://github.com/greydragon888/real-router/commit/e07838f7ad20e5bb3352735bb11f260f686d7c22)]:
  - @real-router/core@0.66.0
  - @real-router/sources@0.10.5

## 0.13.3

### Patch Changes

- Updated dependencies [[`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47), [`fb99baf`](https://github.com/greydragon888/real-router/commit/fb99bafcfec02d876d3107c620d62b23e192be47)]:
  - @real-router/core@0.65.0
  - @real-router/sources@0.10.4

## 0.13.2

### Patch Changes

- Updated dependencies [[`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8), [`f80df75`](https://github.com/greydragon888/real-router/commit/f80df75ae7d3b007f3606f0b9446a01e79ab87b8)]:
  - @real-router/core@0.64.0
  - @real-router/sources@0.10.3

## 0.13.1

### Patch Changes

- Updated dependencies [[`25d6fd8`](https://github.com/greydragon888/real-router/commit/25d6fd856c68d8d75cecd14815972415480a7677)]:
  - @real-router/core@0.63.0
  - @real-router/sources@0.10.2

## 0.13.0

### Minor Changes

- [#1086](https://github.com/greydragon888/real-router/pull/1086) [`f0d9c7a`](https://github.com/greydragon888/real-router/commit/f0d9c7a23a30a8a6e0f4f080b7901c735a4a9072) Thanks [@greydragon888](https://github.com/greydragon888)! - Expose announcer options on the `<navigation-announcer>` component ([#1065](https://github.com/greydragon888/real-router/issues/1065))

  `<navigation-announcer>` now accepts optional `prefix` and `getAnnouncementText`
  signal inputs — `[prefix]="'Page: '"` and `[getAnnouncementText]="fn"` — to
  customize the screen-reader announcement text, matching the `announceNavigation`
  options on the react/preact/vue/solid/svelte adapters. `getAnnouncementText`
  falls back to the default `h1 → title → route-name` chain when it returns an
  empty string or throws. Without either input the announcer keeps speaking the
  default `"Navigated to <route.name>"`, so the change is fully backward
  compatible. Options are read once in `ngOnInit` (after the input bindings fire),
  mirroring the SSR `<http-status-code>` component.

  ```html
  <navigation-announcer [prefix]="'Page: '" [getAnnouncementText]="announce" />
  ```

## 0.12.1

### Patch Changes

- [#1104](https://github.com/greydragon888/real-router/pull/1104) [`ebd2dbb`](https://github.com/greydragon888/real-router/commit/ebd2dbbc03f8be881d01c972685bac3cc8722f21) Thanks [@greydragon888](https://github.com/greydragon888)! - Speed up `RealLink` / `RealLinkActive` mount via a shared active-name selector fast path ([#1103](https://github.com/greydragon888/real-router/issues/1103))

  A default-options `RealLink` / `RealLinkActive` (a non-empty `routeName`, no
  custom `routeParams`, non-strict, query params ignored, no `hash`) now resolves
  its active state through the per-router `createActiveNameSelector` — a single
  shared `router.subscribe` handle for any number of distinct-`routeName` links —
  instead of allocating a per-link `createActiveRouteSource` (a `BaseSource` plus
  its own router subscription for every link). Because `activeClassName` defaults
  to `"active"`, _every_ `RealLink` tracked active state by default, so a
  link-heavy page opened one router subscription per link.

  The path decision lives in the new internal `createActiveSource` helper; the
  selector is wrapped as a `RouterSource<boolean>` so the directives' existing
  `subscribeSourceToSignal` pipeline is unchanged. This ports the Svelte adapter's
  fix ([#1101](https://github.com/greydragon888/real-router/pull/1101)) to Angular.
  On the `link-build` benchmark (mount 1000 links) it removes the per-link source
  setup — ~14.8 → ~12.9 ms / 1000 links — and collapses 1000 router subscriptions
  to one.

  Active-class semantics are unchanged (non-strict, query-ignoring, name-only
  matching is exactly what the default `createActiveRouteSource` did). Any
  deviation from the defaults — custom `routeParams`, `activeStrict`,
  `ignoreQueryParams: false`, hash-aware ([#532](https://github.com/greydragon888/real-router/issues/532)), **or an empty `routeName`** (a
  misuse where the selector's root-active semantics would differ) — keeps the
  full-fidelity per-link slow path.

## 0.12.0

### Minor Changes

- [#1093](https://github.com/greydragon888/real-router/pull/1093) [`42fb94a`](https://github.com/greydragon888/real-router/commit/42fb94a6edbb47c901cae3d2757fa80adf4c87cd) Thanks [@greydragon888](https://github.com/greydragon888)! - Migrate the Angular runtime from v21 to v22 ([#1078](https://github.com/greydragon888/real-router/issues/1078))

  The adapter now targets Angular 22. Runtime `@angular/*` devDependencies,
  `ng-packagr`, and `@analogjs/vitest-angular` are bumped to the v22 line, and the
  `peerDependencies` range widens to `@angular/core` / `@angular/common`
  `>=22.0.0`.

  Angular 22 requires **TypeScript 6.0** (already the repo baseline) and
  **Node.js 22+**. The adapter's public API is unchanged — it depends only on
  stable Angular APIs (signals, `inject`/`DestroyRef`, `afterNextRender`,
  `makeEnvironmentProviders`, `TransferState`), none of which are affected by the
  v22 breaking changes (which land in `@angular/router`, `@angular/forms`,
  `HttpClient` — none of which the adapter uses).

  Consumers on Angular 21 should stay on the previous `@real-router/angular`
  release and upgrade Angular to 22 before taking this version.

## 0.11.13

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

## 0.11.12

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0
  - @real-router/sources@0.10.1
  - @real-router/route-utils@0.2.5

## 0.11.11

### Patch Changes

- [#1024](https://github.com/greydragon888/real-router/pull/1024) [`2caf59f`](https://github.com/greydragon888/real-router/commit/2caf59fa2e5d71a47349be96e1b93f6276d048c7) Thanks [@greydragon888](https://github.com/greydragon888)! - Stop splitting the active-route source cache key for no-params `realLink` / `realLinkActive` ([#776](https://github.com/greydragon888/real-router/issues/776))

  The `routeParams` input on the `RealLink` and `RealLinkActive` directives now defaults to `undefined` (not `{}`). `@real-router/sources` keys the cache as `params === undefined ? "" : canonicalJson(params)`, so a no-params `<a realLink>` / `[realLinkActive]` and a manual `injectIsActiveRoute(name)` now share ONE cached source (one router subscription) instead of splitting into two entries (`"{}"` vs `""`). Navigation and href building default to a frozen empty-params object locally; active-state, href and navigation behaviour are unchanged.

## 0.11.10

### Patch Changes

- [#1022](https://github.com/greydragon888/real-router/pull/1022) [`e458bbb`](https://github.com/greydragon888/real-router/commit/e458bbbb9cc622b944c45c800e65bf93d6048849) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(angular): RouterErrorBoundary instantiated after an error shows the error ([#778](https://github.com/greydragon888/real-router/issues/778))

  `provideRealRouter` now eagerly creates the per-router error source at bootstrap (via a `provideEnvironmentInitializer`), so a navigation error that fires BEFORE a `RouterErrorBoundary` is instantiated (a lazily-rendered error region, a failed boot navigation — the ordinary load order) is captured and surfaced once the boundary is created. Previously the boundary created the error source lazily on init — after the error had already fired with no subscriber — so it never rendered. Pairs with the [#765](https://github.com/greydragon888/real-router/issues/765) reconnect-reconcile fix: the boundary's `createDismissableError` catches up to the already-captured error on first subscribe.

- Updated dependencies [[`e458bbb`](https://github.com/greydragon888/real-router/commit/e458bbbb9cc622b944c45c800e65bf93d6048849)]:
  - @real-router/sources@0.10.0

## 0.11.9

### Patch Changes

- Updated dependencies [[`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7)]:
  - @real-router/sources@0.9.0

## 0.11.8

### Patch Changes

- [#1006](https://github.com/greydragon888/real-router/pull/1006) [`13776df`](https://github.com/greydragon888/real-router/commit/13776df00a9a2498f3dd1311d7a149b5d95f8cd9) Thanks [@greydragon888](https://github.com/greydragon888)! - Content-stabilize `RealLink` / `RealLinkActive` route params ([#988](https://github.com/greydragon888/real-router/issues/988))

  The directives created their active-route source inside a constructor `effect()` (the [#630](https://github.com/greydragon888/real-router/issues/630) reactivity fix) that read `routeParams()` directly. Angular re-allocates an inline `[routeParams]="{ id: 1 }"` literal on every change detection, so the raw signal input changed identity each navigation even when the param content was unchanged — re-running the effect, tearing down and re-creating the cached active-route source (`canonicalJson` cache-key churn + sub/unsub) and re-running `buildHref`, once per navigation per directive.

  A new internal `createStableParams` helper collapses structurally-equal params to a reference-stable value via `shallowEqual` (the same contract as the Vue `<Link>` fix and the React `Link` `memo` comparator), so the source-creation effect and the `href` computed only re-run on real content change. Behavior is unchanged — the stabilized params are always content-equal to the input; binding a stable reference still produces zero churn.

## 0.11.7

### Patch Changes

- Updated dependencies [[`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4), [`70eae16`](https://github.com/greydragon888/real-router/commit/70eae16d05ccfd0195e50483ddcf52246801c6d4)]:
  - @real-router/core@0.61.0
  - @real-router/sources@0.8.10
  - @real-router/route-utils@0.2.4

## 0.11.6

### Patch Changes

- Updated dependencies [[`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6), [`f87881d`](https://github.com/greydragon888/real-router/commit/f87881d1a9125c55a0a9ff9354f309d87e16e2a6)]:
  - @real-router/core@0.60.0
  - @real-router/sources@0.8.9

## 0.11.5

### Patch Changes

- Updated dependencies [[`e3caf73`](https://github.com/greydragon888/real-router/commit/e3caf7398daf17a85fc652fd4209aa6c5acd6cc1)]:
  - @real-router/core@0.59.0
  - @real-router/sources@0.8.8

## 0.11.4

### Patch Changes

- Updated dependencies [[`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b), [`32c062d`](https://github.com/greydragon888/real-router/commit/32c062dc72efa0eb9463596059fa723965b28f5b)]:
  - @real-router/core@0.58.0
  - @real-router/sources@0.8.7

## 0.11.3

### Patch Changes

- Updated dependencies [[`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16), [`e6b8340`](https://github.com/greydragon888/real-router/commit/e6b83400a0ced7245ad33adf7be9e9b29b818f16)]:
  - @real-router/core@0.57.0
  - @real-router/sources@0.8.6

## 0.11.2

### Patch Changes

- Updated dependencies [[`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae), [`2cf5293`](https://github.com/greydragon888/real-router/commit/2cf529322894f48f96152e767bf303806397cfae)]:
  - @real-router/core@0.56.0
  - @real-router/sources@0.8.5
  - @real-router/route-utils@0.2.3

## 0.11.1

### Patch Changes

- Updated dependencies [[`268dc3e`](https://github.com/greydragon888/real-router/commit/268dc3e7cb29e41f5f524f5644ad64be23eadde4)]:
  - @real-router/core@0.55.0
  - @real-router/sources@0.8.4

## 0.11.0

### Minor Changes

- [#695](https://github.com/greydragon888/real-router/pull/695) [`51b993e`](https://github.com/greydragon888/real-router/commit/51b993e7877e2b12f4e6ca0b8078f7ab4629501f) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix scroll restoration not firing on browser back/forward under navigation-plugin ([#694](https://github.com/greydragon888/real-router/issues/694))

  Since [#657](https://github.com/greydragon888/real-router/issues/657) lifted `replace` into `TransitionMeta`, a history **traversal** (back/forward) under `navigation-plugin` now arrives with `transition.replace === true` — a traversal reuses an existing history entry, which is replace-shaped at the history level. `createScrollRestoration` evaluated its replace-skip guard _before_ the back/traverse restore branch, so every back/forward navigation was swallowed and the saved scroll position was never restored.

  Reordered the restore decision tree so `reload` and `back`/`traverse` restore branches run **before** the genuine in-place-replace skip (`router.navigate({ replace: true })`, `navigateToNotFound` still skip as before).

  Also hardened restore for a custom `scrollContainer` that mounts or lays out a few frames after the navigation settles (heavy routes): restore now re-applies the scroll across a bounded frame budget until the container exists and the position sticks, instead of a single best-effort `scrollTo` that could clamp to 0 against not-yet-laid-out content.

- [#695](https://github.com/greydragon888/real-router/pull/695) [`51b993e`](https://github.com/greydragon888/real-router/commit/51b993e7877e2b12f4e6ca0b8078f7ab4629501f) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `scrollSpy` option to `provideRealRouter` / `provideRealRouterFactory` — router-coordinated `IntersectionObserver` URL hash spy ([#575](https://github.com/greydragon888/real-router/issues/575))

  New `scrollSpy?: ScrollSpyOptions` field on `RealRouterOptions` / `RealRouterFactoryOptions` wires `createScrollSpy(router, options)` from `shared/dom-utils/` via `provideEnvironmentInitializer` + the new shared `installScrollSpy` helper. The URL hash tracks the topmost visible anchor as the user scrolls, syncing `state.context.url.hash` so sibling `<a realLink [hash]>` highlights re-evaluate via the standard `createActiveRouteSource` pipeline.

  ```typescript
  bootstrapApplication(AppComponent, {
    providers: [
      provideRealRouter(router, {
        scrollSpy: { selector: "[id]:is(h2,h3)" },
      }),
    ],
  });
  ```

  Available on both `provideRealRouter` (SPA) and `provideRealRouterFactory` (SSR / SSG); on the SSR path the utility correctly NOOP's on the server pass (`document` is undefined). Teardown wired through `inject(DestroyRef)`. Options are a snapshot at bootstrap — not reactive to runtime changes.

  Emits a forced same-route transition with `{ hash, replace: true, force: true, hashChange: true }` — same write API as `<a realLink [hash]>` ([#532](https://github.com/greydragon888/real-router/issues/532)), `replace: true` so the spy doesn't pollute history. Three anti-flicker gates (`isTransitioning`, `coolingDown` cleared on `scrollend` or 500 ms fallback, `selfEmitting`).

  Requires `browser-plugin` or `navigation-plugin`. Under `hash-plugin` / `memory-plugin` / no URL plugin → warn-once + NOOP. SSR / browsers without `IntersectionObserver` = NOOP.

  The `dom-utils` git-tracked copy now also includes `scroll-spy.ts` (re-materialised from `shared/dom-utils/` via the `prebundle` script — ng-packagr does not follow symlinks).

  See [Scroll Spy guide](https://github.com/greydragon888/real-router/wiki/Scroll-Spy).

## 0.10.0

### Minor Changes

- [#658](https://github.com/greydragon888/real-router/pull/658) [`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f) Thanks [@greydragon888](https://github.com/greydragon888)! - **BREAKING CHANGE (behaviour):** scroll-restoration disambiguation under `browser-plugin` ([#658](https://github.com/greydragon888/real-router/issues/658))

  `createScrollRestoration` (used by `provideRealRouter({ scrollRestoration })`) now disambiguates push, replace, and reload transitions under `@real-router/browser-plugin` using the portable `state.transition.replace` / `state.transition.reload` flags introduced in `@real-router/core`. Before this release the utility had no portable way to read `replace` under browser-plugin, so it called `scrollToHashOrTop` on **every** transition. After this release:
  - Programmatic replace (`navigate(..., { replace: true })`, OAuth callbacks, params canonicalization, `navigateToNotFound()`, auto-force-from-`UNKNOWN_ROUTE`) → **skip** (scroll position preserved)
  - Programmatic reload (`navigate(..., { reload: true })`) → **restore** from `sessionStorage`
  - Forward push (`realLink` without `replace`), browser back/forward (popstate), F5 cross-document → `scrollToHashOrTop` (unchanged)

  Under `@real-router/navigation-plugin` there is no behaviour change — every existing branch (`replace` / `reload` / `traverse` / `direction === "back"`) remains active.

  Opt-out for the legacy snap-on-every-transition behaviour: `scrollRestoration={{ mode: "top" }}`.

  This release also bundles the updated `transition.replace` core field; existing code reading `state.context.navigation.navigationType` is unaffected.

### Patch Changes

- Updated dependencies [[`5313156`](https://github.com/greydragon888/real-router/commit/531315635e0635f1fe98975e74d3bb0d1e14421f)]:
  - @real-router/core@0.54.0
  - @real-router/sources@0.8.3

## 0.9.0

### Minor Changes

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Angular post-hydration loader skip via TransferState bridge ([#599](https://github.com/greydragon888/real-router/issues/599))

  `provideRealRouterFactory` now bridges Angular's `TransferState` to the
  hydration scratchpad established by [#596](https://github.com/greydragon888/real-router/issues/596):
  - **Server pass** — after `await router.start(path)` resolves, the
    resulting state is serialized via `serializeRouterState(state)` and
    written to `TransferState` under `@real-router/angular:ssrState`.
    Angular's standard SSR pipeline (`provideClientHydration()` +
    `provideServerRendering()`) embeds the entry as `<script id="ng-state"
type="application/json">…</script>` in the response body.
  - **Client pass** — the same `provideAppInitializer` callback reads
    `TransferState`, finds the seeded JSON, and calls
    `hydrateRouter(router, ssrJson)` instead of `router.start(path)`.
    `hydrateRouter` deposits the parsed state into the one-shot
    scratchpad on `RouterInternals.hydrationState`, and `ssr-data-plugin`'s
    start interceptor reuses the server-resolved `state.context.data`
    without invoking the loader on first paint — parity with the other 5
    adapters that consume `<script>window.__SSR_STATE__</script>` in their
    `entry-client.tsx`.
  - **Pure CSR** — no TransferState seed and `inject(REQUEST, { optional:
true })` returns null; falls back to `router.start(path)` with no write.

  The TransferState key is internal — no public API surface change. Existing
  8 Angular examples (basic, combined, dynamic-routes, hash-routing,
  lazy-loading, nested-routes, persistent-params, animation-examples/\*)
  continue to use `provideRealRouter` for SPA scenarios; the bridge applies
  only to apps using `provideRealRouterFactory` together with
  `provideClientHydration()`.

  Verified end-to-end by `post-hydration loader skip ([#599](https://github.com/greydragon888/real-router/issues/599))` e2e in both
  `examples/web/angular/ssr-examples/ssr/` and
  `examples/web/angular/ssr-examples/ssr-streaming/` — counter on
  `window.__LOADER_CALLS__` stays empty after deep-link navigation, parity
  with the 5 cross-adapter baselines.

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `provideRealRouterFactory` for SSR support ([#582](https://github.com/greydragon888/real-router/issues/582))

  New `provideRealRouterFactory({ baseRouter, plugins, deps })` API enables per-request router scope for Angular SSR (`@angular/ssr` + `outputMode: "server"`) and SSG build-time render via `renderApplication` + `platformProviders` `REQUEST` mock.

  The factory uses `useFactory` to clone the base router per request via Angular's `REQUEST: InjectionToken<Request | null>` token, runs `router.start(url)` through `provideAppInitializer`, and disposes the per-request router via `DestroyRef.onDestroy`. Conditional `plugins` function form supports browser-plugin server/client separation.

  Existing `provideRealRouter(router)` is unchanged — backward compatible. Both APIs ship in parallel; pick one for the entire application.

  See `packages/angular/CLAUDE.md` SSR Support section and RFC `.claude/rfc-angular-ssr-factory-ru.md`. Related parent issue: [#581](https://github.com/greydragon888/real-router/issues/581).

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `<client-only>` and `<server-only>` SSR-aware components ([#604](https://github.com/greydragon888/real-router/issues/604))

  Two paired components for opt-in client/server rendering boundaries.
  Built on `signal()` + `afterNextRender` — `afterNextRender` is a no-op on
  the server, so SSR emits the SSR-side branch (fallback for `<client-only>`,
  projected children for `<server-only>`). After the first browser render the
  signal flips and the `@if` branch swaps. `fallback` is a `TemplateRef`
  input rendered through `<ng-container [ngTemplateOutlet]>`.

  Imported from the new `/ssr` subpath (`@real-router/angular/ssr`, ng-packagr
  secondary entry-point) — see the Stage 2 `defer()` changeset for the
  cross-adapter `/ssr` migration.

  ```ts
  import { ClientOnly, ServerOnly } from "@real-router/angular/ssr";
  ```

  ```html
  <ng-template #loadingTpl>
    <span>Loading…</span>
  </ng-template>

  <client-only [fallback]="loadingTpl">
    <browser-api-widget />
  </client-only>

  <server-only>
    <seo-help-strip />
  </server-only>
  ```

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `<http-status-code [code]="N"/>` + `provideHttpStatusSink()` + `createHttpStatusSink()` to `/ssr` ([#611](https://github.com/greydragon888/real-router/issues/611))

  Render-time HTTP status declaration for SSR. Angular 21 idioms — DI token `HTTP_STATUS_SINK` provided via `provideHttpStatusSink(sink)` env-providers helper, optional `inject(HTTP_STATUS_SINK, { optional: true })` in the component. The sink write happens in `ngOnInit` (after the input binding is bound), template renders nothing.

  ```ts
  // entry-server.ts
  import { bootstrapApplication } from "@angular/platform-browser";
  import {
    createHttpStatusSink,
    provideHttpStatusSink,
  } from "@real-router/angular/ssr";

  const sink = createHttpStatusSink();
  await bootstrapApplication(AppRoot, {
    providers: [
      provideRealRouterFactory({ ... }),
      provideHttpStatusSink(sink),
    ],
  });
  response.status(sink.code ?? 200).send(html);
  ```

  ```html
  <!-- inside not-found.component.ts template -->
  <http-status-code [code]="404" />
  ```

  `code` is declared as optional `input<number>()` rather than `input.required<number>()` to keep the JIT/TestBed test path safe (`NG0950` would fire otherwise) — the `ngOnInit` body skips the write when the value is `undefined`.

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - `defer()` consumers + `/ssr` subpath split ([#611](https://github.com/greydragon888/real-router/issues/611))

  Mirrors the React Stage 1 + Stage 0a roll-out ([#609](https://github.com/greydragon888/real-router/issues/609) / [#610](https://github.com/greydragon888/real-router/issues/610)). Angular ships
  via ng-packagr secondary entry-point at `packages/angular/ssr/`:
  - `injectDeferred(key)` — returns `Signal<T | undefined>` reading the
    promise published by the loader at `state.context.ssrDataDeferred[key]`.

  No `<Await>` / `<Streamed>` — Angular uses different control flow
  (`@if` / `async` pipe + signals).

  Idiom: Signals + `effect()` + `@if` / `async` pipe.

  **`<ClientOnly>` / `<ServerOnly>` migrated to `/ssr`**:

  ```diff
  - import { ClientOnly, ServerOnly } from "@real-router/angular";
  + import { ClientOnly, ServerOnly } from "@real-router/angular/ssr";
  ```

  The 3-SSR-feature-export threshold (per `.claude/SSR_FEATURE_GAPS_RU.md`
  §8) is reached with `injectDeferred` + `ClientOnly` + `ServerOnly` —
  triggers the subpath split for Angular.

  **Wire-format**: consumes the NDJSON-shaped `<script>__rrDefer__("key",
json)</script>` settle scripts emitted by `@real-router/ssr-data-plugin/server`'s
  `injectDeferredScripts` — server-side loaders return `defer({ critical,
deferred })` once.

  **Streaming behaviour**: no server-streaming, incremental hydration on
  the client — 🟡 DX-only — `injectDeferred` ready for future framework
  streaming.

  **Breaking change** (pre-1.0, allowed in `minor`): `ClientOnly`/`ServerOnly`
  removed from main entry; `injectDeferred` lives at `/ssr` only.

### Patch Changes

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix `<a [realLink]="signal()">` active state not reacting to signal input changes in AOT ([#630](https://github.com/greydragon888/real-router/issues/630))

  `RealLink`, `RealLinkActive`, and `RouteView` previously captured signal-input values once in `ngOnInit` — `createActiveRouteSource` / `createRouteNodeSource` was bound to the initial `routeName` / `routeParams` / `hash` / `routeNode` values and never recreated when those inputs changed reactively. In AOT (where signal-input template bindings work), `href` updated correctly (it's a `computed`), but `.active` class kept tracking the original values — asymmetric reactivity, real bug.

  **Fix**: source-creation setup moved from `ngOnInit` into `effect((onCleanup) => …)` from the constructor. Reading signal inputs inside the effect makes the setup reactive to Angular's signal graph — any input change re-runs the effect, `onCleanup` tears down the previous source (no-op for cached sources from `@real-router/sources`), and a new source is created with the current input values. Effect cleanup auto-registers with the injection-context `DestroyRef`.

  **Behavioral parity with React/Preact**: `<Link>` in those adapters re-renders on every prop change and re-evaluates `useIsActiveRoute(routeName, params)` each time. Angular now matches that behavior in AOT.

  **JIT note**: full reactive-input verification requires AOT compilation — JIT rejects signal-input template bindings with `NG0303`. The fix is structurally correct in JIT (existing JIT tests continue to pass) but the asymmetric-reactivity scenario itself can only be reproduced under AOT. CLAUDE.md gotcha updated with the new pattern and testing limitation.

  **No public API change** — the `OnInit` interface and `ngOnInit` method were internal implementation details. Consumers' templates continue to work unchanged.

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

  Angular consumes a git-tracked copy of `dom-utils` (ng-packagr does not
  follow symlinks); the fix was applied to both `shared/dom-utils/link-utils.ts`
  and `packages/angular/src/dom-utils/link-utils.ts` and verified identical.

  User-visible effect: `<a realLink [routeParams]="{ a: undefined }">` no
  longer compares equal to `[routeParams]="{ b: undefined }"` in directive
  memoization paths — re-render now matches the documented `shallowEqual`
  contract (key-order-insensitive, `Object.is` per key).

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0
  - @real-router/sources@0.8.2

## 0.8.1

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0
  - @real-router/sources@0.8.1

## 0.8.0

### Minor Changes

- [#569](https://github.com/greydragon888/real-router/pull/569) [`5b1eae9`](https://github.com/greydragon888/real-router/commit/5b1eae9e115f5cdf45f4365f3d0bcf5625297140) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll restoration: rename `mode: "manual"` → `"native"`, add `behavior` and `storageKey` options ([#534](https://github.com/greydragon888/real-router/issues/534))

  `provideRealRouter(router, { scrollRestoration })` now accepts `behavior?: ScrollBehavior` and `storageKey?: string`. The git-tracked `packages/angular/src/dom-utils/scroll-restore.ts` copy is synced with `shared/dom-utils/`. Mode `"manual"` renamed to `"native"` (semantic clarity — utility hands off to browser-native restore, opposite of DOM `history.scrollRestoration === "manual"`).

## 0.7.0

### Minor Changes

- [#567](https://github.com/greydragon888/real-router/pull/567) [`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `hash` support to `[realLink]` and `injectIsActiveRoute` ([#532](https://github.com/greydragon888/real-router/issues/532))
  - The `realLink` directive exposes a signal `hash` input
    (`input<string | undefined>(undefined)`) that builds a URL with the
    fragment via the URL plugin's `router.buildUrl(name, params, { hash })`
    extension and, on click, calls the `navigateWithHash` helper. The helper
    auto-bypasses SAME_STATES (`force: true, hashChange: true`) when the same
    route is navigated to with a different fragment, so anchor-style same-path
    links update both URL and `state.context.url.hashChanged`.
  - `injectIsActiveRoute(name, params, { strict?, ignoreQueryParams?, hash? })`
    accepts an optional `hash` field. When provided, the returned
    `Signal<boolean>` is `true` iff the route matches AND
    `state.context.url.hash` equals the requested fragment exactly — distinct
    hashes get distinct cache entries in `@real-router/sources` (see its
    changeset).

  ```html
  <a realLink routeName="docs" hash="section">Docs</a>
  ```

### Patch Changes

- [#567](https://github.com/greydragon888/real-router/pull/567) [`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534) Thanks [@greydragon888](https://github.com/greydragon888)! - SSR-safe anchor lookup in `createScrollRestoration` ([#532](https://github.com/greydragon888/real-router/issues/532))

  `createScrollRestoration` now reads the anchor target from
  `state.context.url.hash` (decoded, populated by the URL plugins) when
  available, falling back to `globalThis.location.hash` otherwise. Removes a
  race between the adapter's commit and the browser's hash update.

- Updated dependencies [[`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534)]:
  - @real-router/sources@0.8.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0
  - @real-router/sources@0.7.3
  - @real-router/route-utils@0.2.2

## 0.6.0

### Minor Changes

- [#555](https://github.com/greydragon888/real-router/pull/555) [`6965977`](https://github.com/greydragon888/real-router/commit/69659772cd4f3c49d570ea1d7a2abec07da7dbed) Thanks [@greydragon888](https://github.com/greydragon888)! - Narrow `injectRoute()` signal return so `routeState().route` is non-nullable; throw a clear error when the router has no active state ([#535](https://github.com/greydragon888/real-router/issues/535))

  `injectRoute()` now throws `"injectRoute called with no active route. Did you forget to await router.start() before rendering, or is the router stopped/disposed?"` when called before `router.start()` resolves. The `routeState` signal narrows to `Signal<{ route: State<P>; previousRoute?: State }>` — templates use `routeState().route.name` directly. `injectRouteNode(name)` is unchanged.

## 0.5.0

### Minor Changes

- [#552](https://github.com/greydragon888/real-router/pull/552) [`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `injectRouteExit` and `injectRouteEnter` ([#547](https://github.com/greydragon888/real-router/issues/547))

  Angular parity with the React adapter ([#544](https://github.com/greydragon888/real-router/issues/544), [#548](https://github.com/greydragon888/real-router/issues/548)). Identical context types and option shapes; idiomatic Angular implementation uses `inject(DestroyRef)` (for the leave subscription) and `effect()` (for the enter watcher). Both must be called within an injection context.
  - **`injectRouteExit(handler, options?)`** — wraps `router.subscribeLeave` with reentrant abort pre-check and same-route skip (default `true`). Cleanup is bound to the injection context's `DestroyRef`.
  - **`injectRouteEnter(handler, options?)`** — fires `handler` once when the component is created as a result of a navigation. Skip-initial via `route.transition.from`, skip-same-route default. Reads from `injectRoute()` (`{ routeState, navigator }`) inside `effect()`; cleanup wired through the active context's `DestroyRef`.

  ```ts
  @Component({ ... })
  class FormComponent {
    constructor() {
      injectRouteExit(async ({ signal }) => {
        await this.api.saveDraft(this.form, { signal });
      });

      injectRouteEnter(({ route, previousRoute }) => {
        analytics.track("page_enter", { route: route.name, from: previousRoute.name });
      });
    }
  }
  ```

  **Handler-reactivity caveat:** `inject*` functions run **once** during component construction; the handler is captured at injection time. The common Angular pattern is to pass a class method whose identity is stable across change detection. To vary behavior over time, read signals **inside** the handler body. See `packages/angular/CLAUDE.md` for details.

  Types exported: `RouteExitContext`, `RouteExitHandler`, `UseRouteExitOptions`, `RouteEnterContext`, `RouteEnterHandler`, `UseRouteEnterOptions`.

- [#552](https://github.com/greydragon888/real-router/pull/552) [`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `viewTransitions` option to `provideRealRouter()` for View Transitions API integration ([#498](https://github.com/greydragon888/real-router/issues/498))

  Opt in with `provideRealRouter(router, { viewTransitions: true })` to animate route transitions via the browser's View Transitions API. The option is a boolean — utility is either enabled or no-op (SSR, Firefox without VT support).

  ```ts
  import { provideRealRouter } from "@real-router/angular";

  bootstrapApplication(AppComponent, {
    providers: [provideRealRouter(router, { viewTransitions: true })],
  });
  ```

  Customization is pure CSS via `::view-transition-*` pseudo-elements and `view-transition-name`. See the [View Transitions wiki page](https://github.com/greydragon888/real-router/wiki/View-Transitions) for patterns (hero morph, per-area transitions, direction-aware animations).

  Teardown is wired through `DestroyRef` — same architectural pattern as the existing `scrollRestoration` option ([#497](https://github.com/greydragon888/real-router/issues/497)).

### Patch Changes

- Updated dependencies [[`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2)]:
  - @real-router/core@0.50.2

## 0.4.0

### Minor Changes

- [#539](https://github.com/greydragon888/real-router/pull/539) [`2f39d54`](https://github.com/greydragon888/real-router/commit/2f39d54f82dfb62da5309d8520d4c7d8281c52d6) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `RouteSelf` directive (`<ng-template routeSelf>`) for the parent-as-list pattern ([#538](https://github.com/greydragon888/real-router/issues/538))

  `RouteSelf` is a structural directive (mirrors `RouteMatch`/`RouteNotFound`)
  that marks an `ng-template` as the "self" slot for `<route-view>`. The
  template is rendered when the active route name equals the parent
  `<route-view>`'s `routeNode` input and no descendant `RouteMatch` is active.

  ```html
  <route-view [routeNode]="'users'">
    <ng-template routeSelf>
      <users-list />
    </ng-template>
    <ng-template routeMatch="profile">
      <user-profile />
    </ng-template>
  </route-view>
  ```

  Priority: `RouteMatch` (descendant) → `RouteSelf` (active equals `routeNode`)
  → `RouteNotFound` (`UNKNOWN_ROUTE`). Multiple `RouteSelf` instances follow
  first-wins (declaration order from `contentChildren`). Exported as `RouteSelf`
  from `@real-router/angular`.

## 0.3.0

### Minor Changes

- [#502](https://github.com/greydragon888/real-router/pull/502) [`dcfd9cc`](https://github.com/greydragon888/real-router/commit/dcfd9cc2578c22449d2653d25d0b09a0fdb74681) Thanks [@greydragon888](https://github.com/greydragon888)! - Add opt-in scroll restoration via `provideRealRouter(router, { scrollRestoration })` ([#497](https://github.com/greydragon888/real-router/issues/497))

  `provideRealRouter` now accepts an optional options bag. When `scrollRestoration` is provided, the adapter creates a `createScrollRestoration` instance via `provideEnvironmentInitializer`; teardown is wired through `DestroyRef`.

  ```ts
  import { provideRealRouter } from "@real-router/angular";

  bootstrapApplication(AppComponent, {
    providers: [
      provideRealRouter(router, { scrollRestoration: { mode: "restore" } }),
    ],
  });
  ```

  Supports `manual` / `top` / `restore` modes and a custom scroll container. Direction is read from `@real-router/navigation-plugin`'s `state.context.navigation`; position is persisted across reloads via `sessionStorage` + `pagehide`.

## 0.2.2

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0
  - @real-router/sources@0.7.2

## 0.2.1

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0
  - @real-router/sources@0.7.1

## 0.2.0

### Minor Changes

- [#479](https://github.com/greydragon888/real-router/pull/479) [`1107380`](https://github.com/greydragon888/real-router/commit/11073804666e724008847c6b34b20b445f1d6f39) Thanks [@greydragon888](https://github.com/greydragon888)! - Add generic type parameter to `injectRoute<P>()` / `RouteSignals<P>` ([#464](https://github.com/greydragon888/real-router/issues/464))

  `injectRoute<P>()` now accepts an optional generic so `routeState().route?.params` is typed without `as` casts. `RouteSignals<P>` is likewise generic, defaulting to `Params`. Runtime is unchanged — the cast happens once inside the function.

  ```typescript
  type SearchParams = { q: string; sort: string } & Params;

  const route = injectRoute<SearchParams>();
  const q = route.routeState().route?.params.q; // typed as string
  ```

### Patch Changes

- Updated dependencies [[`1107380`](https://github.com/greydragon888/real-router/commit/11073804666e724008847c6b34b20b445f1d6f39)]:
  - @real-router/sources@0.7.0

## 0.1.1

### Patch Changes

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - refactor: RouterErrorBoundary uses shared `createDismissableError` from `@real-router/sources` — removes local `dismissedVersion` state duplication ([#467](https://github.com/greydragon888/real-router/issues/467))

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: memory leak in `injectRouterTransition` / `RouterErrorBoundary` via shared cached source ([#467](https://github.com/greydragon888/real-router/issues/467))

  Migrated `injectRouterTransition` and `RouterErrorBoundary` to `getTransitionSource` / `getErrorSource` from `@real-router/sources`. The cached shared wrapper ignores external `destroy()` — safe alongside `sourceToSignal.destroy()` that runs in `DestroyRef.onDestroy`.

- Updated dependencies [[`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3), [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3), [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3)]:
  - @real-router/sources@0.6.0

## 0.1.0

### Minor Changes

- [#468](https://github.com/greydragon888/real-router/pull/468) [`5dddc5c`](https://github.com/greydragon888/real-router/commit/5dddc5c364efa265124c217c60a04b860f8d716b) Thanks [@greydragon888](https://github.com/greydragon888)! - Initial Angular 21 adapter for Real-Router ([#462](https://github.com/greydragon888/real-router/issues/462))

  New package `@real-router/angular` — signal-based, zoneless-compatible bindings for Angular 21+. Built with ng-packagr (partial Ivy compilation, FESM2022 ESM-only output).

  **Public API:**
  - `provideRealRouter(router)` — environment providers for DI
  - Injection tokens: `ROUTER`, `NAVIGATOR`, `ROUTE`
  - `inject*` functions: `injectRouter`, `injectNavigator`, `injectRoute`, `injectRouteNode`, `injectRouteUtils`, `injectRouterTransition`, `injectIsActiveRoute`
  - Components: `RouteView`, `RouterErrorBoundary`, `NavigationAnnouncer`
  - Directives: `RouteMatch`, `RouteNotFound`, `RealLink`, `RealLinkActive`
  - `sourceToSignal(source)` — bridge for RouterSource to Angular Signal

  **Features:**
  - Signal-first reactive state via `sourceToSignal` (no RxJS dependency)
  - Declarative route matching with `<route-view>` + `ng-template routeMatch="..."` / `ng-template routeNotFound`
  - WCAG-compliant navigation announcements via `NavigationAnnouncer` component
  - Link shipped with `shallowEqual`-based props equality from day 1 (same hot-path optimization as the other adapters)
  - Shared `dom-utils` (link utilities, route announcer) materialized from `shared/dom-utils/` via `prebundle` script — ng-packagr does not follow symlinks the same way tsdown does

  **Coverage threshold 94/84/94/94 (statements/branches/functions/lines)** — JIT TestBed does not bind signal `input()` in templates, so directive callbacks and `contentChildren` paths are unreachable without AOT. See `packages/angular/CLAUDE.md` for the full list of lines excluded from JIT coverage.

  **Peer dependencies:** `@angular/core >= 21.0.0`, `@angular/common >= 21.0.0`.
