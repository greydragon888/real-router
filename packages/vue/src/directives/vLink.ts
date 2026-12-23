import {
  shouldNavigate,
  anchorTargetsAnotherContext,
  applyLinkA11y,
} from "../dom-utils";
import { nearestRouter } from "./nearestRouter";

import type { Router, NavigationOptions, Params } from "@real-router/core";
import type {
  ComponentInternalInstance,
  ComponentPublicInstance,
  Directive,
  DirectiveBinding,
} from "vue";

export interface LinkDirectiveValue {
  name: string;
  params?: Params;
  options?: NavigationOptions;
}

/**
 * The routers of the providers on the page, the one mounted last on top. A
 * `v-link` navigates the router of the nearest provider, which `nearestRouter.ts`
 * finds; the top is for a link that it finds none for, such as one in a toast that
 * a library renders outside the app. With the stack empty a `v-link` refuses to
 * mount.
 */
let routerStack: {
  router: Router;
  provider: ComponentInternalInstance | null | undefined;
}[] = [];

/**
 * Puts a router on the stack, with the `RouterProvider` that provides it, and
 * returns the release that takes this entry off, in whatever order the providers
 * go and however often it is called.
 *
 * Nothing is put there without a `document`. `app.use()` runs on a server too,
 * where nothing unmounts the app of a request, and each would leave its router in
 * this array.
 *
 * @internal Used by RouterProvider and createRouterPlugin.
 */
export function pushDirectiveRouter(
  router: Router,
  provider?: ComponentInternalInstance | null,
): () => void {
  const entry = { router, provider };

  if (typeof document !== "undefined") {
    routerStack.push(entry);
  }

  return () => {
    routerStack = routerStack.filter((other) => other !== entry);
  };
}

export function getDirectiveRouter(): Router {
  const router = routerStack.at(-1)?.router;

  if (!router) {
    throw new Error(
      "v-link directive requires a RouterProvider ancestor. Make sure RouterProvider is mounted.",
    );
  }

  return router;
}

/**
 * The component whose render made the element's vnode. Vue's types leave `ctx` out.
 * A vnode made outside a render has none, and Vue before 3.5 makes the static
 * elements of a template so: there it is the component whose render put the
 * directive on the element, `null` for a functional one.
 */
const writerOf = (
  { instance }: Partial<Pick<DirectiveBinding, "instance">>,
  vnode: object | undefined,
): ComponentInternalInstance | null | undefined =>
  (vnode as { ctx?: ComponentInternalInstance | null } | undefined)?.ctx ??
  (instance as ComponentPublicInstance | null | undefined)?.$;

/** What the directive knows of an element while it is a link. */
interface Link {
  writer: ComponentInternalInstance | null | undefined;
  /** For a link that no provider is found for. */
  fallback: Router;
  value: LinkDirectiveValue;
}

const links = new WeakMap<EventTarget, Link>();

/** What a click or Enter on a link navigates, and where to. */
interface Activation {
  element: EventTarget;
  router: Router;
  value: LinkDirectiveValue;
}

const activations = new WeakMap<Event, Activation>();

/** Whether an event is a click or Enter that a link navigates by. */
function isActivation(evt: Event, element: HTMLElement): boolean {
  // Enter is an activation like the click, and the anchor's `target` scopes it
  // the same way: the browser is already loading the URL into the context the
  // markup named, so a second, in-app navigation would move the page out from
  // under it (#1834).
  if (anchorTargetsAnotherContext(element)) {
    return false;
  }

  return evt.type === "click"
    ? shouldNavigate(evt as MouseEvent)
    : (evt as KeyboardEvent).key === "Enter" &&
        !(element instanceof HTMLButtonElement);
}

/**
 * Takes what an event on a link navigates. The router is looked up here, and not
 * at the mount, where every link would pay for a search of the trees.
 */
function arrive(evt: Event): void {
  const element = evt.currentTarget as HTMLElement;
  const link = links.get(element);

  if (link && isActivation(evt, element)) {
    activations.set(evt, {
      element,
      router:
        nearestRouter(
          element,
          link.writer,
          routerStack.map(({ provider }) => provider),
        ) ?? link.fallback,
      value: link.value,
    });
  }
}

/**
 * Navigates, if the element is still a link that opens in this tab. A handler can
 * have taken it off the page, taken its route away or given it a `target`.
 */
function navigate(evt: Event): void {
  const element = evt.currentTarget as HTMLElement;
  const activation = activations.get(evt);

  // The event can come from a link inside this one.
  if (
    activation?.element !== element ||
    !links.has(element) ||
    !isActivation(evt, element)
  ) {
    return;
  }

  const { router, value } = activation;

  if (evt.type === "click") {
    evt.preventDefault();
  }

  router
    .navigate(value.name, value.params ?? {}, undefined, value.options ?? {})
    .catch(() => {});
}

/**
 * `arrive` runs before the handlers that the template gives the element, which Vue
 * adds after `created`, and `navigate` after them. A browser lets Vue render
 * between two listeners, so a handler can put the page to sleep or give the link a
 * new value.
 */
function listen(element: HTMLElement): void {
  element.addEventListener("click", arrive);
  element.addEventListener("keydown", arrive);
}

/**
 * Validates a directive binding value before the element becomes a link.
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

/** Makes the element a link, or no link if its value names no route. */
function setLink(
  element: HTMLElement,
  binding: DirectiveBinding<LinkDirectiveValue>,
  vnode: object | undefined,
): void {
  const fallback = getDirectiveRouter();

  if (!isValidBinding(binding.value)) {
    links.delete(element);

    return;
  }

  if (!links.has(element)) {
    // A directive of the application can call `mounted` or `updated` alone. A
    // listener that the element has already is not added again.
    listen(element);
    element.addEventListener("click", navigate);
    element.addEventListener("keydown", navigate);
  }

  links.set(element, {
    writer: writerOf(binding, vnode),
    fallback,
    value: binding.value,
  });
}

export const vLink: Directive<HTMLElement, LinkDirectiveValue> = {
  created: listen,

  mounted(element, binding, vnode) {
    setLink(element, binding, vnode);
    applyLinkA11y(element);

    element.style.cursor = "pointer";
  },

  updated(element, binding, vnode, prevVNode) {
    // Vue calls `updated` each time the element renders, and the same value from
    // the same component changes nothing. Vue's compiler does not hoist a literal
    // in the template, so `v-link="{ name: 'home' }"` is a new object each time.
    // The same object in the hands of another component makes the element a link of
    // that one.
    if (
      binding.value !== binding.oldValue ||
      writerOf(binding, vnode) !== writerOf(binding, prevVNode)
    ) {
      setLink(element, binding, vnode);
    }
  },

  beforeUnmount(element) {
    links.delete(element);
  },
};
