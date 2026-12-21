import {
  shouldNavigate,
  anchorTargetsAnotherContext,
  applyLinkA11y,
} from "../dom-utils";

import type { Router, NavigationOptions, Params } from "@real-router/core";
import type { Directive } from "vue";

export interface LinkDirectiveValue {
  name: string;
  params?: Params;
  options?: NavigationOptions;
}

/**
 * Router stack for nested RouterProviders. The active router is the top of
 * the stack. RouterProvider pushes its router on mount and pops it on unmount,
 * which preserves the parent context when an inner provider tears down.
 *
 * Without the stack, an unmounted child provider would leave the directive
 * pointing at a disposed router, and v-link in the still-mounted parent would
 * navigate via the wrong (or torn-down) instance.
 */
const routerStack: Router[] = [];

/**
 * Pushes a router onto the active stack. Returns a release function that
 * removes that exact router from the stack regardless of position — safe
 * across out-of-order provider unmount sequences.
 *
 * Each release runs at most once — RouterProvider's from `onScopeDispose`,
 * createRouterPlugin's from `app.onUnmount` — so its router is on the stack
 * when it runs. A second call, its router gone, would remove the last one.
 *
 * @internal Used by RouterProvider and createRouterPlugin.
 */
export function pushDirectiveRouter(router: Router): () => void {
  routerStack.push(router);

  return () => {
    routerStack.splice(routerStack.lastIndexOf(router), 1);
  };
}

export function getDirectiveRouter(): Router {
  const top = routerStack.at(-1);

  if (!top) {
    throw new Error(
      "v-link directive requires a RouterProvider ancestor. Make sure RouterProvider is mounted.",
    );
  }

  return top;
}

interface Handlers {
  click: (evt: MouseEvent) => void;
  keydown: (evt: KeyboardEvent) => void;
}

// Single WeakMap halves per-element bookkeeping vs two parallel maps.
const handlers = new WeakMap<HTMLElement, Handlers>();

/**
 * Validates a directive binding value before attaching handlers.
 * Returns false (and warns once per call) when the value is missing or
 * has no `name` — silently doing nothing is preferable to a runtime crash
 * inside a click handler.
 */
function isValidBinding(value: unknown): value is LinkDirectiveValue {
  if (value === null || value === undefined) {
    console.error(
      "[real-router] v-link directive received null/undefined value. The element will not be wired for navigation.",
    );

    return false;
  }
  if (typeof (value as { name?: unknown }).name !== "string") {
    console.error(
      "[real-router] v-link directive value is missing a string `name` field. The element will not be wired for navigation.",
    );

    return false;
  }

  return true;
}

function createClickHandler(
  router: Router,
  value: LinkDirectiveValue,
  element: HTMLElement,
): (evt: MouseEvent) => void {
  return (evt: MouseEvent) => {
    if (!shouldNavigate(evt) || anchorTargetsAnotherContext(element)) {
      return;
    }

    evt.preventDefault();
    router
      .navigate(value.name, value.params ?? {}, undefined, value.options ?? {})
      .catch(() => {});
  };
}

function createKeydownHandler(
  router: Router,
  value: LinkDirectiveValue,
  element: HTMLElement,
): (evt: KeyboardEvent) => void {
  return (evt: KeyboardEvent) => {
    // Enter is an activation like the click above, and the anchor's `target`
    // scopes it the same way: the browser is already loading the URL into the
    // context the markup named, so a second, in-app navigation would move the
    // page out from under it (#1834).
    if (
      evt.key === "Enter" &&
      !(element instanceof HTMLButtonElement) &&
      !anchorTargetsAnotherContext(element)
    ) {
      router
        .navigate(
          value.name,
          value.params ?? {},
          undefined,
          value.options ?? {},
        )
        .catch(() => {});
    }
  };
}

function attachHandlers(
  element: HTMLElement,
  router: Router,
  value: LinkDirectiveValue,
): void {
  const click = createClickHandler(router, value, element);
  const keydown = createKeydownHandler(router, value, element);

  element.addEventListener("click", click);
  element.addEventListener("keydown", keydown);

  handlers.set(element, { click, keydown });
}

function detachHandlers(element: HTMLElement): void {
  const entry = handlers.get(element);

  if (entry) {
    element.removeEventListener("click", entry.click);
    element.removeEventListener("keydown", entry.keydown);
    handlers.delete(element);
  }
}

export const vLink: Directive<HTMLElement, LinkDirectiveValue> = {
  mounted(element, binding) {
    const router = getDirectiveRouter();

    applyLinkA11y(element);

    element.style.cursor = "pointer";

    if (!isValidBinding(binding.value)) {
      return;
    }

    attachHandlers(element, router, binding.value);
  },

  updated(element, binding) {
    // Hot-path guard: Vue invokes `updated` on every parent re-render even
    // when the directive's binding value reference has not changed. Without
    // this short-circuit, every parent rerender (which is the common case on
    // Link-heavy pages — any unrelated state change triggers the parent's
    // render fn) would detach + reattach the click/keydown listeners.
    // Comparing references is enough: when consumers pass a stable
    // `LinkDirectiveValue` object (the recommended pattern, since Vue's
    // template compiler hoists `v-link="{ name: 'home' }"` to a stable
    // literal), this guard collapses the work to zero.
    if (binding.value === binding.oldValue) {
      return;
    }

    const router = getDirectiveRouter();

    detachHandlers(element);

    if (!isValidBinding(binding.value)) {
      return;
    }

    attachHandlers(element, router, binding.value);
  },

  beforeUnmount(element) {
    detachHandlers(element);
  },
};
