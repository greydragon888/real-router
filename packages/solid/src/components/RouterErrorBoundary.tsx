import { createDismissableError } from "@real-router/sources";
import { createEffect, Show, untrack } from "solid-js";

import { createSignalFromSource } from "../createSignalFromSource";
import { useRouter } from "../hooks/useRouter";

import type { RouterError, State } from "@real-router/core";
import type { JSX } from "@solidjs/web";

export interface RouterErrorBoundaryProps {
  readonly children: JSX.Element;
  readonly fallback: (
    error: RouterError | Error,
    resetError: () => void,
  ) => JSX.Element;
  readonly onError?: (
    error: RouterError | Error,
    toRoute: State | null,
    fromRoute: State | null,
  ) => void;
}

export function RouterErrorBoundary(
  props: RouterErrorBoundaryProps,
): JSX.Element {
  const router = useRouter();
  const snapshot = createSignalFromSource(createDismissableError(router));

  const { resetError } = untrack(snapshot);

  createEffect(snapshot, (snap) => {
    if (snap.error) {
      const onError = untrack(() => props.onError);

      onError?.(snap.error, snap.toRoute, snap.fromRoute);
    }
  });

  return (
    <>
      {props.children}
      <Show when={snapshot().error} keyed>
        {(error) => (
          <Show when={props.fallback} keyed>
            {(fallback) => fallback(error, resetError)}
          </Show>
        )}
      </Show>
    </>
  );
}
