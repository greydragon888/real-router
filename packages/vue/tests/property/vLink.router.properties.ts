// @vitest-environment jsdom
// packages/vue/tests/property/vLink.router.properties.ts

/**
 * Property-based test for the router a `v-link` navigates
 * (`src/directives/nearestRouter.ts`).
 *
 * `packages/vue/INVARIANTS.md` owns the invariant. The oracle is Vue's own
 * `inject()`: beside every link of a random page stands a component that
 * injects `RouterKey`, and the link has to agree with it. The page itself is
 * under a provider, so every link has a router to agree on.
 *
 * Left out: a `<Teleport>` in a page that sleeps. Vue leaves its content on the
 * page, where neither a tree nor the DOM tells whose it is.
 */

import { fc, test } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { flushPromises } from "@vue/test-utils";
import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import {
  createApp,
  defineComponent,
  Fragment,
  h,
  inject,
  KeepAlive,
  reactive,
  ref,
  onUnmounted,
  Suspense,
  Teleport,
  Transition,
  withDirectives,
} from "vue";

import {
  createRouterPlugin,
  RouterKey,
  RouterProvider,
  vLink,
} from "../../src";
import { NUM_RUNS } from "./helpers";

import type { Router } from "@real-router/core";
import type { FunctionalComponent, PropType, VNode } from "vue";

const ROUTERS = Array.from({ length: 3 }, () =>
  createRouter([{ name: "home", path: "/" }]),
);

/**
 * What a page puts around its links. `own` and `functional` write their
 * content in a render of their own; the others show what the component above
 * wrote. `late` content mounts in the second phase, while `kept` content
 * sleeps under its `<KeepAlive>`. `leaving` content goes to sleep in that phase
 * for good, and a `<Transition>` plays it out from then on. `away` content shows
 * at the end of the page.
 */
const WRAPPERS = [
  "element",
  "fragment",
  "slot",
  "own",
  "functional",
  "teleport",
  "suspense",
  "kept",
  "leaving",
  "late",
  "away",
] as const;

type Layout =
  | { kind: "link" }
  | { kind: (typeof WRAPPERS)[number]; children: Layout[] }
  | { kind: "provider"; router: number; children: Layout[] };

const { layouts: arbLayouts } = fc.letrec<{
  layout: Layout;
  layouts: Layout[];
}>((tie) => ({
  layout: fc.oneof(
    { maxDepth: 6, depthSize: "small", withCrossShrink: true },
    { weight: 2, arbitrary: fc.constant({ kind: "link" as const }) },
    {
      weight: 3,
      arbitrary: fc.record({
        kind: fc.constantFrom(...WRAPPERS),
        children: tie("layouts"),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant("provider" as const),
        router: fc.nat({ max: ROUTERS.length - 1 }),
        children: tie("layouts"),
      }),
    },
  ),
  layouts: fc.array(tie("layout"), { minLength: 1, maxLength: 3 }),
}));

/**
 * The value of a link. The directive wires a link once when each render gets the
 * same object, and again in `updated` when each gets a new one.
 */
const VALUES = {
  kept: (() => {
    const home = { name: "home" };

    return () => home;
  })(),
  fresh: () => ({ name: "home" }),
};

const ACTIVATIONS = {
  click: () => new MouseEvent("click", { bubbles: true, cancelable: true }),
  Enter: () => new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }),
};

const Slot = defineComponent({
  setup: (_props, { slots }) => {
    return () => h("section", slots.default?.());
  },
});

const AsyncSlot = defineComponent({
  async setup(_props, { slots }) {
    await Promise.resolve();

    return () => h("section", slots.default?.());
  },
});

