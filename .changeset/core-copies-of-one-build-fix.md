---
"@real-router/core": minor
---

Make two copies of one build of core work as one (#3399)

Vite's dev server can load core twice when one copy is installed: the root entry pre-bundled, `/api` and `/utils` as raw files. Core knows a router by its identity, so each copy refused the routers of the other. In a Solid application `useRouterTransition()`, `useRouteUtils()`, `<RouterErrorBoundary>`, `createDirectionTracker()` and the `scrollSpy` option threw. Without a URL plugin a `<Link>` to a route with `forwardTo` showed that route's own address. Svelte with `prebundleSvelteLibraries: false` was affected too, and so was a Node process in which one package imports core and another requires it.

The functions of `@real-router/core/api` now take a router of either copy. `isExpectedRejection()`, `noMatch()`, `instanceof RouterError` and `instanceof Router` give the same answer whichever copy they come from. An application that listed `@real-router/core/api` in `optimizeDeps.include` to work around this can drop the line.

**Breaking Change:**

- A router of another copy is accepted when both copies are of one build, and refused as before when they are not. A build is a version made from the same sources: the ES modules and the CommonJS files of one release are one build. Two copies with a global object each, such as a page and its iframe, stay apart as well.
- The error names its cause: a stand-in for the router, such as a `Proxy` over it, or another copy of core, and then it names the build of each. A copy of 0.192.0 has no such name, and the error calls it an older version.
- A second copy of the same build in a production bundle no longer shows itself by an error. Look for it in the report of the bundler.
- The copies keep what they share on `globalThis`, so any code on the page can reach the internals of a router through it.
