// SSR-feature entry — Svelte 5+
//
// Server-side and SSR-aware components/composables. Mirror of `@real-router/react/ssr`
// — same exports, Svelte-native idioms (`{#await}` block under the hood,
// `$state` rune for ClientOnly/ServerOnly, useDeferred returns Promise<T>
// for direct use with native `{#await}`).

// Components
export { default as ClientOnly } from "./components/ClientOnly.svelte";

export { default as ServerOnly } from "./components/ServerOnly.svelte";

export { Await, Streamed } from "./components/generic.js";

export { default as HttpStatusCode } from "./components/HttpStatusCode.svelte";

export { default as HttpStatusProvider } from "./components/HttpStatusProvider.svelte";

// Composables
export { useDeferred } from "./composables/useDeferred.svelte.js";

// Utilities
export { createHttpStatusSink } from "./utils/createHttpStatusSink.js";

// Types
export type {
  AwaitComponent,
  StreamedComponent,
} from "./components/generic.js";

export type {
  ClientOnlyProps,
  ServerOnlyProps,
  AwaitProps,
  StreamedProps,
  HttpStatusCodeProps,
  HttpStatusProviderProps,
} from "./types.js";

export type { HttpStatusSink } from "./utils/createHttpStatusSink.js";