/** A page of `layouts`, and what `inject()` returned beside each of its links. */
function createPage(page: Layout[], valueOf: () => { name: string }) {
  const injected = new Map<string, Router | undefined>();
  const phase = ref(0);

  const Oracle = defineComponent({
    props: { id: { type: String, required: true } },
    setup({ id }) {
      injected.set(id, inject(RouterKey, undefined));

      return () => null;
    },
  });

  const slotsAway = reactive(new Map<string, () => VNode[]>());

  const Away = defineComponent({
    props: { id: { type: String, required: true } },
    setup({ id }, { slots }) {
      slotsAway.set(id, () => slots.default!());
      onUnmounted(() => slotsAway.delete(id));

      return () => null;
    },
  });

  const Outlet = defineComponent({
    setup: () => () =>
      [...slotsAway].map(([id, show]) => h("div", { key: id }, show())),
  });

  const Own = defineComponent({
    props: {
      id: { type: String, required: true },
      layouts: { type: Array as PropType<Layout[]>, required: true },
    },
    setup: (props) => () => h("div", viewAll(props.layouts, props.id)),
  });

  const Functional: FunctionalComponent<{ id: string; layouts: Layout[] }> = (
    props,
  ) => viewAll(props.layouts, props.id);

  Functional.props = ["id", "layouts"];

  // An id lists the wrappers around, and a page that sleeps shows no `<Teleport>`.
  function viewAll(layouts: Layout[], parent: string): VNode[] {
    return layouts.map((layout, index) => {
      const id = `${parent}.${layout.kind}-${index}`;

      return layout.kind === "teleport" && parent.includes("leaving")
        ? h("div", { key: id }, viewAll(layout.children, id))
        : view(layout, id);
    });
  }

  function view(layout: Layout, id: string): VNode {
    if (layout.kind === "link") {
      return h(Fragment, { key: id }, [
        h(Oracle, { id }),
        withDirectives(h("a", { id }), [[vLink, valueOf()]]),
      ]);
    }

    const content = () => viewAll(layout.children, id);

    switch (layout.kind) {
      case "provider": {
        return h(
          RouterProvider,
          { key: id, router: ROUTERS[layout.router] },
          { default: content },
        );
      }
      case "element": {
        return h("div", { key: id }, content());
      }
      case "fragment": {
        return h(Fragment, { key: id }, content());
      }
      case "slot": {
        return h(Slot, { key: id }, { default: content });
      }
      case "own": {
        return h(Own, { key: id, id, layouts: layout.children });
      }
      case "functional": {
        return h(Functional, { key: id, id, layouts: layout.children });
      }
      case "teleport": {
        return h(Teleport, { key: id, to: "body" }, content());
      }
      case "suspense": {
        return h(
          Suspense,
          { key: id },
          { default: () => h(AsyncSlot, null, { default: content }) },
        );
      }
      case "kept": {
        return h(
          KeepAlive,
          { key: id },
          {
            default: () =>
              phase.value === 1 ? h("i") : h(Slot, null, { default: content }),
          },
        );
      }
      case "leaving": {
        return h(
          Transition,
          { key: id, css: false, onLeave: (_element, _done) => {} },
          {
            default: () =>
              h(KeepAlive, null, [
                phase.value === 0
                  ? h(Slot, null, { default: content })
                  : h("i"),
              ]),
          },
        );
      }
      case "late": {
        return h(Fragment, { key: id }, phase.value === 0 ? [] : content());
      }
      case "away": {
        return h(Away, { key: id, id }, { default: content });
      }
    }
  }

  return {
    injected,
    phase,
    render: () => [...viewAll(page, "link"), h(Outlet)],
  };
}

describe("v-link router — Property Tests", () => {
  /** The routers asked to navigate since the last activation. */
  const navigated: Router[] = [];

  beforeAll(() => {
    for (const router of ROUTERS) {
      vi.spyOn(router, "navigate").mockImplementation(() => {
        navigated.push(router);

        return Promise.reject(new Error("the call is all this test needs"));
      });
    }
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  test.prop(
    [
      arbLayouts,
      fc.constantFrom("provider" as const, "plugin" as const),
      fc.nat({ max: ROUTERS.length - 1 }),
      fc.constantFrom(...Object.values(VALUES)),
      fc.constantFrom(...Object.values(ACTIVATIONS)),
    ],
    { numRuns: NUM_RUNS.thorough },
  )(
    "a click or Enter navigates the router that inject() returns at the link's place",
    async (layouts, by, index, valueOf, activation) => {
      const router = ROUTERS[index];
      const { injected, phase, render } = createPage(layouts, valueOf);
      const app =
        by === "plugin"
          ? createApp({ render }).use(createRouterPlugin(router))
          : createApp({
              render: () => h(RouterProvider, { router }, { default: render }),
            });
      const container = document.createElement("div");

      document.body.append(container);

      try {
        app.mount(container);
        await flushPromises();

        // `kept` content goes to sleep while `late` content mounts in it, and
        // then wakes up. `leaving` content stays asleep.
        for (const next of [1, 2]) {
          phase.value = next;
          await flushPromises();
        }

        const actual = new Map<string, Router | undefined>();

        for (const link of document.querySelectorAll("a")) {
          navigated.length = 0;
          link.dispatchEvent(activation());

          expect(navigated).toHaveLength(1);

          actual.set(link.id, navigated[0]);
        }

        expect(actual).toStrictEqual(injected);
      } finally {
        app.unmount();
        container.remove();
      }
    },
  );
});
