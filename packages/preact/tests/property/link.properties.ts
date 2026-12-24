// @vitest-environment jsdom

// packages/preact/tests/property/link.properties.ts

/**
 * `areLinkPropsEqual`, the comparator of the `memo()` around `<Link>`, and the
 * `<a>` that the link shows because of it.
 */

import { isDeepStrictEqual } from "node:util";

import { test, fc } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { cleanup, fireEvent, render } from "@testing-library/preact";
import { createElement, Fragment } from "preact";
import { afterEach, describe, expect } from "vitest";

import { Link, RouterProvider } from "@real-router/preact";

import { areLinkPropsEqual } from "../../src/dom-utils";
import { arbExtendedPrimitive, arbParams, NUM_RUNS } from "./helpers";

import type { ComponentChild } from "preact";

type Props = Record<string, unknown>;

/** The props that are equal when the objects in them hold the same. */
const CONTENT_PROPS = new Set([
  "routeParams",
  "routeSearch",
  "to",
  "routeOptions",
  "dangerouslySetInnerHTML",
]);

/** Another prop of the link, an attribute, a handler, or an unknown name. */
const arbOtherName = fc
  .oneof(
    fc.constantFrom(
      "routeName",
      "className",
      "activeStrict",
      "hash",
      "target",
      "style",
      "children",
      "title",
      "aria-label",
      "data-count",
      "onClick",
      "onFocus",
      "onMouseEnter",
      "onMouseOver",
      "onSelect",
    ),
    fc.stringMatching(/^(?:data-)?[a-z]{1,8}$/),
  )
  .filter((name) => !CONTENT_PROPS.has(name));

const arbName = fc.oneof(arbOtherName, fc.constantFrom(...CONTENT_PROPS));

const arbLinkProps: fc.Arbitrary<Props> = fc
  .tuple(
    fc.dictionary(arbOtherName, arbExtendedPrimitive, { maxKeys: 5 }),
    fc.dictionary(fc.constantFrom(...CONTENT_PROPS), arbParams),
  )
  .map(([others, contents]) => ({ ...others, ...contents }));

/** A new object with the same content, its keys in the opposite order. */
const copyOf = (value: unknown): Props =>
  Object.fromEntries(Object.entries(value as Props).toReversed());

/** What the next render of a parent hands over: every object is a new one. */
const nextRender = (props: Props): Props =>
  copyOf(
    Object.fromEntries(
      Object.entries(props).map(([name, value]) => [
        name,
        CONTENT_PROPS.has(name) ? copyOf(value) : value,
      ]),
    ),
  );

const without = (props: Props, names: string[]): Props =>
  Object.fromEntries(
    Object.entries(props).filter(([name]) => !names.includes(name)),
  );

/** The answer of the comparator, which is the same in both directions. */
const areEqual = (a: Props, b: Props): boolean => {
  const answer = areLinkPropsEqual(a, b);

  expect(areLinkPropsEqual(b, a)).toBe(answer);

  return answer;
};

describe("areLinkPropsEqual", () => {
  test.prop([arbLinkProps], { numRuns: NUM_RUNS.thorough })(
    "1. the same values are equal, and so is the same content in new objects of the content props",
    (props) => {
      expect(areEqual(props, nextRender(props))).toBe(true);
    },
  );

  test.prop(
    [arbLinkProps, arbOtherName, arbExtendedPrimitive, arbExtendedPrimitive],
    { numRuns: NUM_RUNS.thorough },
  )(
    "2. another value of any other prop makes them unequal",
    (props, name, before, after) => {
      fc.pre(!Object.is(before, after));

      expect(
        areEqual({ ...props, [name]: before }, { ...props, [name]: after }),
      ).toBe(false);
    },
  );

  test.prop([arbLinkProps, arbName, arbExtendedPrimitive], {
    numRuns: NUM_RUNS.thorough,
  })(
    "3. a prop that comes or goes makes them unequal, whatever its value",
    (props, name, value) => {
      const others = without(props, [name]);

      expect(areEqual(others, { ...others, [name]: value })).toBe(false);
    },
  );

  test.prop([arbLinkProps, arbName, arbName], { numRuns: NUM_RUNS.thorough })(
    "4. one undefined prop in the place of another makes them unequal",
    (props, a, b) => {
      fc.pre(a !== b);

      const others = without(props, [a, b]);

      expect(
        areEqual({ ...others, [a]: undefined }, { ...others, [b]: undefined }),
      ).toBe(false);
    },
  );

  test.prop([arbLinkProps, arbParams, arbExtendedPrimitive], {
    numRuns: NUM_RUNS.thorough,
  })(
    "5. a content prop is compared by what its object holds, one level deep",
    (props, content, value) => {
      const [key = "other"] = Object.keys(content);

      fc.pre(!Object.is(content[key], value));

      for (const name of CONTENT_PROPS) {
        const holding = (object: unknown): Props => ({
          ...props,
          [name]: object,
        });

        expect(areEqual(holding(content), holding({ ...content }))).toBe(true);
        expect(
          areEqual(holding(content), holding({ ...content, [key]: value })),
        ).toBe(false);
        expect(areEqual(holding(content), holding(undefined))).toBe(false);
        expect(
          areEqual(
            holding({ nested: content }),
            holding({ nested: { ...content } }),
          ),
        ).toBe(false);
      }
    },
  );

  test.prop([arbLinkProps, arbOtherName, arbParams], {
    numRuns: NUM_RUNS.thorough,
  })(
    "6. an object in any other prop is equal to itself alone",
    (props, name, content) => {
      const holding = (object: Props): Props => ({ ...props, [name]: object });

      expect(areEqual(holding(content), holding(content))).toBe(true);
      expect(areEqual(holding(content), holding({ ...content }))).toBe(false);
    },
  );
});

