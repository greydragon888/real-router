---
"@real-router/angular": minor
---

Start the server render's router before Angular creates the application: `startServerRouter` and `provideClientRouter` in `@real-router/angular/ssr` replace `provideRealRouterFactory` (#2891)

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
