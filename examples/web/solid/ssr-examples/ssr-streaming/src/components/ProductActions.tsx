import { createSignal, Errored, onSettled } from "solid-js";

import type { JSX } from "@solidjs/web";

// Demonstrates two Solid SSR-relevant patterns:
//
//   1. <Errored fallback={(err, reset) => ...}> — Solid's primitive
//      for catching errors thrown during render or in child resources.
//      The `reset` argument is what makes Solid's Errored distinct
//      from React's: callers can re-attempt the failed branch without
//      remounting the whole tree.
//
//   2. onSettled — Solid's safe place for client-only side effects: a
//      server never runs it, so window-only APIs need no guard there.
//
// The crash trigger toggles a signal that a child component reads inside
// its render path. When `crashed` is true, the child throws; the boundary
// catches it and renders the fallback with `reset`. Clicking "Try again"
// calls `reset()` and `setCrashed(false)`, restoring the original tree.

declare global {
  interface Window {
    __MOUNT_LOG__?: { source: string; ts: number }[];
  }
}

/**
 * The e2e counters live on the global object. Reading and writing them
 * through a typed reference keeps the access checked and satisfies
 * `unicorn/no-global-object-property-assignment`, which forbids assigning
 * onto the global object directly.
 */
const instrumentationHost = globalThis as unknown as Window;

function CrashOnDemand(props: { crashed: boolean }): JSX.Element {
  // Solid components run their function body once. To re-throw on every
  // reactive update, derive a reactive accessor that throws inline. The
  // Errored catches the throw because it happens inside a tracked
  // expression. Plain `if (props.crashed) throw` would only run at mount.
  const message = (): string => {
    if (props.crashed) {
      throw new Error("Intentional reactive error");
    }

    return "All systems go";
  };

  return <p data-testid="actions-message">{message()}</p>;
}

export function ProductActions(): JSX.Element {
  const [crashed, setCrashed] = createSignal(false);

  // Runs on the client after hydration, never on the server.
  onSettled(() => {
    instrumentationHost.__MOUNT_LOG__ ??= [];
    instrumentationHost.__MOUNT_LOG__.push({
      source: "ProductActions",
      ts: Date.now(),
    });
  });

  return (
    <Errored
      fallback={(err, reset) => (
        <section data-testid="product-actions-error">
          <h3>Actions unavailable</h3>
          <p data-testid="actions-error-message">{(err() as Error).message}</p>
          <button
            type="button"
            data-testid="actions-error-reset"
            onClick={() => {
              setCrashed(false);
              reset();
            }}
          >
            Try again
          </button>
        </section>
      )}
    >
      <section data-testid="product-actions">
        <h3>Actions</h3>
        <CrashOnDemand crashed={crashed()} />
        <button
          type="button"
          data-testid="trigger-client-error"
          onClick={() => setCrashed(true)}
        >
          Trigger client error
        </button>
      </section>
    </Errored>
  );
}
