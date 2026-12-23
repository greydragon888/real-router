import { Fragment, isVNode } from "vue";

import { RouterKey } from "../context";

import type { Router } from "@real-router/core";
import type { App, ComponentInternalInstance, VNode } from "vue";

type Component = ComponentInternalInstance | null | undefined;

/** Vue's types leave out `provides`, what `inject()` reads in a child. */
type Providing = ComponentInternalInstance & {
  provides: Record<symbol, Router | undefined>;
};

/** What Vue keeps on a node it renders into; the app is there after `mount()`. */
interface Container {
  _vnode?: VNode | null;
  __vue_app__?: App;
}

/** Something rendered, and the component that shows it. */
type Place = readonly [vnode: unknown, parent: Component];

const routerBelow = (component: Component): Router | undefined =>
  (component as Providing | null | undefined)?.provides[RouterKey as symbol];

/**
 * The element and the nodes around it, out of a shadow root too. A form answers
 * for `host` and `parentNode` with a field of that name, and the path would run in
 * a circle.
 */
function pathFrom(element: Node): Node[] {
  const path: Node[] = [];

  for (
    let node: Node | null | undefined = element;
    node && !path.includes(node);
    node = node.parentNode ?? (node as Partial<ShadowRoot>).host
  ) {
    path.push(node);
  }

  return path;
}

/** Adds what a vnode shows to the places to look at. */
function pushContent(pending: Place[], vnode: VNode, parent: Component): void {
  const { component, suspense, children } = vnode;

  if (component) {
    pending.push([component.subTree, component]);
  } else if (suspense) {
    pending.push([suspense.activeBranch, parent]);
  } else if (Array.isArray(children)) {
    for (const child of children) {
      pending.push([child, parent]);
    }
  }
}

const isBefore = (node: Node, other: Node): boolean =>
  Boolean(
    node.compareDocumentPosition(other) & node.DOCUMENT_POSITION_FOLLOWING,
  );

/**
 * The index of the node right in which a fragment or a `<Teleport>` shows the
 * part of the path below, or -1. Vue marks both ends of what they show; the
 * first releases of Vue 3.4 and those before mark only the far end of a
 * `<Teleport>`.
 */
function holderOf(vnode: VNode, path: readonly (Node | null)[]): number {
  const isFragment = vnode.type === Fragment;
  const start = (isFragment ? vnode.el : vnode.targetStart) as Node | null;
  const end = (isFragment ? vnode.anchor : vnode.targetAnchor) as Node | null;
  const index = end ? path.indexOf(end.parentNode) : -1;
  const node = path[index - 1];

  // The node below the host of a shadow root is the root, and no child of it.
  return end &&
    node?.parentNode === end.parentNode &&
    isBefore(node, end) &&
    (!start || isBefore(start, node))
    ? index
    : -1;
}

/**
 * Notes the component that shows a vnode, if the vnode is around the element: at
 * `2 * i` when it is the node `path[i]`, at `2 * i - 1` when it stands right in
 * that node.
 */
function note(
  around: Component[],
  path: readonly Node[],
  vnode: VNode,
  parent: Component,
): void {
  if (typeof vnode.type === "string") {
    const index = path.indexOf(vnode.el as Node);

    // A vnode mounted twice leaves two vnodes of one element, and the last mounted
    // is the right one. It is found first, unless the other stands after it.
    if (index !== -1) {
      around[2 * index] ??= parent;
    }
  } else {
    const index = holderOf(vnode, path);

    // Of two fragments in one node the inner one comes later.
    if (index !== -1) {
      around[2 * index - 1] = parent;
    }
  }
}

/**
 * The components around the element, the closest one first, with gaps where none
 * is found. The search stops at the element itself, if there is a router above it.
 */
function componentsAround(
  path: readonly Node[],
  writer: Component,
  providers: readonly Component[],
): readonly Component[] {
  const around: Component[] = [];
  // Taken from its end: what the providers show comes after all the rest, and the
  // provider mounted last is the first of them.
  const pending = providers.map((provider): Place => [
    provider?.subTree,
    provider,
  ]);

  // What Vue renders into the element itself, as a tooltip, is not around it.
  for (const [index, node] of path.slice(1).entries()) {
    const { _vnode: root, __vue_app__: app } = node as Container;

    pending.push([root, null]);

    if (app) {
      around[2 * index + 1] = root?.component;
    }
  }

  pending.push([writer?.root.vnode, null], [writer?.subTree, writer]);

  for (
    let next = pending.pop();
    next && !routerBelow(around[0]);
    next = pending.pop()
  ) {
    const [vnode, parent] = next;

    if (isVNode(vnode)) {
      note(around, path, vnode, parent);
      pushContent(pending, vnode, parent);
    }
  }

  return around;
}

/**
 * The router of the provider nearest to an element: what `inject(RouterKey)`
 * returns to a component in its place. `writer` is the component whose render
 * made the element's vnode.
 *
 * The writer does not answer by itself: for an element in the slot of a provider
 * it stands above that provider. So the element is looked up in the trees Vue
 * rendered: in what the writer renders, where most links are, in the writer's
 * whole app, in each app around the element, and in what each provider shows. A
 * provider can be in a page that sleeps, or in an app whose nodes a library has
 * moved elsewhere.
 *
 * A page that a `<KeepAlive>` put to sleep has left the trees, and a click can
 * still come from it while a `<Transition>` plays it out. The DOM tells its
 * provider: what a provider shows is a fragment, and the page still stands
 * between its two ends.
 *
 * The closest component around answers. A slot that a library shows in an app of
 * its own has no router there, and the writer answers for it. For an app with no
 * router at all the closest component around the app does. An element beside the
 * providers of its app gets no answer.
 */
export function nearestRouter(
  element: Node,
  writer: Component,
  providers: readonly Component[],
): Router | undefined {
  const around = componentsAround(pathFrom(element), writer, providers);
  const closest = around.find((component) => component !== undefined);

  return (
    routerBelow(closest) ??
    routerBelow(writer) ??
    (closest && providers.some((provider) => provider?.root === closest.root)
      ? undefined
      : routerBelow(around.find((component) => routerBelow(component))))
  );
}
