# @real-router/preact

## 0.36.0

### Minor Changes

- [#3540](https://github.com/greydragon888/real-router/pull/3540) [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce) Thanks [@greydragon888](https://github.com/greydragon888)! - Export every type that the components and the hooks show ([#3454](https://github.com/greydragon888/real-router/issues/3454))

  A library that emits declarations (`declaration: true`) can put any export of the package under a name of its own, or wrap it: `export const AppRouter = RouterProvider`. TypeScript refused `RouterProvider`, `RouteView`, `useRoute`, `useRouteNode` and, under pnpm, `useRouteUtils` there, with TS4023 or TS2883, because a type inside them had no name to import.

  New types:

  - `RouterProviderProps`, and the options it takes: `RouteAnnouncerOptions`, `ScrollRestorationOptions`, `ScrollSpyOptions`
  - `RouteContext`, which `useRoute()` and `useRouteNode()` return
  - `RouteUtils`, which `useRouteUtils()` returns

  Such a library lists `@real-router/core` in its `dependencies` or `peerDependencies`, beside the adapter: types of core stand in its declarations.

### Patch Changes

- Updated dependencies [[`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce), [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce), [`43ddeeb`](https://github.com/greydragon888/real-router/commit/43ddeebc762e4fd9143e319f65e90f1077e6b0ce)]:
  - @real-router/core@0.201.0
  - @real-router/route-utils@0.5.0
  - @real-router/sources@0.23.0

## 0.35.0

### Minor Changes

- [#3522](https://github.com/greydragon888/real-router/pull/3522) [`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f) Thanks [@greydragon888](https://github.com/greydragon888)! - Open the parent of an index route from a `<Link hash>` ([#3320](https://github.com/greydragon888/real-router/issues/3320))

  An index route and its parent have one URL under the default `trailingSlash`, and `@real-router/core` takes them for two pages now. On the page of `users.index`, `<Link routeName="users" hash="team">` opens `users` at `#team`. Without `force: true` or `reload: true` in its `routeOptions`, it moved the fragment of `users.index`.

  On a 404, a `<Link>` to the route of its URL opens that page. Without these options core refused it with `SAME_STATES`.

  **Breaking Change:** to move the fragment of an index route, name that route: `<Link routeName="users.index" hash="team">`.

  `createDirectionTracker` takes the address of a 404 page from the URL plugin. Under `browser-plugin` it could label a Back from the 404 `"forward"`. Under `hash-plugin`, or with a `base`, it could label `"back"` the first `navigate()` after a Back had closed a dialog over the 404.

### Patch Changes

- Updated dependencies [[`bf2c528`](https://github.com/greydragon888/real-router/commit/bf2c5282d18af2b2fe5b3122c15f5401563c2a9f)]:
  - @real-router/core@0.198.0

## 0.34.0

### Minor Changes

- [#3500](https://github.com/greydragon888/real-router/pull/3500) [`40aacfa`](https://github.com/greydragon888/real-router/commit/40aacfa9bd356d7512be7f80bdef6616794b01c1) Thanks [@greydragon888](https://github.com/greydragon888)! - `RouterContext`, `NavigatorContext` and `RouteContext` are no longer exported ([#3479](https://github.com/greydragon888/real-router/issues/3479))

  **Breaking Change:** the contexts that `RouterProvider` fills are internal to the adapter, as in `@real-router/react`. The hooks return what they hold:

  - `useContext(RouterContext)` → `useRouter()`
  - `useContext(NavigatorContext)` → `useNavigator()`
  - `useContext(RouteContext)` → `useRoute()`

  Outside a `RouterProvider` these hooks throw, where `useContext()` gave `null`, and `useRoute()` throws while the router shows no page. A test that filled a context by itself renders the `RouterProvider` with a router. TypeScript may suggest `RouteEnterContext` or `RouteExitContext` in the place of a missing name: those are the types that `useRouteEnter()` and `useRouteExit()` hand to their handlers.

### Patch Changes

- [#3500](https://github.com/greydragon888/real-router/pull/3500) [`40aacfa`](https://github.com/greydragon888/real-router/commit/40aacfa9bd356d7512be7f80bdef6616794b01c1) Thanks [@greydragon888](https://github.com/greydragon888)! - A component that waited for its data follows the route ([#3479](https://github.com/greydragon888/real-router/issues/3479))

  The user goes on while a part of a server page still waits for its data. The address changed and the data came, but that part stayed on the page before, and heard no click, until the user left the page. Preact does not draw a component that was told of an update while it waited. The adapter has it drawn now. For this it mends `<Suspense>` of `preact/compat`, for every component of the page.

  - `useRoute()` and `<Await>` showed the page before, and `useRouteEnter()` did not call its handler, when a component stood between the `<Suspense>` and the one that waits. `useRouteNode()` showed it when a part inside the page waited from the start and the user went on twice.
  - It happened without a server, too: to a page in `memo()` behind its fallback, after three quick clicks, under a layout that reads the route.
  - When several parts wait under one `<Suspense>`, each is drawn in its own place. One could land beside another, or Preact threw `NotFoundError`, also on a page where nobody had gone on.
  - After an error that no boundary under the `RouterProvider` has caught, and after a fallback above it, the components that read the route missed one navigation. They follow the next one now.

  What to look at in an application:

  - A `<Suspense>` waits for all that waits under it. A slow part follows the route now, so the page before, or the fallback, can stay until its data have come, too. Before, a quick part right in the `<Suspense>` could come first, and the slow one stayed on the page before. Give each part a `<Suspense>` of its own.
  - When the data of such a part fail, the error reaches the error boundary. Before, the markup of the server stayed.
  - Such a part has the text of the new page, but keeps the attributes that the server wrote, the `href` of a link among them, until they change again. A `key` from the route avoids it: `<User key={id} />`.
  - A part can be lost where three `<Suspense>` stand right inside one another, or where a portal goes into the element that the application is drawn into. Put an element between the boundaries, and draw the application into an element of its own.
  - A test that mocks `preact/compat` has to give it a `Suspense`.

## 0.33.0

### Minor Changes

- [#3498](https://github.com/greydragon888/real-router/pull/3498) [`583696f`](https://github.com/greydragon888/real-router/commit/583696ff90c6e0a056b426130be0dc1612f42516) Thanks [@greydragon888](https://github.com/greydragon888)! - `RouterProvider` keeps the options that it mounts with ([#3353](https://github.com/greydragon888/real-router/issues/3353))

  In an application that gives one page options of its own, each page was scrolled by the options of the page before it. With `scrollRestoration={{ mode: page === "chat" ? "top" : "restore" }}`, Back from the chat opened the page at its top, not where the visitor had left it. With no `scrollRestoration` on the chat, the page after it opened where the chat was scrolled to. A page that came after one with `announceNavigation` off was not announced.

  **Breaking Change:** `announceNavigation`, `scrollRestoration`, `scrollSpy` and `viewTransitions` are read when the provider mounts. One that is off then stays off, and one that is on stays on with its values. A value from an effect or a request comes too late. A provider under a `<Suspense>` keeps its options when a page suspends, too. Another `router` takes the options that come with it.

  As before, `prefix`, `getAnnouncementText` and `scrollContainer` may change. The box is that of the option: a page that gives no `scrollRestoration` names none, and there the window is scrolled.

  `announceNavigation={false}` silences an announcer until the option is on again. Its region stays in the page, where it was removed before.

  **Migration:**

  - To switch an option by a setting of the user, give the provider a `key` that follows the setting. Everything below the provider mounts anew.
  - Read a media query as you render, not in an effect. In a page from the server `useSyncExternalStore` gives the answer of the server first, and that of the browser comes too late. To switch view transitions off, leave the option on and take the animations away in CSS.
  - Give all the pages the same options. A page that opens elsewhere than at its top scrolls itself, in `requestAnimationFrame`. One `selector` of `scrollSpy` can name the headings of every page.

## 0.32.0

### Minor Changes

- [#3493](https://github.com/greydragon888/real-router/pull/3493) [`7ab58aa`](https://github.com/greydragon888/real-router/commit/7ab58aa8ac402544b3d2359927a9f1a47c1fb597) Thanks [@greydragon888](https://github.com/greydragon888)! - `announceNavigation` announces a page by its own `<h1>`, and waits for it ([#3351](https://github.com/greydragon888/real-router/issues/3351))

  It took the first `<h1>` of the document, two frames after the navigation. Under an animation keyed by the page, such as `<AnimatePresence>` of Motion, that was the `<h1>` of the page on its way out: "Navigated to Home" was said on About, and the `<h1>` of About did not get the focus. An `<h1>` in the header of the application was announced in place of that of the page. A page whose code or data was loading was announced by `document.title`, and its `<h1>` did not get the focus either.

  - The `<h1>` of a page is one that was not on the screen, with that text, when the user left the last page. The announcer passes over a hidden `<h1>` and that of a page on its way out, which is `inert`, as Motion makes it, or has a `*-leave-active` class.
  - It waits for that `<h1>` for up to a second. A text of `getAnnouncementText` is announced at once, and the focus alone waits.
  - An `<h1>` that comes later than the page, or gets its text later, leaves the focus to a user who has pressed something meanwhile, and to a field that the page has focused. On a page that opens with no `<h1>` on the screen it leaves it to a button or a dialog that the page has focused, too.
  - A page that the user comes back to from one that had not been announced yet is announced again.

  **Breaking Change:** the announcement may come later than two frames after the navigation, and the focus may move later than the announcement.

  - A page without an `<h1>`, in an application that has shown one, is announced by its title after a second, and not at all if the user leaves it before that. An `<h1>` that all the pages share is announced after half a second. Give each page an `<h1>` outside of the part that loads, or its text by `getAnnouncementText`.
  - An `<h1>` that comes later than the page did not take the focus before. Now it takes it also from a field that had it when the user left the last page: a filter that is focused before the first record of its list opens, a search box that opens its page as the user tabs to it. Focus the filter after the navigation, and open the page of the search box at the first letter.
  - A page that a dialog makes `inert` as it opens is announced by its title, unless the dialog has an `<h1>`.

## 0.31.0

### Minor Changes

- [#3491](https://github.com/greydragon888/real-router/pull/3491) [`eab54b4`](https://github.com/greydragon888/real-router/commit/eab54b43c8c4e58e80baf17f7e9a9675b7890f92) Thanks [@greydragon888](https://github.com/greydragon888)! - A page of a `<RouteView>` runs its `useRouteExit` handler once when the visitor is sent on before the next page is shown ([#3484](https://github.com/greydragon888/real-router/issues/3484))

  The router moves on at once, and Preact shows the next page a moment later. A redirect may come in between: an `onEnter` of `lifecycle-plugin`, or a `router.subscribe()` listener added before the app renders, sends a signed-out visitor from `/admin` to the login page with `queueMicrotask(() => router.navigate("login"))`. The page that the visitor had left was still on the screen, and its exit handler ran once more, for the exit from `/admin`. When the handler waits for `animationend`, the app stayed on `/admin`, with nothing in the console. With such a handler it stayed on the 404 after a log-out that takes routes away and navigates in the same task.

  - A page of a `<RouteView>` that has had its exit does not run the handler for the exit from a page that has not been shown. When the visitor is sent back to it, the handler runs for that, and for the next exit from its route.
  - In a header or a layout, and on a page that a `switch` of your own shows, the handler runs for each navigation, as before.
  - As long as the route that is left has not been shown, the router waits for a handler no longer than its component is on the page.

  **Breaking Change:** two things are different for the exit from a route that has not been shown.

  - A page of a `<RouteView>` that has had its exit does not run its handler for it any more. A handler that has to run for each navigation goes into a component around the `<RouteView>`.
  - The router does not wait any more for a handler whose component has gone, and an error that comes later does not refuse the navigation. Work that the navigation has to wait for, or that may refuse it, goes into a component that stays on the page.

### Patch Changes

- Updated dependencies [[`eab54b4`](https://github.com/greydragon888/real-router/commit/eab54b43c8c4e58e80baf17f7e9a9675b7890f92)]:
  - @real-router/sources@0.22.0

## 0.30.0

### Minor Changes

- [#3489](https://github.com/greydragon888/real-router/pull/3489) [`87f963f`](https://github.com/greydragon888/real-router/commit/87f963f21684596487b978a1898191c757dddb3c) Thanks [@greydragon888](https://github.com/greydragon888)! - `announceNavigation` announces the page that a link opens after a first page that did not open ([#3364](https://github.com/greydragon888/real-router/issues/3364))

  A guard can refuse the first page, or no route can match its address under `allowNotFound: false`. The router runs then, and a link opens a page. The announcer took that page for the page load: it said nothing, and the focus did not move to the `<h1>`.

  - The page load is the page that `start()` opens, or the one that a guard sends it to. It is not announced, as before.
  - When that page does not open, the next one is a navigation, whoever opens it: a link, the app, `navigateToNotFound(path)`. It is announced, and its `<h1>` takes the focus, as after any link.
  - Another `start()` after the failure loads the page anew, and its page is not announced.

  **Breaking Change:** a page that the app itself opens after the failure is announced, too.

  - On the login page of `start().catch(() => router.navigate("login"))` the `<h1>` takes the focus from a field with `autofocus`. To leave the focus in the field, redirect in the guard, or open the page with `router.start("/login")`.
  - The page that a `start` interceptor opens by a second `next()` is announced, though `start()` ends with it. To keep it silent, redirect in the guard; for an address that no route matches, ask `api.matchPath(path)` first and call `next()` once.

## 0.29.0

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

## 0.28.0

### Minor Changes

- [#3480](https://github.com/greydragon888/real-router/pull/3480) [`69bd52c`](https://github.com/greydragon888/real-router/commit/69bd52cd75a1c757fbaec17264b0452a10fe17eb) Thanks [@greydragon888](https://github.com/greydragon888)! - The adapter needs Preact 11.3.0 or later ([#3476](https://github.com/greydragon888/real-router/issues/3476))

  **Breaking Change:** the peer dependency is `preact` `>=11.3.0`, where it was `>=10.28.0 || ^11.0.0-0`. An earlier Preact can draw a page wrong after the user has left it:

  - on 10.28.0 to 10.28.2 a page that waits for its data again stays on the screen beside the next one;
  - on 10.28 and 10.29 a server-rendered `lazy()` page, left before its code has come, shows `[object Object]` when it is opened again;
  - on 11.0 to 11.2 the cleanup of the page can undo what the next one has set, the title of the document for one.

  **Migration:** follow the [upgrade guide of Preact](https://preactjs.com/guide/v11/upgrade-guide). With server rendering, take `preact-render-to-string` 6.8.2 or later too: an older one returns an empty string, without an error. What else an application notices is in [Moving to Preact 11.3](https://github.com/greydragon888/real-router/wiki/Preact-Integration#moving-to-preact-113). An application that stays on Preact 10 keeps `@real-router/preact` 0.27.

## 0.27.4

### Patch Changes

- [#3474](https://github.com/greydragon888/real-router/pull/3474) [`72f1670`](https://github.com/greydragon888/real-router/commit/72f1670c63af4d5f27bda9e978be50080fcc2a36) Thanks [@greydragon888](https://github.com/greydragon888)! - A page that suspends can be left again, and nothing of it stays in memory ([#3470](https://github.com/greydragon888/real-router/issues/3470))

  When a component throws a promise on its first render, as `use()` of Preact 11 and `useSuspenseQuery()` of TanStack Query do, Preact runs the layout effects of that render later and never cleans them up. The adapter subscribed in such effects. A page behind `lazy()` was not affected.

  - **The page could not be left** when its `useRouteExit` handler reads its own element, as an exit animation does: the router refused every navigation with a `TypeError`, by a link and by Back. Any other handler ran twice as the page was left, and once more at each later navigation. This came with 0.26.2.
  - **Every visit stayed in memory** when the page itself calls `useRouteNode` or `useRouterTransition`. This came with 0.27.2.
  - **On Preact 10, a page that suspends while it hydrates** and sets a state of its own in a `useEffect`, such as a `mounted` flag, could stay on the route it was hydrated with (since 0.27.2), and its exit handler did not run (since 0.26.2).

  `useRouteExit` listens from the `useEffect` of its component on again, as before 0.26.2 and as in `@real-router/react`. Preact runs that effect after the paint, so:

  - A page that is left earlier runs no exit handler, and the router does not wait for one: a page that redirects from its `useLayoutEffect`, or the page in between when an app navigates twice within a frame.
  - A layout that opens together with its page does not hear a redirect that the page makes as it mounts.
  - A test that mounts with `render()` of `preact` and leaves the page at once puts the mount into `act()`. `render()` of `@testing-library/preact` does that itself.

## 0.27.3

### Patch Changes

- [#3471](https://github.com/greydragon888/real-router/pull/3471) [`a9f3f82`](https://github.com/greydragon888/real-router/commit/a9f3f82da246a5b6d9c57c86b013c82e00f7b0e3) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollSpy` follows the scroll box of the page, the tab or the dialog that the app shows now ([#3346](https://github.com/greydragon888/real-router/issues/3346))

  - **With a scroll box of its own on each page**, as with `scrollContainer: () => document.querySelector("main")`, the URL kept a section of the page before, `/about#home-5`, and did not follow the reader on the next one. The spy now goes over to the box that the function names, and the next page gets the hashes that it gets when it is opened directly: also when its box comes with the data, when the page before leaves with an animation, and when it has no box and scrolls the window. Tabs that unmount their boxes, or hide them with `hidden` or `display: none`, are followed as well. Where two boxes both stay on the screen, as two panes do or tabs that hide with `visibility: hidden`, the spy goes over with the reader's next scroll at the latest.
  - **A box that a component keeps in its state**, `scrollContainer: () => box`, was never found: the spy called the function of the first render, and the window stood in for the box. It now calls the one given last.
  - **While a dialog or a panel with a scroll box of its own is open** and the function names it, the sections that the reader comes to in it get into the URL. Once it has closed, the URL names the section of the page again; only a page that scrolls the window and has no section at all keeps the one of the dialog, as before. A tab that was hidden names its section again when it comes back, and has no hash if it had none.
  - At a URL that no route matches the spy tried to write a hash, and the app got a navigation error, which `RouterErrorBoundary` showed. It writes nothing there now.
  - An element that has left the page counts as `null`, that is as the window, for `scrollRestoration` too. When the function still answered with such a box, the next page was not scrolled to its top.
  - **With `scrollRestoration`, a link that closes a panel with a path and a scroll box of its own opens the page at its top.** The link takes the hash of the address along, and that one names a section of the panel now. Close the panel by going back, or by a link with `routeOptions={{ replace: true }}`, and the page stays where it was.
  - `scrollContainer` is called more often: at each look at the page, after each navigation, after each new options object, when its box comes on the screen or leaves it, and at each `scroll` event of another box. Keep it cheap, as a `querySelector` is, and let it name the box of the page alone: `document.querySelector(".scroll")` also finds a side bar of that class that stands first in the document. It is called on a page without the box, too, and should answer `null` there: an error that it throws is an uncaught one.
  - The hashes of these pages are commits of the router, as all others are: with `viewTransitions` each runs a transition, and with `announceNavigation` one that comes seven seconds or more after the last announcement moves the focus to the `<h1>` ([#3349](https://github.com/greydragon888/real-router/issues/3349)).
  - Not covered yet: an app that keeps the box in a variable that nothing clears, and a reader who goes on less than 250 ms after the data have brought it. The next page then keeps the hash of the page before last until the reader goes to another one ([#3462](https://github.com/greydragon888/real-router/issues/3462)).
  - The spy is about 1.2 kB larger (minified, brotli).

## 0.27.2

### Patch Changes

- [#3467](https://github.com/greydragon888/real-router/pull/3467) [`e1e14b7`](https://github.com/greydragon888/real-router/commit/e1e14b7f561c8abf04a8ebe5c780d972c399ec03) Thanks [@greydragon888](https://github.com/greydragon888)! - No frame is painted on a route that the router has already left ([#3270](https://github.com/greydragon888/real-router/issues/3270))

  The hooks and components that show the route subscribed to the router after the browser had painted, and until then they showed what they had read before. One frame could be wrong:

  - A `<Link>` whose params change with the route, such as "Next" in a paged list, was painted active for its new target.
  - A `<RouteView>` whose `nodeName` follows the route, `nodeName={route.name.split(".")[0]}`, was painted empty. `useRouteNode(name)` answered for the previous `name`.
  - `<RouterProvider>` with another `router` handed down the new `navigator` with the route of the old router. On Preact 11 a `useRouteNode()` that had waited in `<Suspense>` came back with the route from before.
  - When the first of two navigations in a row opened a section, `await router.navigate("users.list"); await router.navigate("users.profile")`, the section was painted with the list.
  - A page that redirects from its `useLayoutEffect` was painted when the application started on it. When it opened together with a menu, the menu was painted with the link to that page active.

  A page that redirects from its `useEffect` is still painted for a frame: Preact runs `useEffect` after the paint.

  `useRouterTransition()` now renders its component once for a navigation that starts and ends before Preact renders, as in `@real-router/react`. It did not render it at all.

## 0.27.1

### Patch Changes

- [#3453](https://github.com/greydragon888/real-router/pull/3453) [`19caebf`](https://github.com/greydragon888/real-router/commit/19caebfdcf29b960ba7bd2c9a27ea0ff3e702a1c) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove a redundant `?? undefined` from the class name of `<Link>` for `typescript-eslint` 8.79; behavior is unchanged ([#3452](https://github.com/greydragon888/real-router/issues/3452))

  A link that adds no active class passes its `className` on as it is.

## 0.27.0

### Minor Changes

- [#3443](https://github.com/greydragon888/real-router/pull/3443) [`a1dd931`](https://github.com/greydragon888/real-router/commit/a1dd9317494ae7508b07181759a9c67ab995773a) Thanks [@greydragon888](https://github.com/greydragon888)! - `<RouteView>` shows `<RouteView.NotFound>` ahead of `<RouteView.Self>` on a 404 ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  Both match there in a view whose `nodeName` follows the route, `nodeName={route.name.split(".")[0]}`. `<RouteView.Self>` came first, so such a view showed the index page of a section at an unknown URL when it had no `<RouteView.Match>`, or only `exact` ones.

  - To show that page at an unknown URL, put it in `<RouteView.NotFound>`.

### Patch Changes

- [#3436](https://github.com/greydragon888/real-router/pull/3436) [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf) Thanks [@greydragon888](https://github.com/greydragon888)! - `<RouteView>` shows `<RouteView.NotFound>` when its page calls `router.navigateToNotFound()` ([#2946](https://github.com/greydragon888/real-router/issues/2946))

  The router went to the not-found page at the same URL, and the screen kept the page that had found no record. A page of a nested `<RouteView>` went, and left its layout empty.

  - A `<RouteView>` without a `<RouteView.NotFound>` is empty there, as at any URL the router does not know. Give it one.
  - A `<RouteView>` whose `nodeName` follows the route, `nodeName={route.name.split(".")[0]}`, shows its `<RouteView.NotFound>` on a 404. At an unknown URL it threw `Segment contains invalid characters`, and the application was gone from the page.
  - An answer that comes after the visitor has left the page opens the 404 over the next one, where it went unseen before. Compare `router.getState()?.path` with the path of the request before calling `navigateToNotFound()`.
  - After `force: true` onto the page shown and after `replace()` of the route table, `useRoute()` renders again, as after any other navigation, and `useRouteEnter()` with `skipSameRoute: false` runs for the `force`. An effect that depends on `route` and itself makes such a call no longer stops: let it depend on `route.path`.
  - A `replace()` of the route table that drops the route of the page shown puts `<RouteView.NotFound>` on the screen until the next navigation lands. To keep the page, leave its route in the new table.
  - After `force: true` onto the page shown, what a loader of `@real-router/ssr-data-plugin` published in `route.context` is gone until it runs again, as after a `reload`. Call `invalidate(router, "data")` ahead of the navigation.

- Updated dependencies [[`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf), [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf), [`1dae904`](https://github.com/greydragon888/real-router/commit/1dae904be93fc9fc0c84a166ddc9217a28d636cf)]:
  - @real-router/core@0.193.1
  - @real-router/sources@0.21.0

## 0.26.5

### Patch Changes

- [#3439](https://github.com/greydragon888/real-router/pull/3439) [`e69e605`](https://github.com/greydragon888/real-router/commit/e69e6055185fc2d77518c0f7943e0d1f1af1d95f) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollSpy` names the section on the screen while the page keeps changing, too ([#3428](https://github.com/greydragon888/real-router/issues/3428))

  - **Beside something that never stops changing**, a reply that streams in or a log, say, no section of the next page was active for as long as it changed, however far the reader scrolled: the spy looked for new headings only once the page had not changed for 250 ms. It now finds them within 250 ms, and looks for them again before it names a section. A page that is drawn anew all the time is followed as well.
  - **After a link that names no section**, such as `<Link hash="">`, no entry became active if an element that `selector` matches came right before the spy looked, about 0.7 s after the click, and soon went, or was drawn anew all the time, or if a log beside the text kept scrolling its own box. The same happened to a reader who had scrolled past a heading when the page added another one far below right after that. The section is named now.
  - **When the router started a while after the page**, or a guard held the first page that long, no entry was active until the reader scrolled. The section in the active zone is now named once the router has started.
  - An element around the page (`#root` under the selector `[id]`) no longer gets into the URL when the reader scrolls right after a redraw, nor when the last element with an `id` is not rendered, as a closed `<dialog>` or a data `<script>` is not.
  - A section that is drawn anew under the same `id` counts as the same one. A heading that the page adds below the current section waits for the reader to scroll; it used to take over once the page was quiet. One that stands nearer to the top of the active zone, inside the current box or in a column beside it still takes over. So a title beside the text that `selector` matches, such as the heading of a floating table of contents, can stay the current section until then: keep it out of `selector`.
  - After a link without a `hash` the spy now waits until the page has come to rest, as it does after the others. The first section gets into the URL up to 0.4 s later: in about 0.65 s instead of 0.4 s on a page that nothing scrolls. A reader who starts to scroll up within that time gets the section once the scroll stops.
  - While the page keeps changing, the spy reads it about four times a second, and more often where sections come and go: each time it calls `scrollContainer` and looks for `selector`. An element without an `id` no longer keeps the section below it out of the URL.
  - The spy is about 0.4 kB larger (minified, brotli).

## 0.26.4

### Patch Changes

- [#3419](https://github.com/greydragon888/real-router/pull/3419) [`74b6491`](https://github.com/greydragon888/real-router/commit/74b649148e1e764fff589df9fe59721c66180eb1) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollSpy` keeps the section that a link or an address names, and names the section on the screen after a link that names none ([#3369](https://github.com/greydragon888/real-router/issues/3369), [#3370](https://github.com/greydragon888/real-router/issues/3370))

  - **A click on an entry of the table of contents could make another entry active**, and so could opening the address of a section: the next heading took over when sections are short, and the last sections of a page lost to the one before them. The section that a `<Link hash>` or an opened address names now stays in the URL and stays active until the reader scrolls. It can be any element with that `id` that is not hidden, whether or not `selector` matches it.
  - **After a link that names no section**, such as `<Link hash="">` or one with an outdated `hash`, no entry was active until the reader reached the next section. The section in the active zone is now named once the page has come to rest, also when the new page puts new ids on the headings of the old one. The section that a reader scrolls to while a guard holds a navigation is no longer lost either.
  - **A hash that no element of the page has is now replaced after such a link too**, about 0.7 s after the click, if an anchor stands in the active zone. A link to `#signup` that only opens a dialog loses its hash that way. Give the dialog the `id`, and the hash stays until the reader scrolls. Until now such a hash was replaced on a page opened at it, and after a link that scrolled the page.
  - Once the reader scrolls, the next section takes over as soon as the current one has left the active zone. It was named late, or not at all, when its heading had been in the zone before that, or had gone by in one jump (End, Page Down). An element around the current section (`#app` under the selector `[id]`) and a title that stands still while the page scrolls no longer take over.
  - With `scrollRestoration`, a link that changes only the query no longer moves the hash to the next section when sections are short.
  - An outdated hash is replaced later than before: in about 0.7 s instead of 0.2 s on a page opened at it, and instead of 0.4 s after a link that scrolls the page. A scroll that begins within half a second of opening a page at a hash is followed once it has stopped.
  - The spy is 1.6 to 1.9 kB larger (minified, brotli).

## 0.26.3

### Patch Changes

- [#3398](https://github.com/greydragon888/real-router/pull/3398) [`c558afb`](https://github.com/greydragon888/real-router/commit/c558afbf4d2552886d225e03d83564b90f20e27d) Thanks [@greydragon888](https://github.com/greydragon888)! - With `scrollRestoration`, a page opened in a background tab no longer takes the position of the page before it ([#512](https://github.com/greydragon888/real-router/issues/512))

  A browser draws no frames in a background tab, so a page that the app opens there, as on a sign-out timer, is not scrolled to its place yet. When the document was reloaded or left at that moment, `RouterProvider` saved the position of the page before under the new page too. With `navigation-plugin` and a provider mounted before `router.start()`, the new page then opened scrolled to it after the reload or Back. A position is now saved only for the page that it belongs to.

## 0.26.2

### Patch Changes

- [#3373](https://github.com/greydragon888/real-router/pull/3373) [`d5db723`](https://github.com/greydragon888/real-router/commit/d5db723f65e80cb745b11735cb33af3e5c61a950) Thanks [@greydragon888](https://github.com/greydragon888)! - On Preact 11, a page that has already left no longer makes the router reject the next navigation ([#2659](https://github.com/greydragon888/real-router/issues/2659))

  - `useRouteExit` now unsubscribes while its page unmounts. Preact 11 delays the cleanup of a `useEffect` until after the next paint, so a navigation that started before that paint called the handler of a page that was gone. A handler that reads its own element through a ref found `null` there and threw, and the router rejected the navigation. This could happen when an app awaited `navigate()` and navigated again at once, when it called `history.back()` twice within 10 ms, and when the new page navigated from its own `useLayoutEffect`.
  - On Preact 10 and 11, a page that the app leaves before its first paint now hears its exit. Its handler was not subscribed yet, so the exit went past it. If the handler returns a promise, as an exit animation does, the router now waits for it there too.

## 0.26.1

### Patch Changes

- [#3347](https://github.com/greydragon888/real-router/pull/3347) [`2c4fea7`](https://github.com/greydragon888/real-router/commit/2c4fea7004777e3759652ca947176c8e5919ce50) Thanks [@greydragon888](https://github.com/greydragon888)! - Page announcements follow a language switch, and scroll restoration finds a container that a component keeps in its state ([#3335](https://github.com/greydragon888/real-router/issues/3335))

  - `RouterProvider` kept calling the `getAnnouncementText` of its first render. A function written inline sees the state of its own render, so after a language switch every page was still announced in the old language. The provider now calls the function of the last render. A `key` that was there to mount the provider again on such a switch is no longer needed.
  - A page whose announcement was still waiting when `prefix` changed was announced with the old one, or not at all. It is now announced with the new one.
  - `scrollRestoration` kept the `scrollContainer` of the first render too. For an element from `useState` that function returned `null` for good, so the window was scrolled in place of the container. The next page could open where the last one had been left, and Back did not restore the position. With the provider mounted before `router.start()`, a reload under `navigation-plugin` did not restore it either. The function of the last render is used now.
  - A page opened right after the mount is announced once the first 100 ms are over. Its text is now written at that moment, with the heading that the page has then. When several pages wait, `getAnnouncementText` is called for the last one only.
  - Within seven seconds of an announcement, another `getAnnouncementText` can give the same page another text, as after a language switch. The next change of the query or of the hash then announces the page again and moves the focus to its heading. Another `prefix` already did so.

## 0.26.0

### Minor Changes

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - `<RouterErrorBoundary>` passes the thrown error itself to `fallback` and `onError` ([#3088](https://github.com/greydragon888/real-router/issues/3088))

  **Breaking Change:** `RouterErrorBoundaryProps` types the first parameter of `fallback` and `onError` as `RouterError | Error`, not `RouterError`. `@real-router/core` now hands on what was thrown, so an error thrown by a guard reaches both callbacks as it is, where they got a `RouterError` coded `CANNOT_ACTIVATE` or `CANNOT_DEACTIVATE`. A callback that reads `error.code`, or declares the parameter as `RouterError`, stops compiling; in JavaScript `error.code` is `undefined` for an error that has none.

  - `fallback` is also shown for a navigation that fails before its transition starts, as when a `forwardTo` callback throws or `navigateToDefault()` has no default route; `toRoute` of `onError` is `null` then.

  **Migration:**

  ```diff
  + import { RouterError } from "@real-router/core";

    <RouterErrorBoundary
      fallback={(error, resetError) => (
        <div class="error-toast">
  -       {error.code} <button onClick={resetError}>×</button>
  +       {error instanceof RouterError ? error.code : error.name}
  +       <button onClick={resetError}>×</button>
        </div>
      )}
    >
  ```

- [#3341](https://github.com/greydragon888/real-router/pull/3341) [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2) Thanks [@greydragon888](https://github.com/greydragon888)! - The console names the error that leaves a `<Link>` without an `href` ([#2853](https://github.com/greydragon888/real-router/issues/2853))

  When the URL of a `<Link>` cannot be built, the anchor renders without an `href`. The line in the console blamed the route name for it, `Route "user" is not defined`, also when the route exists and a path param is missing or its `encodeParams` throws. For a route the router has, the line is now `[real-router] The href of route "user" could not be built. The element will render without an href attribute.`, and the error follows as the second argument. A misspelled route name is logged as before.

  A router without a URL plugin gave three kinds of links the path of the route they name, though a click on them fails. These links have no `href` now, and the console says why:

  - `routeParams` holds a query param of the route: pass it in `routeSearch`;
  - the route's `forwardTo` callback throws, or returns something other than the name of a route;
  - the route forwards to one whose URL cannot be built.

  **Breaking Change:** a log filter or a test that matches `is not defined` for a route the router has should match `could not be built`. A test that fails on any `console.error` can now fail on the three kinds of links above.

### Patch Changes

- Updated dependencies [[`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2), [`ca43f74`](https://github.com/greydragon888/real-router/commit/ca43f74cb68507d7c0f730c3be255195e35841c2)]:
  - @real-router/core@0.190.0
  - @real-router/sources@0.20.0

## 0.25.7

### Patch Changes

- [#3337](https://github.com/greydragon888/real-router/pull/3337) [`a32cbbc`](https://github.com/greydragon888/real-router/commit/a32cbbcbee434bc1372dc2a4be83c94ebb1f474d) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link>` updates the attributes and the handlers of its `<a>` when nothing else about the link changes ([#3249](https://github.com/greydragon888/real-router/issues/3249))

  - The link skipped a render that changed only props such as `title`, `aria-*`, `data-*`, `id`, `dangerouslySetInnerHTML` or a handler other than `onClick`. The `<a>` kept the old value, and the old handler ran, with the values of its own render. An unread count in a `title` stood still, and `@real-router/preload-plugin` still preloaded a link that had got `data-no-preload`.
  - A `key` that was there to make such a change arrive is no longer needed.
  - A link that gets a new function in such a prop on every render, as in `onMouseEnter={() => prefetch(id)}`, now renders with its parent, as it always did for an inline `onClick`. Where a long list renders often, pass the same function each time, from `useCallback` or from outside the component.

## 0.25.6

### Patch Changes

- [#3333](https://github.com/greydragon888/real-router/pull/3333) [`d50c06b`](https://github.com/greydragon888/real-router/commit/d50c06bf9d6cc233b377d9a0440675c91456457f) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link>` opens no route for a click that a handler has prevented, also when it has no `onClick` of its own ([#3328](https://github.com/greydragon888/real-router/issues/3328))

  - `preventDefault()` in a handler of something inside the link, such as an "Add to cart" button, keeps the route closed. `<Link>` read the call only if it had an `onClick`, and opened the route without one.
  - So does a listener that prevents the click on its way to the link, such as Bootstrap's for `data-bs-dismiss` and `data-bs-toggle`. Drop the attribute there and close the panel from the link's `onClick`.
  - Of two `<Link>`s that open in this tab, one inside the other, only the inner one opens its route. Both did, the outer one last, unless the outer one had an `onClick`.

## 0.25.5

### Patch Changes

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove code in the DOM helpers that no use of the adapter reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - The `<Link>` warning about a router this copy of core did not build no longer catches a throw from reading the router's brand.
  - With `announceNavigation`, the announcer no longer stamps a generation on `<html>` and on its region, and its teardown no longer guards a second call: each provider releases the region it captured, once.
  - The announcer region goes into `<body>` with no fallback to `<html>`: on a document without `<body>`, creating the region throws.
  - With `viewTransitions`, the helper no longer tracks whether the navigation succeeded: core aborts the leave signal of a navigation that does not succeed, and never of one that does.
  - With `scrollSpy`, the spy no longer checks for `document` or for an empty `selector`: the provider creates no spy for an empty `selector`, and the `IntersectionObserver` check covers a server.
  - With `scrollRestoration`, a replace is read from `transition.replace` alone: under `navigation-plugin` every `"replace"` navigation type comes with it.

- [#3316](https://github.com/greydragon888/real-router/pull/3316) [`89bb50e`](https://github.com/greydragon888/real-router/commit/89bb50ed99ee80ddc440125e40de18572388c0a4) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove code in the internal subscription hooks that no use of the adapter reaches ([#3290](https://github.com/greydragon888/real-router/issues/3290))

  - The hook behind the active state of `<Link>` no longer defaults its `strict` and `ignoreQueryParams` arguments. `<Link>` defaults its own `activeStrict` (`false`) and `ignoreQueryParams` (`true`) props and always passes a boolean, so the active state of a link is unchanged.
  - The `useSyncExternalStore` polyfill behind `<RouterProvider>`, `<Link>`, `<RouterErrorBoundary>`, `useRouteNode` and `useRouterTransition` no longer compares a new snapshot with `Object.is` before it sets it: Preact's state setter already skips the snapshot it holds, so an unchanged snapshot still re-renders nothing. It also drops its third parameter, a server snapshot it ignored.

## 0.25.4

### Patch Changes

- [#3259](https://github.com/greydragon888/real-router/pull/3259) [`b413bef`](https://github.com/greydragon888/real-router/commit/b413bef8299ac4e633ace13298537f62785bf937) Thanks [@greydragon888](https://github.com/greydragon888)! - `RouterProvider` completes hydration after its first render ([#3234](https://github.com/greydragon888/real-router/issues/3234))

  - In an effect that runs after the first render, and after the announcer and view transitions it sets up, `RouterProvider` calls `router.completeHydration?.()`. `@real-router/ssr-utils`' `hydrateRouter` adds that member when the address shows another state than the server rendered, and the call moves the router to the state the address shows. A router without it is not affected.
  - The announcer and view transitions treat the commit that completes hydration on the server's page as part of the page load: it is neither announced nor animated. A step to another page is announced and animated as any navigation is.
  - Scroll restoration captures no position on the commit that completes hydration: the position on screen belongs to the entry the browser opened. Until then, a navigation away from the state the server rendered, and a `pagehide`, save the position under that entry as well as under the server's path.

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

- [#3092](https://github.com/greydragon888/real-router/pull/3092) [`3c90943`](https://github.com/greydragon888/real-router/commit/3c909435bd0d41ec21aaeb070c4baddb8a5a7e37) Thanks [@greydragon888](https://github.com/greydragon888)! - Reorder the relative imports of `RouteView` for `eslint-plugin-import-x` 4.19; behavior is unchanged ([#3089](https://github.com/greydragon888/real-router/issues/3089))

  The import of `useRouteNode` from the hooks directory now comes before the sibling imports.

- Updated dependencies [[`3c90943`](https://github.com/greydragon888/real-router/commit/3c909435bd0d41ec21aaeb070c4baddb8a5a7e37)]:
  - @real-router/core@0.173.2

## 0.25.0

### Minor Changes

- [#3046](https://github.com/greydragon888/real-router/pull/3046) [`b4fb7c5`](https://github.com/greydragon888/real-router/commit/b4fb7c570fe4c32ff64a460d57ce05a8066c8c59) Thanks [@greydragon888](https://github.com/greydragon888)! - Move the fragment when a `<Link hash>` prints the page's URL with other values ([#3040](https://github.com/greydragon888/real-router/issues/3040))

  A `<Link hash>` to the page the router shows, asking for another fragment without `force: true` or `reload: true` in `routeOptions`, did not move the fragment when its values differed from the page's but printed the same URL — for example an empty array under any `arrayFormat`, `null` under `nullFormat: "hidden"`, a query key a plugin injects such as a persistent param, or the parent of an index route at the page's URL. Core refused the navigation as `SAME_STATES`: `<Link>` swallowed the rejection, and only error observers saw it — `RouterErrorBoundary` rendered its fallback, a plugin's `onTransitionError` received it. Such a click now re-commits the page with the new fragment and `force: true, hashChange: true`, and reports no error.

  **BREAKING CHANGE:** the bypass on such a click commits the page's name, params and query, not the link's. Before this change a bypass always carried the query the link was checked against. Nothing to migrate: the click was refused before.

  - Unchanged: a link whose values match the page, a link whose `routeOptions` carry `force: true` or `reload: true`, and a link on a 404 page.
  - `force` and `hashChange` are defined on the navigation options as `hash` is ([#2141](https://github.com/greydragon888/real-router/issues/2141)), so an accessor on `Object.prototype` can neither swallow them nor make the click throw.

## 0.24.8

### Patch Changes

- Updated dependencies [[`1e507e0`](https://github.com/greydragon888/real-router/commit/1e507e035dd898e4b22fc574277cd563446427ae)]:
  - @real-router/sources@0.17.0

## 0.24.7

### Patch Changes

- Updated dependencies [[`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265), [`8289e32`](https://github.com/greydragon888/real-router/commit/8289e32cbc67359a49dfa6a1bff358ea856c0265)]:
  - @real-router/core@0.158.0
  - @real-router/sources@0.16.0

## 0.24.6

### Patch Changes

- [#2914](https://github.com/greydragon888/real-router/pull/2914) [`6c94619`](https://github.com/greydragon888/real-router/commit/6c94619efe5248b3c4e8c24cb2a7c7b1663d4c3d) Thanks [@greydragon888](https://github.com/greydragon888)! - `scrollRestoration` restores the saved position on Back and Forward under `@real-router/browser-plugin` and `@real-router/memory-plugin` ([#2912](https://github.com/greydragon888/real-router/issues/2912))

  `mode: "restore"`, the default, read a step through history only from `state.context.navigation`, which `@real-router/navigation-plugin` alone writes. browser-plugin and memory-plugin commit a step as a replace, so under them Back and Forward — memory-plugin's `back()`, `forward()` and `go()` — took the replace skip and left the scroll where the page being left had it. The utility now also reads `state.context.browser.source` and `state.context.memory.direction`, and restores the position saved for the location, or the top when none is saved.

  - Under browser-plugin, a fragment navigation — an in-page anchor, `location.hash = …` — and Back from its entry onto the page it was made on still leave the scroll where it is. When that Back is the second of two quick Backs across the entry, pressed while an async guard of the landing route holds the first, it restores the page's saved position.
  - Without a `scrollContainer`, a restore is re-applied on each frame, for at most ten more, until the page is tall enough to hold the position, instead of one write that clamps short while the page still grows. A scroll the user makes during those frames is overridden.
  - A container restore stops at the first frame where the container can hold the position. A `behavior: "smooth"` restore into a container that already can writes once, instead of on every frame of the budget.
  - A navigation that commits while a restore is pending retires it, before its first write too, unless it is a replace on the same route that neither steps through history nor reloads — a scroll-spy update, a query synced into the URL. A push used to leave a container restore running, and it wrote the previous route's position onto the new page once that page grew.
  - Under jsdom, which lays nothing out, a restore of a saved position above 1 px calls `scrollTo` on each of up to 11 frames instead of once — a window restore, and an instant container restore whose stubbed `scrollTo` sets `scrollTop` to it. A test counting the calls sees it; stubbing `scrollHeight` and `clientHeight` so that the target can hold the position brings it back to one call.

  Under `@real-router/hash-plugin`, Back and Forward still leave the scroll where it was: the plugin publishes no step through history.

## 0.24.5

### Patch Changes

- [#2888](https://github.com/greydragon888/real-router/pull/2888) [`f4d68e9`](https://github.com/greydragon888/real-router/commit/f4d68e9c760568baf7a39c36713b4a90ddd9837e) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` labels the navigation after a URL plugin's return `forward` ([#2879](https://github.com/greydragon888/real-router/issues/2879))

  A URL plugin now holds the write of a navigation that commits while the plugin's return travels, so that return's `popstate` finds another address than the router's and arms the tracker's flag, with no transition behind it. The tracker spends such a flag when the next transition starts at the router's address: `<html data-nav-direction>` reads `forward` there, not `back`. A flag a transition's end passes on is left alone, so a Back replayed after another keeps `back`. Upgrade together with the URL plugin.

## 0.24.4

### Patch Changes

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - Announce the first navigation after `<RouterProvider announceNavigation>` mounts ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  The announcer leaves out the initial page load — the commit of `router.start()` on a router that had committed nothing when the announcer was created. It skipped the first navigation it observed instead, so in the canonical order, `await router.start()` and then render, the first navigation after mount was never announced. A `start()` after `stop()` on a router that had committed by then changes the page without a load, and is still announced. The same class of defect as [#2796](https://github.com/greydragon888/real-router/issues/2796).

- [#2800](https://github.com/greydragon888/real-router/pull/2800) [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` labels a Back pressed while another is held `back` ([#2796](https://github.com/greydragon888/real-router/issues/2796))

  A `popstate` that arrives while a transition is in flight belongs to the traversal a URL plugin starts after that transition. When the held transition left after it, or a navigation to another address was refused in the meantime, that `popstate`'s flag was spent, and its traversal landed labelled `forward`. Each traversal keeps its own flag now: the transition in flight spends only its own, and a refusal spends the waiting one unless it names another address. The same class of defect as [#2796](https://github.com/greydragon888/real-router/issues/2796).

  A Back that waits behind one a guard refuses or cancels quietly is dropped when the URL plugin returns to the entry the router shows, and its flag ends with that return: the next navigation is labelled `forward`. Before, a Back that waited behind a refused one left the next navigation labelled `back`.

- Updated dependencies [[`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c), [`b02d2e0`](https://github.com/greydragon888/real-router/commit/b02d2e0f3ac7145c7f561317e22032b32a5e472c)]:
  - @real-router/core@0.151.0

## 0.24.3

### Patch Changes

- [#2783](https://github.com/greydragon888/real-router/pull/2783) [`9213241`](https://github.com/greydragon888/real-router/commit/9213241980e2a73002420032ab4a1760d85e6db1) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` keeps the transition in flight through a refusal that starts no transition ([#2779](https://github.com/greydragon888/real-router/issues/2779))

  Core reports a navigation it refuses before starting one (`SAME_STATES` or `ROUTE_NOT_FOUND`, for instance) on `TRANSITION_ERROR`, and may do so while another transition is in flight. The tracker read any `TRANSITION_ERROR` as the end of the transition in flight, so a Back was published as `<html data-nav-direction="forward">` when such a refusal came in while an async `canDeactivate` guard held the Back, or while a navigation the Back then cancelled was in flight. It now settles on an error only when it is the transition's own, the one whose `toState` carries that transition's `context`; with no transition in flight every error settles, as before.

  When a listener registered before the tracker ends a transition inside `TRANSITION_START` — by aborting its signal or stopping the router — the tracker hears the end before the start and takes the transition to be in flight until the next navigation, as before. An unrelated refusal no longer cuts that short.

- Updated dependencies [[`9213241`](https://github.com/greydragon888/real-router/commit/9213241980e2a73002420032ab4a1760d85e6db1)]:
  - @real-router/sources@0.15.1

## 0.24.2

### Patch Changes

- [#2759](https://github.com/greydragon888/real-router/pull/2759) [`53a724f`](https://github.com/greydragon888/real-router/commit/53a724f16eee7997ec063554e4f28e2f21e1b3f0) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link>` without a URL plugin keeps an href that starts with `//` on the page's own origin ([#2758](https://github.com/greydragon888/real-router/issues/2758))

  Without a URL plugin the href is the router path, and an href that starts with `//` names a host — the one a modifier click, a middle click or "open in new tab" follows. Such a path, a splat value that begins with `/` under `urlParamsEncoding: "uri"` or `"none"`, now gets the `/.` prefix the URL plugins give it.

- Updated dependencies [[`53a724f`](https://github.com/greydragon888/real-router/commit/53a724f16eee7997ec063554e4f28e2f21e1b3f0)]:
  - @real-router/core@0.148.1

## 0.24.1

### Patch Changes

- [#2745](https://github.com/greydragon888/real-router/pull/2745) [`5f3acac`](https://github.com/greydragon888/real-router/commit/5f3acac2de96d2acc066260457c16b46852fba5b) Thanks [@greydragon888](https://github.com/greydragon888)! - `createDirectionTracker` keeps the navigation after a refused Back or Forward labelled `forward` ([#2740](https://github.com/greydragon888/real-router/issues/2740))

  The URL plugins take the browser back to the entry a refused Back or Forward started from, and that return fires a `popstate` that no transition follows. The tracker armed its flag on it and published `<html data-nav-direction="back">` on the next forward navigation. A `popstate` that lands on the URL of the router's current state — built with the URL plugin's `buildUrl` — no longer arms it. Without a URL plugin, or when `buildUrl` throws, every `popstate` arms it, as before.

## 0.24.0

### Minor Changes

- [#2588](https://github.com/greydragon888/real-router/pull/2588) [`6868ada`](https://github.com/greydragon888/real-router/commit/6868adacfd7d7deee8467ea662f21db5251d9543) Thanks [@greydragon888](https://github.com/greydragon888)! - Export `createDirectionTracker` from the package entry ([#2587](https://github.com/greydragon888/real-router/issues/2587))

  `createDirectionTracker(router)` writes `data-nav-direction="forward" | "back"` on `<html>` on every leave, so exit and entry animations can key off the navigation direction. Install it before `router.usePlugin(browserPluginFactory())`: both listen to `popstate`, and the tracker has to see the event first. `destroy()` removes the listener and the attribute; without a `document` (SSR) it returns a no-op instance. The `DirectionTracker` type is exported alongside. The API is unstable — it may change in a minor release.

## 0.23.0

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

## 0.22.0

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

## 0.21.2

### Patch Changes

- Updated dependencies [[`907fa45`](https://github.com/greydragon888/real-router/commit/907fa45276873c40e802ba4d5f0f66d4ba1142e0)]:
  - @real-router/core@0.133.0
  - @real-router/sources@0.14.40

## 0.21.1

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

## 0.21.0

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

## 0.20.2

### Patch Changes

- Updated dependencies [[`64fef0e`](https://github.com/greydragon888/real-router/commit/64fef0ef6156dc38cb7bef68edbd0530474bef26)]:
  - @real-router/core@0.132.0
  - @real-router/sources@0.14.39

## 0.20.1

### Patch Changes

- Updated dependencies [[`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec), [`2f389df`](https://github.com/greydragon888/real-router/commit/2f389dfacc9017dd79c43c42928c9339784403ec)]:
  - @real-router/core@0.131.0
  - @real-router/sources@0.14.38

## 0.20.0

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

## 0.19.5

### Patch Changes

- Updated dependencies [[`abc5c11`](https://github.com/greydragon888/real-router/commit/abc5c11ca24cc9e445039593bbbfcc00c8f8a61b)]:
  - @real-router/route-utils@0.4.0
  - @real-router/sources@0.14.37

## 0.19.4

### Patch Changes

- Updated dependencies [[`be181b8`](https://github.com/greydragon888/real-router/commit/be181b876a28627aaac4d14f2ba3b4332f1623c8)]:
  - @real-router/core@0.130.0
  - @real-router/sources@0.14.36

## 0.19.3

### Patch Changes

- Updated dependencies [[`8266141`](https://github.com/greydragon888/real-router/commit/8266141e61597bf4cd83ba7d6c38a0f11db31c1c)]:
  - @real-router/core@0.129.0
  - @real-router/sources@0.14.35

## 0.19.2

### Patch Changes

- Updated dependencies [[`5ea7504`](https://github.com/greydragon888/real-router/commit/5ea75040d87450269f7990dd1f5bcfcff26b59ff)]:
  - @real-router/core@0.128.0
  - @real-router/sources@0.14.34

## 0.19.1

### Patch Changes

- Updated dependencies [[`2cf4754`](https://github.com/greydragon888/real-router/commit/2cf4754458284abf5b89be09f88ecf55b5c31ae9)]:
  - @real-router/core@0.127.0
  - @real-router/sources@0.14.33

## 0.19.0

### Minor Changes

- [#2191](https://github.com/greydragon888/real-router/pull/2191) [`d347e0b`](https://github.com/greydragon888/real-router/commit/d347e0bb0c2997bfdf75ae45d87473089699e614) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link target>` is rendered and honoured, and every target but `_self` defers to the browser ([#1834](https://github.com/greydragon888/real-router/issues/1834))

  `<Link>` destructured `target` out of its props and never put it back on the
  rendered `<a>`, so the attribute never reached the DOM. The click handler read
  the same prop, saw `"_blank"`, and correctly declined to intercept — leaving a
  browser with no `target` to act on. The measured result was a same-tab
  full-page reload: not SPA navigation, and not a new tab either. `target` is now
  rendered on the anchor.

  The click gate also compared `=== "_blank"` exactly, so `_top`, `_parent`,
  `_unfencedTop`, a named frame and even `_BLANK` were all intercepted. That
  compare is replaced by a shared `targetsAnotherContext()` predicate: unset,
  `""` and `_self` are the router's, every other value is the browser's — the
  same line React Router's `shouldProcessLinkClick` and TanStack Router's
  `handleClick` draw. An app in an iframe can now break out with
  `<Link target="_top">`.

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

## 0.18.53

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

## 0.18.52

### Patch Changes

- [#2152](https://github.com/greydragon888/real-router/pull/2152) [`4ff995b`](https://github.com/greydragon888/real-router/commit/4ff995ba058f794aa5ea3dff2680c41d64a65e85) Thanks [@greydragon888](https://github.com/greydragon888)! - Drop dead type re-exports from the shared dom-utils barrel ([#2150](https://github.com/greydragon888/real-router/issues/2150))

  Internal refactor with no published API change: `shared/dom-utils/index.ts`
  re-exported `ResolvedLinkTarget`, `ScrollRestorationMode`, `DirectionTracker`
  and `ViewTransitions`, which every consumer already imports from the module
  that declares them.

- Updated dependencies [[`4ff995b`](https://github.com/greydragon888/real-router/commit/4ff995ba058f794aa5ea3dff2680c41d64a65e85)]:
  - @real-router/core@0.126.6

## 0.18.51

### Patch Changes

- [#2127](https://github.com/greydragon888/real-router/pull/2127) [`094bfbe`](https://github.com/greydragon888/real-router/commit/094bfbe0899c61e7310d56e6609d4ebed1450d91) Thanks [@greydragon888](https://github.com/greydragon888)! - `useIsActiveRoute` said every adapter resolves active state identically — Solid does not ([#2126](https://github.com/greydragon888/real-router/issues/2126))

  The claim is now scoped to the adapters actually built on the shared `createActiveSource` builder, and names Solid as the exception. `@real-router/sources` carries the full statement of what differs.

- Updated dependencies [[`094bfbe`](https://github.com/greydragon888/real-router/commit/094bfbe0899c61e7310d56e6609d4ebed1450d91), [`094bfbe`](https://github.com/greydragon888/real-router/commit/094bfbe0899c61e7310d56e6609d4ebed1450d91)]:
  - @real-router/core@0.126.4
  - @real-router/sources@0.14.32

## 0.18.50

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

## 0.18.49

### Patch Changes

- Updated dependencies [[`48ac003`](https://github.com/greydragon888/real-router/commit/48ac0035f14e7ba8ddf073b96d6df9c2acfe90fd)]:
  - @real-router/core@0.126.0
  - @real-router/sources@0.14.30

## 0.18.48

### Patch Changes

- Updated dependencies [[`b34ff6c`](https://github.com/greydragon888/real-router/commit/b34ff6cb71fea684105f69839c653e369a0aa6a0)]:
  - @real-router/core@0.125.0
  - @real-router/sources@0.14.29

## 0.18.47

### Patch Changes

- Updated dependencies [[`a859a82`](https://github.com/greydragon888/real-router/commit/a859a82b900124f6ade96e32056a7b9f5828b848)]:
  - @real-router/core@0.124.0
  - @real-router/sources@0.14.28

## 0.18.46

### Patch Changes

- Updated dependencies [[`0fd94e5`](https://github.com/greydragon888/real-router/commit/0fd94e56611b763280b277063171f57c93b4fc73)]:
  - @real-router/core@0.123.0
  - @real-router/sources@0.14.27

## 0.18.45

### Patch Changes

- Updated dependencies [[`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2), [`75c0ad3`](https://github.com/greydragon888/real-router/commit/75c0ad3bfb5f573e518bf8ac6e18eb4bdbd77dc2)]:
  - @real-router/core@0.122.0
  - @real-router/sources@0.14.26

## 0.18.44

### Patch Changes

- Updated dependencies [[`1cff33c`](https://github.com/greydragon888/real-router/commit/1cff33cee5656c264a02ded60a895909d837166f)]:
  - @real-router/core@0.121.0
  - @real-router/sources@0.14.25

## 0.18.43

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

## 0.18.42

### Patch Changes

- Updated dependencies [[`b35222d`](https://github.com/greydragon888/real-router/commit/b35222d062fad5b17c1939f64c685ac7ace27931)]:
  - @real-router/core@0.120.0
  - @real-router/sources@0.14.23

## 0.18.41

### Patch Changes

- Updated dependencies [[`9553b9f`](https://github.com/greydragon888/real-router/commit/9553b9f879e4a7d6535b2243bc8e9fbbbc41a9b1)]:
  - @real-router/core@0.119.0
  - @real-router/sources@0.14.22

## 0.18.40

> ⚠ **Never published** — there is no `0.18.40` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.18.41**.

### Patch Changes

- Updated dependencies [[`c6aff93`](https://github.com/greydragon888/real-router/commit/c6aff93137d7833df2adec104790187ff2d19399)]:
  - @real-router/core@0.118.0
  - @real-router/sources@0.14.21

## 0.18.39

### Patch Changes

- Updated dependencies [[`505ec29`](https://github.com/greydragon888/real-router/commit/505ec29c62b5bb80492378e3d12cd89556a6226f)]:
  - @real-router/core@0.117.0
  - @real-router/sources@0.14.20

## 0.18.38

### Patch Changes

- Updated dependencies [[`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e), [`9305e56`](https://github.com/greydragon888/real-router/commit/9305e56f0e3d76c4ac5694367f876d778bf13e0e)]:
  - @real-router/core@0.116.0
  - @real-router/sources@0.14.19

## 0.18.37

### Patch Changes

- Updated dependencies [[`9134481`](https://github.com/greydragon888/real-router/commit/913448155c181b6f712a9e9d0da4b949d80703a4)]:
  - @real-router/core@0.115.0
  - @real-router/sources@0.14.18

## 0.18.36

### Patch Changes

- Updated dependencies [[`fda4b60`](https://github.com/greydragon888/real-router/commit/fda4b60c0fe87b03d45d9058af150ae55d250a4c)]:
  - @real-router/core@0.114.0
  - @real-router/sources@0.14.17

## 0.18.35

### Patch Changes

- Updated dependencies [[`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493), [`47bc18d`](https://github.com/greydragon888/real-router/commit/47bc18dbbbc77b5c71b34fc0f587bc3084756493)]:
  - @real-router/core@0.113.0
  - @real-router/sources@0.14.16

## 0.18.34

### Patch Changes

- Updated dependencies [[`96d0400`](https://github.com/greydragon888/real-router/commit/96d0400d823c3aed9d9afc0044ebee663b8669bb)]:
  - @real-router/core@0.112.0
  - @real-router/sources@0.14.15

## 0.18.33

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

## 0.18.32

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

## 0.18.31

### Patch Changes

- [#2013](https://github.com/greydragon888/real-router/pull/2013) [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll restoration survives a committed state with no `transition` ([#1976](https://github.com/greydragon888/real-router/issues/1976))

  Core's commit door commits a foreign State's **absent** `transition` rather than
  fabricating one ([#1792](https://github.com/greydragon888/real-router/issues/1792)), so the `router.subscribe` callback can be handed a
  committed state without the field. Both flat reads in `scroll-restore` threw
  there; absent now falls through to the plugin arm, the answer a state carrying
  no meta got before.

- [#2013](https://github.com/greydragon888/real-router/pull/2013) [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6) Thanks [@greydragon888](https://github.com/greydragon888)! - `useRouteExit` docs: `nextRoute.transition` is not a preview of the upcoming navigation ([#1976](https://github.com/greydragon888/real-router/issues/1976))

  The published JSDoc example read `transition.segments.deactivated` and `transition.redirected` under the caption "preview of the upcoming nav" off `nextRoute`. `nextRoute` is the PENDING
  target, and transition metadata is written at the COMMIT — before
  `@real-router/core` [#1976](https://github.com/greydragon888/real-router/issues/1976) the field was absent there and the example THREW;
  since [#1976](https://github.com/greydragon888/real-router/issues/1976) it carries the neutral default, so the example silently never fires.

  Replaced with a subtree test over `route.name` / `nextRoute.name`, plus a note
  pointing at the surfaces where the metadata is real. Docs only.

- Updated dependencies [[`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6), [`d448814`](https://github.com/greydragon888/real-router/commit/d448814d224c1fb1e6d3288843ea7851a5c253a6)]:
  - @real-router/sources@0.14.14
  - @real-router/core@0.111.0

## 0.18.30

### Patch Changes

- Updated dependencies [[`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc), [`e96dea4`](https://github.com/greydragon888/real-router/commit/e96dea4757742fabc07d74752f1a24eab56512dc)]:
  - @real-router/core@0.110.0
  - @real-router/sources@0.14.13

## 0.18.29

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

## 0.18.28

### Patch Changes

- Updated dependencies [[`1ff2fc2`](https://github.com/greydragon888/real-router/commit/1ff2fc24ec85219c894e3886a85808180211ce49)]:
  - @real-router/core@0.109.0
  - @real-router/sources@0.14.11

## 0.18.27

### Patch Changes

- Updated dependencies [[`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7), [`3369572`](https://github.com/greydragon888/real-router/commit/3369572353709f405f74f4abc0c9663bfbf2f1b7)]:
  - @real-router/core@0.108.0
  - @real-router/sources@0.14.10

## 0.18.26

### Patch Changes

- Updated dependencies [[`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60), [`133eb3c`](https://github.com/greydragon888/real-router/commit/133eb3c39c124754c1a400c908cad5eb91e2df60)]:
  - @real-router/core@0.107.0
  - @real-router/sources@0.14.9

## 0.18.25

> ⚠ **Never published** — there is no `0.18.25` on npm and no git tag for it. The release run that allocated this number never reached the registry; the entries below ship in **0.18.26**.

### Patch Changes

- Updated dependencies [[`7136e7f`](https://github.com/greydragon888/real-router/commit/7136e7f999560f8a617a7d6c2d1aa6c49c3f89fc)]:
  - @real-router/core@0.106.0
  - @real-router/sources@0.14.8

## 0.18.24

### Patch Changes

- Updated dependencies [[`5e7d2d8`](https://github.com/greydragon888/real-router/commit/5e7d2d8e4f2042af8d51797cac9b230437bae39e)]:
  - @real-router/core@0.105.0
  - @real-router/sources@0.14.7

## 0.18.23

### Patch Changes

- Updated dependencies [[`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4), [`71b13c3`](https://github.com/greydragon888/real-router/commit/71b13c3793eea298fdb0606f0a282c5d7a77b1c4)]:
  - @real-router/core@0.104.0
  - @real-router/sources@0.14.6

## 0.18.22

### Patch Changes

- Updated dependencies [[`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6), [`aa9d6a7`](https://github.com/greydragon888/real-router/commit/aa9d6a75331609d8ff8cabf814af4ff9bd7076d6)]:
  - @real-router/core@0.103.0
  - @real-router/sources@0.14.5

## 0.18.21

### Patch Changes

- Updated dependencies [[`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038), [`b7e3ac6`](https://github.com/greydragon888/real-router/commit/b7e3ac6dd7f7e1717797b70d234d3fe822c64038)]:
  - @real-router/core@0.102.0
  - @real-router/sources@0.14.4

## 0.18.20

### Patch Changes

- Updated dependencies [[`7f24406`](https://github.com/greydragon888/real-router/commit/7f24406ac163810e616bf6fa0960478af2fea10b)]:
  - @real-router/core@0.101.0
  - @real-router/sources@0.14.3

## 0.18.19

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

## 0.18.18

### Patch Changes

- Updated dependencies [[`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966), [`e093c82`](https://github.com/greydragon888/real-router/commit/e093c82931ab92ae0651b482e52d12e797265966)]:
  - @real-router/sources@0.14.1
  - @real-router/core@0.99.0

## 0.18.17

### Patch Changes

- Updated dependencies [[`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2), [`821af3f`](https://github.com/greydragon888/real-router/commit/821af3f2f3f3696fe9612dc75cb38f07bf4018d2)]:
  - @real-router/sources@0.14.0
  - @real-router/core@0.98.0

## 0.18.16

### Patch Changes

- Updated dependencies [[`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759), [`54ef7cb`](https://github.com/greydragon888/real-router/commit/54ef7cbb3b0455fcdebe3546c4be5ef3104b2759)]:
  - @real-router/core@0.97.0
  - @real-router/sources@0.13.15

## 0.18.15

### Patch Changes

- Updated dependencies [[`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c), [`2221e2e`](https://github.com/greydragon888/real-router/commit/2221e2ee1dbc5d4d788ae49032d64c304304525c)]:
  - @real-router/core@0.96.0
  - @real-router/sources@0.13.14

## 0.18.14

### Patch Changes

- Updated dependencies [[`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93), [`386b30c`](https://github.com/greydragon888/real-router/commit/386b30cb750d66a836ebe6f5a2da58d4217b7b93)]:
  - @real-router/core@0.95.0
  - @real-router/sources@0.13.13

## 0.18.13

### Patch Changes

- Updated dependencies [[`38d4059`](https://github.com/greydragon888/real-router/commit/38d40595953c5bb09e4158f28ca3e821ed93e3f8)]:
  - @real-router/core@0.94.0
  - @real-router/sources@0.13.12

## 0.18.12

### Patch Changes

- Updated dependencies [[`52c8108`](https://github.com/greydragon888/real-router/commit/52c81087cb09adcca8951ca6d06e2aa18336b1c2)]:
  - @real-router/core@0.93.0
  - @real-router/sources@0.13.11

## 0.18.11

### Patch Changes

- Updated dependencies [[`11f22b1`](https://github.com/greydragon888/real-router/commit/11f22b1d161b8d3c1bc8a676f0e01cbdeb2febc7)]:
  - @real-router/core@0.92.0
  - @real-router/sources@0.13.10

## 0.18.10

### Patch Changes

- Updated dependencies [[`69beff3`](https://github.com/greydragon888/real-router/commit/69beff3f6b2c0f4348a71366be113ea2a05c5936)]:
  - @real-router/core@0.91.0
  - @real-router/sources@0.13.9

## 0.18.9

### Patch Changes

- Updated dependencies [[`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a), [`d41e09f`](https://github.com/greydragon888/real-router/commit/d41e09f7318bec5d1647955c74a254f5e21cff6a)]:
  - @real-router/core@0.90.0
  - @real-router/sources@0.13.8

## 0.18.8

### Patch Changes

- Updated dependencies [[`76a4dfb`](https://github.com/greydragon888/real-router/commit/76a4dfb4337bfc46a24ac0aac45819484d171992)]:
  - @real-router/core@0.89.0
  - @real-router/sources@0.13.7

## 0.18.7

### Patch Changes

- Updated dependencies [[`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161), [`5b4a9b7`](https://github.com/greydragon888/real-router/commit/5b4a9b7dc54c159b28b4709a52188e7a035f5161)]:
  - @real-router/core@0.88.0
  - @real-router/sources@0.13.6

## 0.18.6

### Patch Changes

- Updated dependencies [[`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084), [`ade54fa`](https://github.com/greydragon888/real-router/commit/ade54fa31b137410ad6d71aa42f3313306b1f084)]:
  - @real-router/core@0.87.0
  - @real-router/sources@0.13.5

## 0.18.5

### Patch Changes

- Updated dependencies [[`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a), [`0ca0610`](https://github.com/greydragon888/real-router/commit/0ca0610f7aa477b5e7e081e2addd9495551f7b3a)]:
  - @real-router/core@0.86.0
  - @real-router/sources@0.13.4

## 0.18.4

### Patch Changes

- Updated dependencies [[`9df8c95`](https://github.com/greydragon888/real-router/commit/9df8c95d243a56c548be367390513400585e2e6b)]:
  - @real-router/core@0.85.0
  - @real-router/sources@0.13.3

## 0.18.3

### Patch Changes

- Updated dependencies [[`f8ae8a6`](https://github.com/greydragon888/real-router/commit/f8ae8a6b34e587180dcdcfb0a21c5387309325f5)]:
  - @real-router/core@0.84.0
  - @real-router/sources@0.13.2

## 0.18.2

### Patch Changes

- Updated dependencies [[`585f435`](https://github.com/greydragon888/real-router/commit/585f4358d1beec9dccae8688d3878f5d589fad89)]:
  - @real-router/core@0.83.0
  - @real-router/sources@0.13.1

## 0.18.1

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

## 0.18.0

### Minor Changes

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - Adapt to the RFC-4 M2 params/search slot-shift ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  The shared `navigateWithHash` / scroll-spy DOM helpers pass the query channel at
  navigate position 3 and options at position 4, matching core's new
  `navigate(name, params, search, opts)` signature.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link routeSearch>` query channel — RFC-4 M2 ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `<Link>` gains a `routeSearch?: SearchParams` prop — the path/query split's
  view-layer channel, parallel to `routeParams`. It feeds the URL query on click
  and `href`, and (with `ignoreQueryParams={false}`) the active-state check. The
  internal `useIsActiveRoute` hook gains a matching `search` argument at position 3.

- [#1587](https://github.com/greydragon888/real-router/pull/1587) [`cb6b507`](https://github.com/greydragon888/real-router/commit/cb6b507bcd93c6ba2736ae8ac0aa17090b247507) Thanks [@greydragon888](https://github.com/greydragon888)! - `<Link to={NavigationTarget}>` descriptor prop — RFC-4 M2 B2 ([#1548](https://github.com/greydragon888/real-router/issues/1548))

  `<Link>` gains a `to={{ name, params?, search? }}` descriptor form, mutually
  exclusive with the channel props (`routeName`/`routeParams`/`routeSearch`).
  `LinkProps` is now a discriminated union — mixing the two forms is a compile
  error; at runtime the shared `resolveLinkTarget` helper enforces it (`to` wins,
  dev-warn on conflict). `routeOptions`/`hash` stay separate under both forms.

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

## 0.17.4

### Patch Changes

- Updated dependencies [[`4ded052`](https://github.com/greydragon888/real-router/commit/4ded052cea81388ea1085653a26631a83da119ca)]:
  - @real-router/core@0.81.0
  - @real-router/sources@0.12.4

## 0.17.3

### Patch Changes

- Updated dependencies [[`22e7d44`](https://github.com/greydragon888/real-router/commit/22e7d4441fbf5f70c55f50a8ab08615991a4d427)]:
  - @real-router/core@0.80.0
  - @real-router/sources@0.12.3

## 0.17.2

### Patch Changes

- Updated dependencies [[`9b7e541`](https://github.com/greydragon888/real-router/commit/9b7e541f12a2a65148a777eb57ed0212821ab1e0)]:
  - @real-router/core@0.79.0
  - @real-router/sources@0.12.2

## 0.17.1

### Patch Changes

- Updated dependencies [[`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122), [`d72cff0`](https://github.com/greydragon888/real-router/commit/d72cff062862967806de3265ff903bfc7e2d3122)]:
  - @real-router/core@0.78.0
  - @real-router/route-utils@0.3.0
  - @real-router/sources@0.12.1

## 0.17.0

### Minor Changes

- [#1511](https://github.com/greydragon888/real-router/pull/1511) [`203ffb1`](https://github.com/greydragon888/real-router/commit/203ffb18ea1cf059068d44b01bd410dca8544d9a) Thanks [@greydragon888](https://github.com/greydragon888)! - Align duplicate `<RouteView.NotFound>` to first-wins, matching `<RouteView.Match>` / `<RouteView.Self>` and the React adapter ([#1220](https://github.com/greydragon888/real-router/issues/1220)). Previously, when multiple `<RouteView.NotFound>` siblings were declared in one `RouteView`, the **last** one rendered; now the **first** does — `assignFallbackSlot` guards the slot with a `notFoundFound` flag (the twin of `selfFound`). Prefer a single `<RouteView.NotFound>` per `RouteView`.

  Closes [#1439](https://github.com/greydragon888/real-router/issues/1439).

## 0.16.23

### Patch Changes

- [#1506](https://github.com/greydragon888/real-router/pull/1506) [`fb55d10`](https://github.com/greydragon888/real-router/commit/fb55d10215a73eff485fa29f4ea6b776b2fcd12c) Thanks [@greydragon888](https://github.com/greydragon888)! - Internalize the route-enter/exit window guards: `useRouteEnter`/`useRouteExit` (`injectRouteEnter`/`injectRouteExit`) now delegate to the shared `createRouteEnterGate` / `guardLeaveListener` primitives from `@real-router/sources` ([#1435](https://github.com/greydragon888/real-router/issues/1435)). Behavior-neutral — the public hook signatures are unchanged. It also closes the [#1218](https://github.com/greydragon888/real-router/issues/1218)-class test gap on the fused `!previousRoute` guard, which was reachable at runtime but hidden under a v8-ignore — the guard is now exercised at 100% in `@real-router/sources`. No runtime behavior change. Also corrects the exit-hook JSDoc: a rejected handler Promise surfaces the original error + `TRANSITION_ERROR`, not `TRANSITION_CANCELLED`.

- Updated dependencies [[`fb55d10`](https://github.com/greydragon888/real-router/commit/fb55d10215a73eff485fa29f4ea6b776b2fcd12c)]:
  - @real-router/sources@0.12.0

## 0.16.22

### Patch Changes

- Updated dependencies [[`9d1b1b7`](https://github.com/greydragon888/real-router/commit/9d1b1b77a85442cdb46a5ec9dea798a09f6c8243)]:
  - @real-router/core@0.77.0
  - @real-router/sources@0.11.5

## 0.16.21

### Patch Changes

- [#1497](https://github.com/greydragon888/real-router/pull/1497) [`3b6174d`](https://github.com/greydragon888/real-router/commit/3b6174d8dc5e68a6f81bc0abe1e8be010632e368) Thanks [@greydragon888](https://github.com/greydragon888)! - Isolate a throwing `<Link>` onClick handler from navigation ([#1436](https://github.com/greydragon888/real-router/issues/1436))

  `<Link>` invoked the user's `onClick` handler with no exception isolation and before its own `preventDefault` + navigate, so a throwing handler propagated out of the click handler and silently aborted navigation. Native `<a>` logs a throwing click listener and still performs the default action; the handler is now wrapped in try/catch (logged via `console.error`), matching the codebase's consumer-callback isolation norm (vue's [#1352](https://github.com/greydragon888/real-router/issues/1352), `InkLink` [#799](https://github.com/greydragon888/real-router/issues/799)). The handler's own `preventDefault()` still blocks navigation (it runs before any throw), so the `defaultPrevented` contract is unchanged.

## 0.16.20

### Patch Changes

- [#1495](https://github.com/greydragon888/real-router/pull/1495) [`9124e50`](https://github.com/greydragon888/real-router/commit/9124e50bdebb9a1755f887344d16f2c87cdcccb6) Thanks [@greydragon888](https://github.com/greydragon888)! - Refactor internal `buildHref` DOM helper to a positional hash argument ([#1442](https://github.com/greydragon888/real-router/issues/1442))

  `buildHref(router, name, params, hash?)` now takes the hash fragment positionally instead of wrapping it in an options object, mirroring the existing `navigateWithHash(router, name, params, hash)` signature and removing the `hash === undefined ? undefined : { hash }` boilerplate at the `<Link>` call site. Internal-only helper (not a public export) — no public API surface or runtime behavior change; rendered hrefs are identical.

- Updated dependencies [[`996a6da`](https://github.com/greydragon888/real-router/commit/996a6daf9a7092ea1b9878d245d663cbac8f265e)]:
  - @real-router/sources@0.11.4

## 0.16.19

### Patch Changes

- Updated dependencies [[`943fa4e`](https://github.com/greydragon888/real-router/commit/943fa4efc26a68ad7b5d75d6a4a91ac485cdd10d)]:
  - @real-router/core@0.76.0
  - @real-router/sources@0.11.2

## 0.16.18

### Patch Changes

- Updated dependencies [[`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc), [`baf1769`](https://github.com/greydragon888/real-router/commit/baf17694d75a1d23d2cf0a23ad3bfbc0bcc5d4bc)]:
  - @real-router/core@0.75.0
  - @real-router/sources@0.11.1

## 0.16.17

### Patch Changes

- [#1430](https://github.com/greydragon888/real-router/pull/1430) [`598b369`](https://github.com/greydragon888/real-router/commit/598b36909c581dd9b8401a84202cf1832078ccca) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(preact): `useIsActiveRoute("")` is inactive, matching `router.isActiveRoute("")` ([#1427](https://github.com/greydragon888/real-router/issues/1427))

  `useIsActiveRoute` kept an inline copy of the fast/slow active-source decision
  whose predicate lacked the `routeName !== ""` guard, so an empty `routeName` took
  the name-selector fast path — where `isActive("") === true` (the root is every
  route's ancestor) — and wrongly reported active, diverging from the canonical
  `router.isActiveRoute("") === false`. The hook now delegates to the shared
  `createActiveSource` builder from `@real-router/sources`, whose guard routes an
  empty name to the slow path. No change for any non-empty name — the fast/slow
  decision and behaviour are otherwise identical (the `[#1249](https://github.com/greydragon888/real-router/issues/1249)` fast path is now the
  one in the shared builder).

## 0.16.16

### Patch Changes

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

- [#1257](https://github.com/greydragon888/real-router/pull/1257) [`0bcc3e0`](https://github.com/greydragon888/real-router/commit/0bcc3e05e92df549d9bc03764866d670f9f1b274) Thanks [@greydragon888](https://github.com/greydragon888)! - Adopt the `createActiveNameSelector` fast path for `<Link>` active state ([#1249](https://github.com/greydragon888/real-router/issues/1249))

  - `useIsActiveRoute` resolves default-options active state (no custom params, non-strict, `ignoreQueryParams`, no `hash`) through the per-router shared `createActiveNameSelector` — one `router.subscribe` for any number of distinct-`routeName` links — instead of a per-instance `createActiveRouteSource` (a `BaseSource` + its own subscription each). Fewer subscriptions ⇒ lower mount cost and less retained heap, with per-nav active-state notifications unchanged (the selector keeps its `areRoutesRelated` pre-filter + only-changed diff). Direct port of the svelte ([#1101](https://github.com/greydragon888/real-router/issues/1101)) / angular ([#1104](https://github.com/greydragon888/real-router/issues/1104)) / react ([#1248](https://github.com/greydragon888/real-router/issues/1248)) fast paths (validated via the React cohort + micro-bench — the preact cohort has no full-router cross-router competitor). The full argument surface (custom params, strict, `ignoreQueryParams: false`, hash) still uses `createActiveRouteSource`.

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
  the same addition on `@real-router/react`.

  ```tsx
  <RouterProvider
    router={router}
    announceNavigation={{
      getAnnouncementText: (route) => `Now on ${route.name}`,
    }}
  >
    <App />
  </RouterProvider>
  ```

## 0.15.12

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

## 0.15.11

### Patch Changes

- Updated dependencies [[`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5), [`7971e79`](https://github.com/greydragon888/real-router/commit/7971e7962652c924744a01350ea345b1bc6f6db5)]:
  - @real-router/core@0.62.0
  - @real-router/sources@0.10.1
  - @real-router/route-utils@0.2.5

## 0.15.10

### Patch Changes

- [#1024](https://github.com/greydragon888/real-router/pull/1024) [`2caf59f`](https://github.com/greydragon888/real-router/commit/2caf59fa2e5d71a47349be96e1b93f6276d048c7) Thanks [@greydragon888](https://github.com/greydragon888)! - Stop splitting the active-route source cache key for a no-params `<Link>` ([#776](https://github.com/greydragon888/real-router/issues/776))

  `<Link>` no longer defaults `routeParams` to `EMPTY_PARAMS` (`{}`) before calling the active-route source. `@real-router/sources` keys the cache as `params === undefined ? "" : canonicalJson(params)`, so a no-params `<Link routeName="x">` and a manual `useIsActiveRoute("x")` now share ONE cached source (one router subscription) instead of splitting into two entries (`"{}"` vs `""`). Active-state, href and navigation behaviour are unchanged.

## 0.15.9

### Patch Changes

- [#1022](https://github.com/greydragon888/real-router/pull/1022) [`e458bbb`](https://github.com/greydragon888/real-router/commit/e458bbbb9cc622b944c45c800e65bf93d6048849) Thanks [@greydragon888](https://github.com/greydragon888)! - fix(preact): RouterErrorBoundary mounted after an error shows the fallback ([#778](https://github.com/greydragon888/real-router/issues/778))

  `RouterProvider` now eagerly creates the per-router error source at mount, so a navigation error that fires BEFORE a `RouterErrorBoundary` mounts (a lazily-loaded app shell, a failed boot navigation — the ordinary load order) is captured and surfaced once the boundary mounts. Previously the boundary created the error source lazily on mount — after the error had already fired with no subscriber — so the fallback never appeared. Pairs with the [#765](https://github.com/greydragon888/real-router/issues/765) reconnect-reconcile fix: the boundary's `createDismissableError` catches up to the already-captured error on first subscribe.

- Updated dependencies [[`e458bbb`](https://github.com/greydragon888/real-router/commit/e458bbbb9cc622b944c45c800e65bf93d6048849)]:
  - @real-router/sources@0.10.0

## 0.15.8

### Patch Changes

- Updated dependencies [[`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7), [`ae58937`](https://github.com/greydragon888/real-router/commit/ae5893744e103794d0aca15e3bdf7da32e1552e7)]:
  - @real-router/sources@0.9.0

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

  ```tsx
  <RouterProvider router={router} scrollSpy={{ selector: "[id]:is(h2,h3)" }}>
    {/* Your app */}
  </RouterProvider>
  ```

  Emits a forced same-route transition with `{ hash, replace: true, force: true, hashChange: true }` — same write API as `<Link hash>` ([#532](https://github.com/greydragon888/real-router/issues/532)), `replace: true` so the spy doesn't pollute history. Three anti-flicker gates (`isTransitioning`, `coolingDown` cleared on `scrollend` or 500 ms fallback, `selfEmitting`). Wired through `useEffect` with primitive deps so inline objects don't thrash.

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

- [#649](https://github.com/greydragon888/real-router/pull/649) [`c2a2d56`](https://github.com/greydragon888/real-router/commit/c2a2d5637c035a8a923084f2dac3d6267ebc28e1) Thanks [@greydragon888](https://github.com/greydragon888)! - Add Preact 11 support; widen peer dependency range ([#592](https://github.com/greydragon888/real-router/issues/592))

  The adapter now compiles against both Preact 10 (≥ 10.28) and Preact 11 by importing `HTMLAttributes` / `TargetedMouseEvent` from the top-level `preact` namespace instead of the `JSX` namespace. Preact 11 restructures `JSX.*` and only keeps `Element` / `IntrinsicElements`; everything else moves to `preact`. The top-level exports landed in Preact 10.28, so the peer-dep floor moves up to that version.

  **Migration:** if you use the adapter you only need to upgrade Preact to 10.28 or newer. No source-code changes are required in consumer apps.

  **Peer dependency:** `"preact": ">=10.28.0 || ^11.0.0-0"`. The `-0` suffix lets `npm`/`pnpm` accept Preact 11 pre-release tags during the beta window.

## 0.12.0

### Minor Changes

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `<ClientOnly>` and `<ServerOnly>` SSR-aware components ([#604](https://github.com/greydragon888/real-router/issues/604))

  Two paired components for opt-in client/server rendering boundaries.
  Server emits the SSR-side branch (fallback for `<ClientOnly>`, children
  for `<ServerOnly>`), client matches it on first paint, then a single
  post-mount effect swaps the rendered branch.

  ```tsx
  import { ClientOnly, ServerOnly } from "@real-router/preact";

  <ClientOnly fallback={<Skeleton />}>
    <BrowserApiWidget />
  </ClientOnly>;
  ```

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `<HttpStatusCode code={N}/>` + `<HttpStatusProvider>` + `createHttpStatusSink()` to `/ssr` ([#611](https://github.com/greydragon888/real-router/issues/611))

  Render-time HTTP status declaration for SSR. Mirror of `@real-router/react/ssr`. Mount inside a route component (typical use case: a glob `*` route's NotFound page) when the status is decided by the rendered tree rather than a loader.

  ```tsx
  import { renderToString } from "preact-render-to-string";
  import {
    createHttpStatusSink,
    HttpStatusProvider,
  } from "@real-router/preact/ssr";

  const sink = createHttpStatusSink();
  const html = renderToString(
    <HttpStatusProvider sink={sink}>
      <App />
    </HttpStatusProvider>,
  );
  response.status(sink.code ?? 200).send(html);
  ```

- [#643](https://github.com/greydragon888/real-router/pull/643) [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c) Thanks [@greydragon888](https://github.com/greydragon888)! - `defer()` consumers + `/ssr` subpath split ([#611](https://github.com/greydragon888/real-router/issues/611))

  Mirrors the React Stage 1 + Stage 0a roll-out ([#609](https://github.com/greydragon888/real-router/issues/609) / [#610](https://github.com/greydragon888/real-router/issues/610)). Preact ships
  three new SSR-feature exports under `@real-router/preact/ssr`:
  - `useDeferred<T>(key)` — reads the promise published by the loader at
    `state.context.ssrDataDeferred[key]`. Stable promise reference across
    renders within one navigation.
  - `<Await name="key">{(value) => …}</Await>` — thenable-throwing wrapper
    that integrates with `preact/compat` `<Suspense>` (Preact has no
    `use(promise)` analogue, so the implementation throws the pending
    promise directly).
  - `<Streamed fallback={…}>{children}</Streamed>` — alias for `<Suspense>`
    matching cross-adapter naming.

  Idiom: `useState`/`useEffect` + `preact/compat` `<Suspense>` + thenable-
  throwing `<Await>`.

  **`<ClientOnly>` / `<ServerOnly>` migrated to `/ssr`**:

  ```diff
  - import { ClientOnly, ServerOnly } from "@real-router/preact";
  + import { ClientOnly, ServerOnly } from "@real-router/preact/ssr";
  ```

  **Wire-format**: consumes the NDJSON-shaped `<script>__rrDefer__("key",
json)</script>` settle scripts emitted by `@real-router/ssr-data-plugin/server`'s
  `injectDeferredScripts` — server-side loaders return `defer({ critical,
deferred })` once.

  **Streaming behaviour**: `<preact-island>` swap on `lazy()` boundaries —
  🟡 DX + limited capability.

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
  graph, so this adapter receives the fix in lockstep with React/Solid/Svelte/
  Vue/Angular.

  User-visible effect: `<Link routeParams={{ a: undefined }} />` no longer
  compares equal to `<Link routeParams={{ b: undefined }} />` — re-render now
  matches the documented `shallowEqual` contract (key-order-insensitive,
  `Object.is` per key).

- Updated dependencies [[`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c), [`f243451`](https://github.com/greydragon888/real-router/commit/f24345194efac6bd85cefed0d4de340c6cc9086c)]:
  - @real-router/core@0.53.0
  - @real-router/sources@0.8.2

## 0.11.1

### Patch Changes

- Updated dependencies [[`99a8c3f`](https://github.com/greydragon888/real-router/commit/99a8c3f4722c16d78d322eccb775fb29cc0fd783)]:
  - @real-router/core@0.52.0
  - @real-router/sources@0.8.1

## 0.11.0

### Minor Changes

- [#569](https://github.com/greydragon888/real-router/pull/569) [`5b1eae9`](https://github.com/greydragon888/real-router/commit/5b1eae9e115f5cdf45f4365f3d0bcf5625297140) Thanks [@greydragon888](https://github.com/greydragon888)! - Scroll restoration: rename `mode: "manual"` → `"native"`, add `behavior` and `storageKey` options ([#534](https://github.com/greydragon888/real-router/issues/534))

  See `@real-router/react` changeset for full details. The `RouterProvider` now forwards `behavior?: ScrollBehavior` and `storageKey?: string` from `scrollRestoration` options to `createScrollRestoration`. Mode `"manual"` renamed to `"native"` (semantic clarity — utility hands off to browser-native restore, opposite of DOM `history.scrollRestoration === "manual"`).

## 0.10.0

### Minor Changes

- [#567](https://github.com/greydragon888/real-router/pull/567) [`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `hash` support to `<Link>` and `useIsActiveRoute` ([#532](https://github.com/greydragon888/real-router/issues/532))
  - `<Link>` accepts an optional `hash?: string` prop that builds a URL with
    the fragment via the URL plugin's `router.buildUrl(name, params, { hash })`
    extension and, on click, calls the `navigateWithHash` helper. The helper
    auto-bypasses SAME_STATES (`force: true, hashChange: true`) when the same
    route is navigated to with a different fragment, so anchor-style same-path
    links update both URL and `state.context.url.hashChanged`.
  - `useIsActiveRoute(name, params, strict?, ignoreQueryParams?, hash?)` gains
    an optional fifth `hash` argument. When provided, the hook is `true` iff
    the route matches AND `state.context.url.hash` equals the requested
    fragment exactly — distinct hashes get distinct cache entries in
    `@real-router/sources` (see its changeset).

### Patch Changes

- [#567](https://github.com/greydragon888/real-router/pull/567) [`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534) Thanks [@greydragon888](https://github.com/greydragon888)! - SSR-safe anchor lookup in `createScrollRestoration` ([#532](https://github.com/greydragon888/real-router/issues/532))

  `createScrollRestoration` now reads the anchor target from
  `state.context.url.hash` (decoded, populated by the URL plugins) when
  available, falling back to `globalThis.location.hash` otherwise. Removes a
  race between the adapter's commit and the browser's hash update.

- Updated dependencies [[`e8f4a5c`](https://github.com/greydragon888/real-router/commit/e8f4a5c578f1094059d500b0f44ddd7ce788c534)]:
  - @real-router/sources@0.8.0

## 0.9.1

### Patch Changes

- Updated dependencies [[`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a), [`a90f9cf`](https://github.com/greydragon888/real-router/commit/a90f9cfb88ac155478fd9a2f628cb4f68258c70a)]:
  - @real-router/core@0.51.0
  - @real-router/sources@0.7.3
  - @real-router/route-utils@0.2.2

## 0.9.0

### Minor Changes

- [#555](https://github.com/greydragon888/real-router/pull/555) [`6965977`](https://github.com/greydragon888/real-router/commit/69659772cd4f3c49d570ea1d7a2abec07da7dbed) Thanks [@greydragon888](https://github.com/greydragon888)! - Narrow `useRoute()` return type so `route` is non-nullable; throw a clear error when the router has no active state ([#535](https://github.com/greydragon888/real-router/issues/535))

  `useRoute()` now throws `"useRoute called with no active route. Did you forget to await router.start() before rendering, or is the router stopped/disposed?"` when invoked before `router.start()` resolves (or after stop/dispose). The return type narrows so consumers can read `route.params.id` directly without `route?.` defenses. `useRouteNode(name)` is unchanged.

## 0.8.0

### Minor Changes

- [#552](https://github.com/greydragon888/real-router/pull/552) [`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `useRouteExit` and `useRouteEnter` hooks ([#547](https://github.com/greydragon888/real-router/issues/547))

  Preact parity with the React adapter ([#544](https://github.com/greydragon888/real-router/issues/544), [#548](https://github.com/greydragon888/real-router/issues/548)). Same API surface, same guards, same docstring examples.
  - **`useRouteExit(handler, options?)`** — wraps `router.subscribeLeave` with reentrant abort pre-check, same-route skip (default `true`), and latest-handler ref so handler identity can change between renders without resubscribing.
  - **`useRouteEnter(handler, options?)`** — fires `handler` once when a component mounts as a result of a navigation. Skip-initial via `route.transition.from`, skip-same-route default, latest-handler ref. Uses Preact's `useSyncExternalStore` polyfill, so the snapshot is post-commit (the same race-safety guarantee as React).

  ```tsx
  import { useRouteExit, useRouteEnter } from "@real-router/preact";

  useRouteExit(async ({ signal }) => {
    await api.saveDraft(formState, { signal });
  });

  useRouteEnter(({ route, previousRoute }) => {
    analytics.track("page_enter", {
      route: route.name,
      from: previousRoute.name,
    });
  });
  ```

  Notes vs React:
  - Preact has no `StrictMode` equivalent. The `lastHandledRouteRef` dedupe guard is preserved for defensive symmetry but is otherwise harmless.
  - Handler identity remains reactive (functional components re-run hooks per render and `useLayoutEffect` keeps the registered wrapper pointing at the latest handler).

  Types exported: `RouteExitContext`, `RouteExitHandler`, `UseRouteExitOptions`, `RouteEnterContext`, `RouteEnterHandler`, `UseRouteEnterOptions`.

- [#552](https://github.com/greydragon888/real-router/pull/552) [`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `viewTransitions` prop on `<RouterProvider>` for View Transitions API integration ([#498](https://github.com/greydragon888/real-router/issues/498))

  Opt in with `<RouterProvider router={router} viewTransitions>` to animate route transitions via the browser's View Transitions API. The prop is a boolean — utility is either enabled or no-op (SSR, Firefox without VT support).

  Customization is pure CSS via `::view-transition-*` pseudo-elements and `view-transition-name`. See the [View Transitions wiki page](https://github.com/greydragon888/real-router/wiki/View-Transitions) for patterns.

  The utility lives in `shared/dom-utils/` as `createViewTransitions(router)` — same architectural pattern as `createScrollRestoration` ([#497](https://github.com/greydragon888/real-router/issues/497)).

### Patch Changes

- Updated dependencies [[`1e9868e`](https://github.com/greydragon888/real-router/commit/1e9868ef02ed8f34f809fbd8bccd2a855d9a1fe2)]:
  - @real-router/core@0.50.2

## 0.7.0

### Minor Changes

- [#539](https://github.com/greydragon888/real-router/pull/539) [`2f39d54`](https://github.com/greydragon888/real-router/commit/2f39d54f82dfb62da5309d8520d4c7d8281c52d6) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `<RouteView.Self>` slot for the parent-as-list pattern ([#538](https://github.com/greydragon888/real-router/issues/538))

  `RouteView.Self` renders its children when the active route name equals the
  parent `RouteView`'s `nodeName` and no descendant `Match` is active.

  ```tsx
  <RouteView nodeName="users">
    <RouteView.Self>
      <UsersList />
    </RouteView.Self>
    <RouteView.Match segment="profile">
      <UserProfile />
    </RouteView.Match>
  </RouteView>
  ```

  Priority: `Match` → `Self` → `NotFound`. Multiple `Self` follow first-wins
  (mirrors `NotFound`). Optional `fallback` prop wraps children in `<Suspense>`
  from `preact/compat`.

## 0.6.0

### Minor Changes

- [#502](https://github.com/greydragon888/real-router/pull/502) [`dcfd9cc`](https://github.com/greydragon888/real-router/commit/dcfd9cc2578c22449d2653d25d0b09a0fdb74681) Thanks [@greydragon888](https://github.com/greydragon888)! - Add opt-in scroll restoration via `RouterProvider.scrollRestoration` ([#497](https://github.com/greydragon888/real-router/issues/497))

  New `scrollRestoration?: ScrollRestorationOptions` prop on `RouterProvider`. Restores scroll position on back navigation, scrolls to top or hash on push. Supports `manual` / `top` / `restore` modes and a custom scroll container.

  ```tsx
  <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
    {/* ... */}
  </RouterProvider>
  ```

  Backed by the shared `createScrollRestoration` utility in `shared/dom-utils` — same pattern as `createRouteAnnouncer`. Direction is read from `@real-router/navigation-plugin`'s `state.context.navigation`; position is persisted across reloads via `sessionStorage` + `pagehide`.

## 0.5.2

### Patch Changes

- Updated dependencies [[`8e4551f`](https://github.com/greydragon888/real-router/commit/8e4551f36af69732c0889f92a08e593a723b76c6)]:
  - @real-router/core@0.50.0
  - @real-router/sources@0.7.2

## 0.5.1

### Patch Changes

- Updated dependencies [[`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23), [`4db4ada`](https://github.com/greydragon888/real-router/commit/4db4ada42154d4101bd7fde6a7e9fa041ca35e23)]:
  - @real-router/core@0.49.0
  - @real-router/sources@0.7.1

## 0.5.0

### Minor Changes

- [#479](https://github.com/greydragon888/real-router/pull/479) [`1107380`](https://github.com/greydragon888/real-router/commit/11073804666e724008847c6b34b20b445f1d6f39) Thanks [@greydragon888](https://github.com/greydragon888)! - Add generic type parameter to `useRoute<P>()` / `RouteContext<P>` ([#464](https://github.com/greydragon888/real-router/issues/464))

  `useRoute<P>()` now accepts an optional generic so `route.params` is typed without `as` casts at the call site. The generic is erased at compile time — no runtime change. `RouteContext<P>` is likewise generic, defaulting to `Params`.

  ```typescript
  type SearchParams = { q: string; sort: string } & Params;

  const { route } = useRoute<SearchParams>();

  route?.params.q; // typed as string — no cast needed
  ```

### Patch Changes

- Updated dependencies [[`1107380`](https://github.com/greydragon888/real-router/commit/11073804666e724008847c6b34b20b445f1d6f39)]:
  - @real-router/sources@0.7.0

## 0.4.1

### Patch Changes

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - refactor: RouterErrorBoundary uses shared `createDismissableError` from `@real-router/sources` — removes local `dismissedVersion` state duplication ([#467](https://github.com/greydragon888/real-router/issues/467))

- [#474](https://github.com/greydragon888/real-router/pull/474) [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3) Thanks [@greydragon888](https://github.com/greydragon888)! - fix: memory leak in `useRouterTransition`/`useRouterError` via shared cached source ([#467](https://github.com/greydragon888/real-router/issues/467))

  Migrated internal hooks to `getTransitionSource` / `getErrorSource` from `@real-router/sources` — `useRouterTransition` previously created a fresh eager-source per mount (no WeakMap cache), leaking a router subscription on every unmount. Also removed duplicated `useStableValue` helper — params stabilization is now canonical inside `createActiveRouteSource`.

- Updated dependencies [[`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3), [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3), [`d6c1b39`](https://github.com/greydragon888/real-router/commit/d6c1b39e7c2b6c427be062b13ba3eb633eadc7c3)]:
  - @real-router/sources@0.6.0

## 0.4.0

### Minor Changes

- [#468](https://github.com/greydragon888/real-router/pull/468) [`5dddc5c`](https://github.com/greydragon888/real-router/commit/5dddc5c364efa265124c217c60a04b860f8d716b) Thanks [@greydragon888](https://github.com/greydragon888)! - Replace JSON-based deep equality with `shallowEqual` in Link memo comparator ([#462](https://github.com/greydragon888/real-router/issues/462))

  `Link`'s `areLinkPropsEqual` previously called `JSON.stringify` on `routeParams` and `routeOptions` twice per comparator invocation. Replaced with `shallowEqual` (Object.is per key, order-insensitive) — ~20× speed-up on the comparator hot path.
  - `shallowEqual` exported from `@real-router/preact` dom-utils barrel (via `shared/dom-utils/link-utils.ts`)
  - `Link.tsx` additionally drops `useStableValue` for `routeParams`/`routeOptions` — the memo bail-out already catches stable references, so the extra serialization per render was redundant
  - Correctness improvements:
    - `{id: 1n}` vs `{id: 1n}` now correctly treated as equal (`Object.is` handles BigInt)
    - `{a: undefined}` vs `{}` now correctly treated as NOT equal
    - Circular references and Symbol keys no longer trigger fallback paths
  - Trade-off: nested objects/arrays in `routeParams` with equal content but different references now trigger a re-render. Stabilize via `useMemo` if needed — standard Preact pattern. In practice `routeParams` is almost always a flat `Record<string, primitive>`.

  No public API change; gotcha documentation in `CLAUDE.md` updated.

- [#468](https://github.com/greydragon888/real-router/pull/468) [`5dddc5c`](https://github.com/greydragon888/real-router/commit/5dddc5c364efa265124c217c60a04b860f8d716b) Thanks [@greydragon888](https://github.com/greydragon888)! - Audit-driven hardening of @real-router/preact ([#462](https://github.com/greydragon888/real-router/issues/462))
  - **Hot path:** `useSyncExternalStore` now bails out on referentially-stable snapshots via `Object.is` inside the setter — prevents redundant re-renders when the upstream source emits the same snapshot (idempotent navigations, out-of-node updates)
  - **`<RouteView>`:** memoize the flattened `Match`/`NotFound` element list on `children` identity. Steady-state navigations skip the `collectElements` traversal; only re-traverse when the parent re-renders with a new `children` node
  - **`<RouteView>`:** `isSegmentMatch` now early-returns `false` for empty-string `fullSegmentName` — prevents a literal route named `""` from matching against `activeStrict=false` prefix logic
  - **`useStableValue`:** rewritten as a pure `useRef` pattern with order-insensitive recursive JSON serialization via `stableSerialize`. Gracefully falls back to identity (`Object.is`) comparison when serialization throws (BigInt, circular refs, Symbol, function). Previously threw on BigInt and treated key-order permutations as different values
  - **Stress coverage:** new suites for factory reuse across router instances, `replaceHistoryState` during active transitions, route deletion mid-session, mount/unmount lifecycle, subscription fan-out, and transition-hook stress
  - **Property tests:** shared `routeView.properties.ts` updated to exercise the real helpers; `link.properties.ts` uses the production `shouldNavigate`/`buildHref`/`buildActiveClassName` exports instead of inline replicas
  - **Docs:** README / ARCHITECTURE / CLAUDE brought back in sync with source

  No public API change.

## 0.3.1

### Patch Changes

- Updated dependencies [[`cd12f8a`](https://github.com/greydragon888/real-router/commit/cd12f8a5046e95dff8d162b9264076684a838b38)]:
  - @real-router/core@0.48.0
  - @real-router/sources@0.5.1
  - @real-router/route-utils@0.2.1

## 0.3.0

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

## 0.2.11

### Patch Changes

- [#440](https://github.com/greydragon888/real-router/pull/440) [`5e38674`](https://github.com/greydragon888/real-router/commit/5e386740ae11bba7fe9b5227b59aac4750b80819) Thanks [@greydragon888](https://github.com/greydragon888)! - Replace `dom-utils` workspace package with symlinked shared sources ([#437](https://github.com/greydragon888/real-router/issues/437))

  Internal refactor: `dom-utils` infrastructure (tsdown config, package.json exports, docs) has been removed. Shared DOM utilities now live as bare source files in `shared/dom-utils/`, accessed through a `src/dom-utils` symlink inside this package. Imports use local paths (`./dom-utils/index.js`, `../dom-utils/index.js`). No API changes, no bundle size difference — end users see no change.

## 0.2.10

### Patch Changes

- Updated dependencies [[`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1), [`f5f2abc`](https://github.com/greydragon888/real-router/commit/f5f2abc7fd525b2eb0cea1b3e701059ee75cc3f1)]:
  - @real-router/core@0.46.0
  - @real-router/sources@0.4.4
  - @real-router/route-utils@0.1.14

## 0.2.9

### Patch Changes

- [#424](https://github.com/greydragon888/real-router/pull/424) [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33) Thanks [@greydragon888](https://github.com/greydragon888)! - Remove `"development"` export condition that broke Vite consumers ([#421](https://github.com/greydragon888/real-router/issues/421))

- Updated dependencies [[`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33), [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33), [`41ba6a0`](https://github.com/greydragon888/real-router/commit/41ba6a0e0dfe8ba426109454b85a2dc6ac999c33)]:
  - @real-router/core@0.45.2
  - @real-router/route-utils@0.1.13
  - @real-router/sources@0.4.3

## 0.2.8

### Patch Changes

- [#419](https://github.com/greydragon888/real-router/pull/419) [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c) Thanks [@greydragon888](https://github.com/greydragon888)! - Exclude `src/` from npm tarball to prevent Vite resolving source files ([#418](https://github.com/greydragon888/real-router/issues/418))

- Updated dependencies [[`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c), [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c), [`31bcf07`](https://github.com/greydragon888/real-router/commit/31bcf07001bcaf57b760715633760dda91d3832c)]:
  - @real-router/core@0.45.1
  - @real-router/route-utils@0.1.12
  - @real-router/sources@0.4.2

## 0.2.7

### Patch Changes

- [#414](https://github.com/greydragon888/real-router/pull/414) [`db93554`](https://github.com/greydragon888/real-router/commit/db93554700e9156b92559662ad1370ad94d0e50b) Thanks [@greydragon888](https://github.com/greydragon888)! - Fix unpublished `dom-utils` leaking into npm dependencies ([#413](https://github.com/greydragon888/real-router/issues/413))

  Moved `dom-utils` from `dependencies` to `devDependencies` and added `alwaysBundle` to inline it into the build output. Previously, `npm install @real-router/preact` failed with `ETARGET: No matching version found for dom-utils`.

## 0.2.6

### Patch Changes

- Updated dependencies [[`027fd5f`](https://github.com/greydragon888/real-router/commit/027fd5f300b6abdd365580f7f2d0c1229822f76f)]:
  - @real-router/core@0.45.0
  - dom-utils@0.2.7
  - @real-router/sources@0.4.1
  - @real-router/route-utils@0.1.11

## 0.2.5

### Patch Changes

- [#392](https://github.com/greydragon888/real-router/pull/392) [`98d5e4f`](https://github.com/greydragon888/real-router/commit/98d5e4f7fdef86569e3c162101d0fecec58474bc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add eslint-disable comment for intentional ref pattern ([#391](https://github.com/greydragon888/real-router/issues/391))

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

  New component that shows a fallback alongside children when a navigation error occurs. Auto-resets on successful navigation. Supports `resetError()` for manual dismiss and `onError` callback for logging.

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

  ```tsx
  <RouterProvider router={router} announceNavigation>
  ```

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `@real-router/preact` — Preact integration for Real-Router ([#289](https://github.com/greydragon888/real-router/issues/289))

  New package providing Preact bindings with the same API as `@real-router/react`:
  - `RouterProvider`, `Link`, `RouteView` components
  - `useRouter`, `useRoute`, `useRouteNode`, `useNavigator`, `useRouteUtils`, `useRouterTransition` hooks
  - Custom `useSyncExternalStore` polyfill (Preact has no native implementation)
  - No `keepAlive` support (Preact has no `Activity` API)
  - Single entry point (no legacy split)

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Add `fallback` prop to `RouteView.Match` for Suspense support ([#325](https://github.com/greydragon888/real-router/issues/325))

  When `fallback` is provided, children are automatically wrapped in `<Suspense>` from `preact/compat`.

### Patch Changes

- [#343](https://github.com/greydragon888/real-router/pull/343) [`042c10b`](https://github.com/greydragon888/real-router/commit/042c10b2f0383e9cf3c1fe71b1ad00965c1c4ccc) Thanks [@greydragon888](https://github.com/greydragon888)! - Extract shared DOM utilities into dom-utils package ([#342](https://github.com/greydragon888/real-router/issues/342))

  Internal refactoring — no public API changes. `shouldNavigate`, `buildHref`, `buildActiveClassName` moved from local `utils.ts` into shared private `dom-utils` package.
