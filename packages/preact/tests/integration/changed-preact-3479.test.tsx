import { createRouter, getNavigator } from "@real-router/core";
import { act, render, screen } from "@testing-library/preact";
import { Component } from "preact";
import { describe, expect, it, vi } from "vitest";

import { useRoute } from "@real-router/preact";

import { RouteContext } from "../../src/context";
import { mendSuspense } from "../../src/mendSuspense";
import { RouteReaders } from "../../src/RouteReaders";

import type { State } from "@real-router/core";
import type { ComponentChildren, ComponentProps } from "preact";
import type { Suspense } from "preact/compat";

type Providers = NonNullable<Parameters<typeof RouteReaders>[1]>;
type Provider = NonNullable<Providers[string]>;

// The adapter leans on what Preact does not document. A release that changes it takes
// the mending away, and nothing else.
describe("RouteReaders on a Preact that has changed (#3479)", () => {
  it.each<[string, (id: string, provider: Provider) => Providers | undefined]>([
    ["hands a component no providers", () => undefined],
    [
      "names a context in another way",
      (_id, provider) => ({ route: provider }),
    ],
    ["tells the readers of a context in another way", (id) => ({ [id]: {} })],
  ])("shows the next page when it %s", async (_what, change) => {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ]);
    const navigator = getNavigator(router);
    let changed: [Providers | undefined] | undefined;

    const Changed = (
      props: ComponentProps<typeof RouteReaders>,
      providers: Record<string, Provider>,
    ): ComponentChildren => {
      const [[id, provider]] = Object.entries(providers);

      changed ??= [change(id, provider)];

      return RouteReaders(props, changed[0]);
    };
    const Page = (): ComponentChildren => <p>{useRoute().route.name}</p>;
    const page = <Page />;

    const app = (route: State): ComponentChildren => {
      const value = { navigator, route, previousRoute: undefined };

      return (
        <RouteContext.Provider value={value}>
          <Changed value={value}>{page}</Changed>
        </RouteContext.Provider>
      );
    };

    const { rerender } = render(app(await router.start("/")));

    expect(screen.getByText("home")).toBeInTheDocument();

    const about = await router.navigate("about");

    await act(() => {
      rerender(app(about));
    });

    expect(screen.getByText("about")).toBeInTheDocument();

    router.stop();
  });
});

describe("mendSuspense() on a Preact that has changed (#3479)", () => {
  const promise = new Promise<never>(() => {});

  /**
   * Has the component of the place wait under a boundary that mendSuspense() has
   * mended. Returns what the boundary keeps, for Preact to wake it.
   */
  function wait(place: { __c?: object }, shape: object = {}): unknown[] {
    const waiting: unknown[] = [];
    const childDidSuspend = vi.fn(
      (_promise: unknown, { __c }: typeof place) => {
        waiting.push(__c);
      },
    );
    const others = [place.__c, childDidSuspend];
    const boundary = {
      others,
      waiting,
      ...shape,
      __c: childDidSuspend,
    };

    mendSuspense({ prototype: boundary });
    boundary.__c(promise, place);

    expect(childDidSuspend).toHaveBeenCalledExactlyOnceWith(promise, place);
    expect(childDidSuspend.mock.contexts[0]).toBe(boundary);
    expect(others).toStrictEqual([place.__c, childDidSuspend]);

    return waiting;
  }

  it("draws a component into the element that it has waited in when it keeps that of a boundary in another way", () => {
    const aside = document.createElement("aside");
    const forceUpdate = vi.fn();
    // Every mark that it can have. That of a queued component is 8.
    const component = { __g: 15, __P: aside, forceUpdate };
    const [entry] = wait({ __c: component }) as [typeof component];

    // As Preact does once the data have come.
    entry.__P = document.createElement("main");
    entry.forceUpdate();

    expect(component).toStrictEqual({ __g: 7, __P: aside, forceUpdate });
    expect(forceUpdate).toHaveBeenCalledExactlyOnceWith();
    expect(forceUpdate.mock.contexts[0]).toBe(component);
  });

  it.each<[string, { __c?: object }, object?]>([
    ["keeps the component of a place in another way", {}],
    ["keeps the element of a component in another way", { __c: {} }],
    [
      "keeps those that wait in another way",
      { __c: { __P: document.body } },
      { waiting: new Set() },
    ],
  ])("leaves a component to Preact when it %s", (_what, place, shape) => {
    const component = { ...place.__c };
    const [entry] = wait(place, shape);

    expect(entry).toBe(place.__c);
    expect({ ...place.__c }).toStrictEqual(component);
  });

  it.each<[string, unknown]>([
    [
      "an arrow function",
      ({ children }: ComponentProps<typeof Suspense>) => children,
    ],
    [
      "a class",
      class extends Component {
        render(): ComponentChildren {
          return "loading";
        }
      },
    ],
  ])("leaves the <Suspense> of a test as it is: %s", (_what, stub) => {
    const { prototype } = stub as { prototype?: object };

    mendSuspense(stub as typeof Suspense);

    expect({ ...prototype }).toStrictEqual({});
  });
});
