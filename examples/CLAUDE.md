# Examples

## Structure

Layout is organized by **runtime platform**, not by framework. Each platform subtree contains examples that ship for that platform.

```
examples/
  shared/                   ← framework-agnostic: store, api, abilities, styles — the package examples-shared, whose lint reads them
  web/                      ← standard browser runtime, Vite-based apps
    react/ preact/ solid/ vue/ svelte/
      shared/Layout.tsx     ← per-framework shell (header + sidebar + content)
      basic/                ← each example is a standalone Vite app
      nested-routes/
      nested-data/          ← (react only) orders › order › payments, each level's data loaded by a plugin over transition.segments.activated
      mutations/            ← (react only) a form saves a user outside the router: the API's field errors, then the list and the user on screen requested again
      session-expiry/       ← (react only) the API ends the session under an open page: one place reads the 401, sign-in opens with the page's ?returnTo and returns to it
      route-meta/           ← (react only) routes carry title, breadcrumb and requiredPermissions; getRouteConfig feeds the heading, the crumbs, the menu and one guard per route
      lazy-routes/          ← (react only) a feature module loaded by import() adds its routes under the mount route the shell declares; a deep link loads it at start()
      rx/                   ← (react only) @real-router/rx: events$ and state$ with the package's operators feed the status, the log and the title; observable(router) hands the state to RxJS's switchMap
      navigation-api/       ← (react only) navigation-plugin exclusive extensions, 5 UX scenarios
      search-list/          ← (react only) a list its ?q, ?page and ?sort load: onNavigate on the hook's signal, the previous rows kept
      hash-examples/        ← (react only) thematic subgroup — hash-fragment + scroll coordination
        link-hash/          ← <Link hash> + state.context.url tab UI demo (#532)
        scroll-restoration/ ← createScrollRestoration behavior matrix (scenario table in its README)
        scroll-spy/         ← createScrollSpy URL hash tracks visible section (#575)
      animation-examples/   ← (all six frameworks) thematic subgroup — four approaches to route animations
        view-transitions/   ← browser View Transitions API
        route-animations/   ← centralised CSS-class hooks in App (useRouteExit + manual FLIP)
        page-animations/    ← distributed per-page hook (useRouteExit + useRouteEnter)
        motion-animations/  ← library-driven (motion, formerly Framer Motion) — AnimatePresence + layoutId
      ssr-examples/         ← (all six frameworks) thematic subgroup — server-rendering approaches (react's shown)
        ssr/                ← classical Express + Vite SSR (renderToString)
        ssr-streaming/      ← React 19 renderToReadableStream + <Suspense> + use(promise)
        ssr-mixed/          ← per-route `ssr` config of ssr-data-plugin: full / client-only / data-only / function form (same in all six)
        ssr-rsc/            ← (react only) React Server Components + Flight protocol via @vitejs/plugin-rsc
        ssr-store/          ← (react only) store-backed SSR: lifecycle-plugin hooks load into a per-request store, the server waits for it
        ssg/                ← static site generation (build-time renderToString per route)
      ...
    preact/
      shared/Layout.tsx
      basic/
      ssr-examples/         ← (preact) thematic subgroup — four server-rendering approaches
        ssr/                ← classical Express + Vite SSR (preact-render-to-string renderToStringAsync)
        ssr-streaming/      ← Preact renderToReadableStream + chunked transfer, deferred data through <Await>
        ssr-mixed/
        ssg/                ← static site generation (build-time renderToString per route)
                            ← NO ssr-rsc/ — Preact does not support RSC by design
      ...
    vue/
      shared/Layout.vue
      basic/
      ssr-examples/         ← (vue) thematic subgroup — four server-rendering approaches
        ssr/                ← classical Express + Vite SSR (renderToString)
        ssr-streaming/      ← Vue 3 renderToWebStream + <Suspense> + async setup() (no out-of-order placeholders — see README)
        ssr-mixed/
        ssg/                ← static site generation (build-time renderToString per route)
      ...
    solid/
      shared/Layout.tsx
      basic/
      ssr-examples/         ← (solid) thematic subgroup — four server-rendering approaches
        ssr/                ← classical Express + Vite SSR (awaited renderToStream + generateHydrationScript)
        ssr-streaming/      ← Solid renderToStream + <Loading> + async createMemo + <Errored> (true out-of-order placeholders)
        ssr-mixed/
        ssg/                ← static site generation (build-time renderToString per route + dual-mode mount)
      ...
    svelte/
      shared/Layout.svelte
      basic/
      ssr-examples/         ← (svelte) thematic subgroup — four server-rendering approaches
        ssr/                ← classical Express + Vite SSR (await render() + <svelte:head> head injection)
        ssr-streaming/      ← Svelte 5 RSC-like deferred-data SSR via {#await} blocks (server ships pending UI, async resolution on client; no chunked HTTP)
        ssr-mixed/
        ssg/                ← static site generation (build-time await render() per route + explicit hydrate-vs-mount dual-mode)
      ...
    angular/                ← uses @angular/build (ng build) + sirv for preview, not Vite directly
      shared/Layout.ts
      basic/                ← each example has angular.json + tsconfig.app.json
      nested-routes/
      ssr-examples/         ← (angular) thematic subgroup — four server-rendering approaches
        ssr/                ← classical Express + AngularNodeAppEngine (startServerRouter in main.server.ts + provideClientRouter in main.ts)
        ssr-streaming/      ← AngularNodeAppEngine + @defer + incremental hydration — each server-rendered block hydrates on its trigger (interaction/hover/idle/immediate)
        ssr-mixed/
        ssg/                ← static site generation (in-process AngularNodeAppEngine on build-only port + getStaticPaths + sirv preview)
        e2e/                ← what the e2e suites share: the closed-request harness (ssr, ssr-mixed, ssr-streaming) and the hydration checks (all four) — not in shared/, which the apps compile
      ...
  desktop/                  ← native-host runtime, webview-based apps
    electron/               ← React renderer + Electron main process (Chromium)
      react/                ← browser-plugin + app:// custom protocol
      react-hash/           ← hash-plugin + file:// (no custom protocol)
      react-navigation/     ← navigation-plugin + HistoryPanel (all 9 exclusive methods)
    tauri/                  ← React renderer + Tauri v2 (Rust main, host WebView)
      react/                ← browser-plugin + tauri:// scheme
      react-navigation/     ← navigation-plugin + OS requirements README
  console/                  ← terminal runtime
    react-ink/              ← React + Ink + memory-plugin; RouteView with keepAlive, useFocus/useInput-driven
```

