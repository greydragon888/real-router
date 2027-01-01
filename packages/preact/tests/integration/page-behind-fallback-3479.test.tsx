import { createRouter } from "@real-router/core";
import { render } from "preact";
import { Suspense } from "preact/compat";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, useRoute } from "@real-router/preact";

import type { Router } from "@real-router/core";
import type { ComponentChildren } from "preact";

const never = new Promise<never>(() => {});

/** A tab whose data does not come. It reads the route, too. */
function Slow(): never {
  useRoute();

  // eslint-disable-next-line @typescript-eslint/only-throw-error -- Suspense
  throw never;
}

// Preact keeps a page that it hides behind a fallback, but cleans up its effects.
// Nothing here goes through `act`: it runs the effects at once.
describe("useRoute() on a page behind its fallback (#3479)", () => {
  let router: Router;
  let container: HTMLDivElement;
  let draws: string[];

  /** Waits on the routes whose name begins with `slow`. */
  function Page(): ComponentChildren {
    const { name } = useRoute().route;

    draws.push(name);

    return (
      <section>
        {name.startsWith("slow") && <Slow key={name} />}
        {name}
      </section>
    );
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    draws = [];
    router = createRouter([
      { name: "home", path: "/" },
      { name: "slow", path: "/slow" },
      { name: "slower", path: "/slower" },
      { name: "quick", path: "/quick" },
    ]);
    await router.start("/");
    container = document.createElement("div");
    document.body.append(container);
    await drawApp();
  });

  afterEach(() => {
    render(null, container);
    container.remove();
    router.stop();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  /** Past the paint, and the effects that Preact leaves until after it. */
  const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(50);

  async function drawApp(): Promise<void> {
    render(
      <RouterProvider router={router}>
        <Suspense fallback="loading">
          <Page />
        </Suspense>
      </RouterProvider>,
      container,
    );
    await settle();
  }

  async function go(name: string): Promise<void> {
    await router.navigate(name);
    await settle();
  }

  it("shows the tab that the user goes on to, though the slow one has not come", async () => {
    await go("slow");
    await go("slower");

    expect(container.textContent).toBe("loading");

    await go("quick");

    expect(container.textContent).toBe("quick");

    await go("home");

    expect(container.textContent).toBe("home");
  });

  it("draws nothing behind the fallback while the route is the same", async () => {
    await go("slow");
    await go("slower");
    draws = [];
    await drawApp();

    expect(container.textContent).toBe("loading");
    expect(draws).toStrictEqual([]);
  });
});
