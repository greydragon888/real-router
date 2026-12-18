// The `/ssr` entry: what an SSR application imports beyond the main entry —
// the router's start on the server and its provider in the browser, and the
// components and functions whose output differs between the two.
//
// Asymmetric Angular note: Angular has no native `<Suspense>` /
// `use(promise)` analogue, so this entry exposes the signal-based
// `injectDeferred()` instead of `<Await>` / `<Streamed>` adapter
// components. Consumers compose with `@if (signal()) { … } @else { … }`,
// the `async` pipe (`from(deferredPromise)`), or native `@defer`
// blocks for chunk-level lazy hydration.

// Components
export { ClientOnly } from "./components/ClientOnly";

export { ServerOnly } from "./components/ServerOnly";

export { HttpStatusCode } from "./components/HttpStatusCode";

// Functions
export { startServerRouter } from "./functions/startServerRouter";

export { provideClientRouter } from "./functions/provideClientRouter";

export { injectDeferred } from "./functions/injectDeferred";

export { provideHttpStatusSink } from "./functions/provideHttpStatusSink";

// Utilities
export {
  HTTP_STATUS_SINK,
  createHttpStatusSink,
} from "./utils/createHttpStatusSink";

// Types
export type {
  ServerRenderContext,
  ServerRouterSetup,
} from "./functions/startServerRouter";

export type { ClientRouterSetup } from "./functions/provideClientRouter";

export type { HttpStatusSink } from "./utils/createHttpStatusSink";