Future platforms (`miniapps/`, `mobile/`, …) slot in as additional top-level folders under `examples/`.

Imports from per-framework `shared/Layout` use `../../shared/Layout`; imports from top-level `examples/shared/styles.css` use `../../../../shared/styles.css` (both from an example's `src/`).

### Thematic subgroups

When **three or more examples** explore the same problem space with different trade-offs, they go into a thematic subgroup directory (e.g. `animation-examples/`, `ssr-examples/`) rather than living flat alongside unrelated examples. Existing subgroups: `animation-examples/` (four route-animation approaches) and `ssr-examples/` (classical SSR, streaming SSR, per-route mixed SSR and SSG, plus RSC and a store-backed app in React) in every framework, and `hash-examples/` in React (hash-fragment + scroll coordination: `<Link hash>` tab UI, scroll-restoration anchor scrolling, scroll-spy URL hash tracking).

Subgrouped examples sit one extra level deeper, so their imports adjust:

- `Layout` import: `../../../shared/Layout` (one extra `..`)
- Top-level styles: `../../../../../shared/styles.css` (one extra `..`)
- `tsconfig.json` `include`: `["src", "../../shared"]` (per-framework shared, one extra `..`)

The glob `web/*/*/*` in `examples/pnpm-workspace.yaml` registers subgrouped packages.

**When to create a subgroup**: ≥3 examples on one theme. Below that threshold, keep them flat — premature grouping for two examples adds nesting without comparison value. Subgroups should appear in **all relevant adapter directories simultaneously** (each adapter has its own `animation-examples/` and `ssr-examples/` — symmetry is more important than minimising depth).

## Workspace

`examples/` is a pnpm workspace of its own, with its own `pnpm-lock.yaml`, `eslint.config.mjs` and `prettier.config.mjs`. The root workspace does not list it, so a root `pnpm install` leaves it alone.

- Every manifest declares its `@real-router/*` dependencies as `*`. The lockfile records which release that is, and `pnpm install` here installs it; an example copied out of the repository installs the latest release. Dependabot's `/examples` entry moves the recorded releases.
- Every example declares a package at the same version, held by the root's `pnpm lint:deps` (`syncpack.examples.config.mjs`): the scheduled e2e installs the browser of one example's Playwright, and an example on another release does not find its own. A Dependabot branch cut before an example was added leaves that example on the old versions; move them in its manifest and run `pnpm install` here.
- To move the recorded `@real-router/*` releases by hand, run `pnpm update -r --no-save "@real-router/*"` here. It records the latest releases, keeps `*` in the manifests, and moves nothing else.
- ⚠ `pnpm update -r` without `--no-save` rewrites `*` into `^x.y.z`, and on 0.x that caret refuses the next minor.
- ⚠ An override in `pnpm-workspace.yaml` that names a package these manifests declare becomes that dependency's recorded specifier: a raised pin then installs nothing, and the command above rewrites the specifier into a lockfile `install --frozen-lockfile` refuses. Scope such an override to the edge that needs it, with a `parent>name` key.
- `@angular/*` and `@angular-devkit/*` move together and by hand: their packages require each other's exact versions, so Dependabot's `/examples` entry ignores both. For a patch, run `pnpm update -r --no-save "@angular/*" "@angular-devkit/*"` here; the `~` ranges take it. For a minor, first move every `@angular/*` and `@angular-devkit/*` range in the Angular manifests to it, then run the same command. After either, check the overrides and the `peerDependencyRules` of `pnpm-workspace.yaml` against the new tree.
- ⚠ A plain `pnpm install` after the range edit is not enough: it kept `@angular/platform-server` at the previous version as the optional peer of the new `@angular/build` and `@angular/ssr`, and `strictPeerDependencies` refused it (`f51148060`).
- The update is done when the lockfile holds one generation of `@angular-devkit/*`, no direct dependency outside the two namespaces moved, and the Angular examples build, pass their unit tests and lint, and the e2e of `combined` and `ssr` passes.
- `@angular/build` pins a `vite` of its own, which the lockfile can hold beside the one the manifests declare. An override lifts it only while that release is affected.
- `pnpm dev` in an example first runs `predev` → `pnpm -w run use-checkout` → `scripts/checkout-tarballs.mjs`. It bundles and packs every public package of this checkout, installs the tarballs over the recorded releases, and leaves `pnpm-lock.yaml` as it found it. `pnpm install --frozen-lockfile` here goes back to the releases.
- ⚠ `verifyDepsBeforeRun: false` in `pnpm-workspace.yaml` is load-bearing. With pnpm's default, the next `pnpm run` finds `node_modules` out of step with the lockfile and reinstalls the releases over the tarballs.
- `pnpm -r` orchestrates here, not turbo: `pnpm --dir examples -r --no-bail run --if-present build`.
- `examples.yml` runs three times a week, on this checkout's packages: it builds every example, then runs the `test:unit` and the `test:e2e` of those that have them. No pull request runs either.
- The scheduled `examples.yml` is the only place the examples are linted, in a job nothing waits on that files its own issue. Locally: `pnpm lint:example` in an example. The same job runs `tests/` (`pnpm test:lint-config` here), which checks what the ESLint config gives each component kind — a green lint cannot show that.
- A lint reads only the paths its `lint:example` names, so code no example holds sits in a package whose script names it: `shared/` is `examples-shared`, and a framework's `shared/` belongs to its aggregator. The scheduled job fails on a file the ESLint config lints that no `lint:example` names (`scripts/examples-plan.mjs --unlinted`).
- On a pull request, `ci.yml` builds the examples a change reaches (`scripts/examples-plan.mjs`), against this checkout's tarballs: an example whose directory it edits; for a file in no example's directory, every example under the closest directory that holds one — all of them for `shared/` and the workspace's own files, a framework's for its `shared/`, a subgroup's for its README; and every example that names a changed file by a relative path, a deleted one included, as the desktop examples name React's `Layout`. A diff of Markdown alone runs no pipeline and builds no example.

## Desktop-specific notes (`desktop/electron/`, `desktop/tauri/`)

- `desktop/electron/*/` examples have an additional `electron/` directory for the main process (TypeScript) plus a dedicated `electron/tsconfig.json` that emits `dist-electron/`. Dev mode loads `VITE_DEV_SERVER_URL`; prod mode loads `app://` via a custom protocol registered in `main.ts` (or `file://` in `react-hash`).
- ⚠ **`desktop/electron/*/` is an accepted exception to "`@types/node` is the runtime's major".** The main process runs on the Node of the pinned `electron` — a 24.x, as releases.electronjs.org lists it per release — while `tsc -p electron/tsconfig.json` in each `build` reads `@types/node` 26, because the `$@types/node` override rewrites the `electron` edge too. An API new in 26 therefore passes `tsc` and fails at run time. The PR that bumps `electron` to a major on Node ≥ 26 — usually a grouped Dependabot PR, which the root CLAUDE.md's list of hand checks names — removes this line and that item, and banners IMPLEMENTATION_NOTES "Node 26 is the runtime".
- `desktop/tauri/*/` examples have a `src-tauri/` directory (Rust project — `Cargo.toml`, `tauri.conf.json`, `src/{main,lib}.rs`). CI only builds the Vite frontend and runs Playwright against `vite preview` on the port its `playwright.config.ts` names. A full `tauri build` is a manual sanity check on a supported OS before merging.
- `src-tauri/tauri.conf.json` must have a unique `productName` + `identifier` per example — otherwise `tauri build` refuses to generate the bundle on a machine that already has another example installed.
- `safeParseUrl` is scheme-agnostic (#496), so `app://`, `tauri://`, and `file://` all work without protocol whitelisting. See [IMPLEMENTATION_NOTES.md](../IMPLEMENTATION_NOTES.md#safeparseurl--scheme-agnostic-parser-496).
- See [Desktop Integration Guide](https://github.com/greydragon888/real-router/wiki/Desktop-Integration) in the wiki for the full plugin × runtime compatibility matrix and plugin selection tree.

## Angular-specific notes

- Angular examples use the `@angular/build:application` builder (the standard Angular CLI tool) instead of the bare Vite config used by other frameworks. `@real-router/angular` is published in partial-AOT mode (`ɵɵngDeclareComponent`), so the application's build has to link it, and the builder does. `@analogjs/vite-plugin-angular` links it as well: the Angular apps of `cross-router-bench` are built with that plugin alone.
- Unit tests in Angular examples still use `vitest` + `@analogjs/vitest-angular` (via `vite.config.ts` / `vitest.config.ts`), which is decoupled from the `ng build` pipeline.
- Preview for Playwright runs via `sirv --single` (not `vite preview`) because ng build output is a standalone `dist/<name>/browser/` directory without a Vite dev server.
- `index.html` must include `<base href="/" />` so nested deep links (e.g. `/users/1`) load `main.js` via an absolute path.
- Lazy loading is done via native Angular `@defer` blocks — the compiler automatically creates per-component chunks without `import()` boilerplate.
- SSR examples (`ssr-examples/*/`) use `@angular/build:application` with `outputMode: "server"` + `ssr.entry`. The runtime examples (every one but `ssg`) ship a `server-runner.mjs` Node wrapper at the example root because the compiled `server.mjs`'s `isMainModule` check is fragile across @angular/ssr versions (see plan §6.5.1 finding 3 + ssr/README.md "Why server-runner.mjs?"). The SSG example uses an in-process SSR pipeline at build time (boots `server.mjs` on a build-only port, `fetch`-es each URL, persists static HTML, then `process.exit(0)`) — see `ssg/scripts/ssg-build.ts` header docstring for the architectural rationale (vs `renderApplication`, which needs `main.server.ts` to re-export it and `REQUEST`: from `node_modules` it hits NG0201).
- Every Angular SSR example requires `@angular/router` as a peer dep (with a stub `path: "**"` route) to satisfy `@angular/ssr`'s URL matching. The actual app routing uses Real-Router via `<route-view>` — `@angular/router` is purely a SSR pipeline placeholder.
- Every Angular SSR example requires `security.allowedHosts: ["localhost"]` in `angular.json` — Angular SSR rejects unrecognized hosts by default (SSRF prevention).

## Rules

- Each example is a standalone app with its own `package.json` — a Vite app, except Angular (`@angular/build`) and the Ink console example
- `@real-router/*` dependencies are `*`; the lockfile records the release (see Workspace)
- Nothing outside `examples/` is imported — library code comes through a `@real-router/*` package
- Shared files imported via relative paths: `../../../../shared/store` from an example's `src/` (one more `../` per level below it, and in a subgroup)
- Layout imported from `../../shared/Layout` (same rule)
- No CSS frameworks — shared `styles.css` only
- No external state managers — shared microstore (`store.ts`)
- Data loading from route config through a plugin — the `data-loading` examples use lifecycle-plugin hooks and `preload` — NOT `useEffect`/`onMount`

## Writing E2E Tests

**Explore the app visually before writing tests.**

1. Build: `pnpm build` (`pnpm build:app` in an SSR example) — against the `@real-router/*` that is installed: the recorded releases, or this checkout's packages after `pnpm -w run use-checkout`
2. Start preview: `pnpm preview &` — the port differs per example: the `preview` script, `vite.config.ts` or the SSR server sets it, else Vite's default 4173
3. Use Playwright MCP: `browser_navigate` → `browser_snapshot` → see real DOM
4. Write tests matching ACTUAL selectors, headings, URLs
5. Kill preview: `lsof -ti:<that port> | xargs kill -9`
6. Run: `pnpm test:e2e`

**A line the scenario prints on purpose goes on the list.** In the scheduled `examples.yml`, a green e2e is followed by `scripts/examples-server-output.mjs`. It fails on a head line that an example's web server or test process prints, unless `scripts/examples-server-output.json` lists that line for the example. A scenario that makes its server print on purpose, as the `/boom` loader does, adds the line there with its count and its scenario, also when the entry of another scenario has the line. To ask the check before that run, take the pnpm command of the step "Run E2E tests", add `CI=true GITHUB_ACTIONS=true` before it and `--filter <package>` after `-r`, keep the output in a file and run the script on it. The examples left out come back as "Not read"; anything else it reports is yours.

**Take selectors from the running app, not from the source code.** The DOM may differ from what JSX suggests:
- `forwardTo` changes URLs (sidebar link `/users` may resolve to a different child route via redirect)
- Route tree swap changes sidebar content at runtime
- `keepAlive` preserves hidden components in DOM (`.card` selector may match multiple)
- Hash routing uses `#!/` prefix in URLs
- Persistent params add `?lang=en` to all URLs

**Common pitfalls:**
- `useSyncExternalStore` needs immutable snapshots — mutating arrays breaks reactivity
- `onTransitionError` does NOT fire for `TRANSITION_CANCELLED` — use `onTransitionCancel`
- Navigating to current route → `SAME_STATES`, not `TRANSITION_CANCELLED`
- Nested routes need nested `<RouteView nodeName="parent">`, not `segment="parent.child"`
- `viewTransitions` prop is a no-op in browsers without `document.startViewTransition` — do not assert VT pseudo-elements in e2e without a feature-detect (or gate the assertion on `typeof document.startViewTransition === "function"`)
- A `page.on("response")` listener that awaits `resp.text()` can finish after the assertion that reads its result — keep the reads and await them before asserting, as `trackChunkLoads` in `web/angular/ssr-examples/ssr-streaming/e2e/` does
- A `page.route` handler still running when a test ends can throw once the context closes (`Response has been disposed`), and the error fails whichever test the worker is running by then — unroute with `{ behavior: "ignoreErrors" }` in `afterEach`, as the same spec does

## Playwright Config

Each example's `playwright.config.ts` sets `testDir: "./e2e"` and pins a port of its own: the `webServer` command starts the preview there, and `port` and `use.baseURL` name the same `<N>`. A Vite example runs `pnpm preview --port <N>`; an Angular example runs `pnpm preview`, whose script carries the port; an SSR example builds first (`pnpm build:app && …`). The Electron examples declare no `webServer`. A new example copies a sibling's config and changes the port.