describe("the <a> of a <Link>", () => {
  const router = createRouter([
    { name: "home", path: "/" },
    { name: "about", path: "/about" },
  ]);

  let ran: string[] = [];

  /** One function for each value of `runs`: the same value, the same handler. */
  const handlers = {
    first: () => {
      ran.push("first");
    },
    second: () => {
      ran.push("second");
    },
  };

  /** Attributes, the `onMouseOver` that `runs` names, and the html inside. */
  const model = {
    title: fc.constantFrom("1 unread", "2 unread", undefined),
    rel: fc.constantFrom("author", "help"),
    tabIndex: fc.constantFrom(0, -1),
    target: fc.constantFrom("_self", "_blank"),
    className: fc.constantFrom("nav", "nav wide"),
    "aria-label": fc.constantFrom("Inbox", "Inbox, empty"),
    "aria-disabled": fc.boolean(),
    "data-count": fc.constantFrom(0, 5),
    runs: fc.constantFrom("first", "second"),
    html: fc.constantFrom("<b>Inbox</b>", "<i>Inbox</i>"),
  };
  const arbAnchor = fc.record(model, { requiredKeys: [] });

  type Anchor = Props & { runs?: keyof typeof handlers; html?: string };

  /** A link, and the same `<a>` that the page writes itself. */
  const page = ({ runs, html, ...attributes }: Anchor): ComponentChild => {
    const props = {
      ...attributes,
      ...(runs !== undefined && { onMouseOver: handlers[runs] }),
      ...(html !== undefined && { dangerouslySetInnerHTML: { __html: html } }),
    };

    return createElement(RouterProvider, {
      router,
      children: createElement(
        Fragment,
        null,
        createElement(Link, { routeName: "about", ...props }),
        createElement("a", { href: "/about", ...props }),
      ),
    });
  };

  const whatItIs = (
    anchor: HTMLAnchorElement,
  ): { ran: string[]; html: string; attributes: Props } => {
    ran = [];
    fireEvent.mouseOver(anchor);

    return {
      ran,
      html: anchor.innerHTML,
      attributes: Object.fromEntries(
        [...anchor.attributes].map(({ name, value }) => [name, value]),
      ),
    };
  };

  afterEach(() => {
    cleanup();
  });

  test.prop(
    [
      arbAnchor,
      arbAnchor,
      fc.subarray(Object.keys(model), { minLength: 1, maxLength: 2 }),
    ],
    { numRuns: NUM_RUNS.thorough },
  )(
    "7. it is the <a> that the page would write itself, after a re-render too",
    (first, other, changed) => {
      // The last render differs from the first in one prop or two.
      const kept = Object.keys(model).filter((name) => !changed.includes(name));
      const last: Anchor = {
        ...without(first, changed),
        ...without(other, kept),
      };

      // A copy, because `fc.record` also makes objects with no prototype.
      fc.pre(!isDeepStrictEqual({ ...first }, last));

      const { container, rerender, unmount } = render(page(first));
      const [link, anchor] = container.querySelectorAll("a");

      for (const props of [first, last]) {
        rerender(page(props));

        const expected = whatItIs(anchor);

        // Control: the `<a>` is what these props say.
        expect(expected).toStrictEqual({
          ran: "runs" in props ? [props.runs] : [],
          html: props.html ?? "",
          attributes: expect.objectContaining({
            href: "/about",
            ...("rel" in props && { rel: props.rel }),
          }),
        });
        expect(whatItIs(link)).toStrictEqual(expected);
      }

      unmount();
    },
  );
});
