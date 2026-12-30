import { createRouter } from "@real-router/core";
import { hydrate, options, render } from "preact";
import { lazy } from "preact/compat";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, RouteView, useRoute } from "@real-router/preact";

import type { Router } from "@real-router/core";
import type { ComponentChildren } from "preact";

interface Data {
  /** Throws a promise until the data has come, as `use()` does. */
  read: () => void;
  arrive: () => void;
}

function pending(): Data {
  let resolve!: () => void;
  let ready = false;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return {
    read: () => {
      if (!ready) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- Suspense
        throw promise;
      }
    },
    arrive: () => {
      ready = true;
      resolve();
    },
  };
}

function useTitle(title: string): void {
  useEffect(() => {
    document.title = title;

    return () => {
      document.title = "Shop";
    };
  }, [title]);
}

// Scenes of an ordinary application that depend on Preact alone. Preact 11.3.0,
// the start of the peer range, is the first release that gets all of them right.
// Nothing here goes through `act`: it runs the effects at once and hides some.
describe("a page that the user has left is gone (#3476)", () => {
  let router: Router;
  let container: HTMLDivElement;
  /** What the render queue of Preact has thrown. */
  let thrown: unknown[];

  beforeEach(() => {
    vi.useFakeTimers();
    thrown = [];
    options.debounceRendering = (flush) => {
      queueMicrotask(() => {
        try {
          flush();
        } catch (error) {
          thrown.push(error);
        }
      });
    };
    router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      {
        name: "user",
        path: "/user/:id",
        children: [
          { name: "posts", path: "/posts" },
          { name: "likes", path: "/likes" },
        ],
      },
    ]);
    container = document.createElement("div");
    document.body.append(container);
  });

  afterEach(() => {
    render(null, container);
    container.remove();
    router.stop();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    delete options.debounceRendering;
  });

  /** Past the paint, and the effects that Preact leaves until after it. */
  const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(50);

  /** Opens the application at `path`, over what the server has drawn there. */
  async function open(
    path: string,
    pages: ComponentChildren,
    drawn?: string,
  ): Promise<void> {
    const app = <RouterProvider router={router}>{pages}</RouterProvider>;

    await router.start(path);

    if (drawn === undefined) {
      render(app, container);
    } else {
      container.innerHTML = drawn;
      hydrate(app, container);
    }

    await settle();
  }

  async function go(name: string, params?: { id: string }): Promise<string> {
    await router.navigate(name, params);
    await settle();

    return container.innerHTML;
  }

  it("does not come back with the data it was waiting for", async () => {
    const data = pending();

    const User = (): ComponentChildren => {
      const { route } = useRoute<{ id: string }>();

      if (route.params.id === "2") {
        data.read();
      }

      return <p>user {route.params.id}</p>;
    };

    await open(
      "/user/1",
      <RouteView nodeName="">
        <RouteView.Match segment="user" fallback={<i>wait</i>}>
          <User />
        </RouteView.Match>
        <RouteView.Match segment="home">
          <p>home</p>
        </RouteView.Match>
        <RouteView.Match segment="about">
          <p>about</p>
        </RouteView.Match>
      </RouteView>,
    );

    await expect(go("user", { id: "2" })).resolves.toBe("<i>wait</i>");

    await go("home");
    data.arrive();
    await settle();

    expect(container.innerHTML).toBe("<p>home</p>");
    await expect(go("about")).resolves.toBe("<p>about</p>");
    expect(thrown).toStrictEqual([]);
  });

  it("gives way to the next one, though it has thrown", async () => {
    const error = new Error("no such user");

    const User = (): ComponentChildren => {
      throw error;
    };

    await open(
      "/",
      <RouteView nodeName="">
        <RouteView.Match segment="user">
          <User />
        </RouteView.Match>
        <RouteView.Match segment="home">
          <p>home</p>
        </RouteView.Match>
        <RouteView.Match segment="about">
          <p>about</p>
        </RouteView.Match>
      </RouteView>,
    );
    await go("user", { id: "1" });

    expect(thrown).toStrictEqual([error]);
    await expect(go("about")).resolves.toBe("<p>about</p>");
    await expect(go("home")).resolves.toBe("<p>home</p>");
  });

  it("opens again, though it was left before its code had come to a page of the server", async () => {
    let load!: (module: { default: () => ComponentChildren }) => void;
    const About = lazy(
      () =>
        new Promise<{ default: () => ComponentChildren }>((resolve) => {
          load = resolve;
        }),
    );

    await open(
      "/about",
      <RouteView nodeName="">
        <RouteView.Match segment="about" fallback={<i>wait</i>}>
          <About />
        </RouteView.Match>
        <RouteView.Match segment="home">
          <p>home</p>
        </RouteView.Match>
      </RouteView>,
      "<p>about</p>",
    );

    await expect(go("home")).resolves.toBe("<p>home</p>");

    load({ default: () => <p>about</p> });
    await settle();

    await expect(go("about")).resolves.toBe("<p>about</p>");
    expect(thrown).toStrictEqual([]);
  });

  it("does not undo what the next one has set", async () => {
    const Home = (): ComponentChildren => {
      useTitle("Home");

      return <p>home</p>;
    };

    // Measures itself before the paint, so Preact draws it a second time there.
    const About = (): ComponentChildren => {
      const ref = useRef<HTMLParagraphElement>(null);
      const [height, setHeight] = useState<number>();

      useTitle("About");
      useLayoutEffect(() => {
        setHeight(ref.current?.offsetHeight);
      }, []);

      return <p ref={ref}>about {height}</p>;
    };

    await open(
      "/",
      <RouteView nodeName="">
        <RouteView.Match segment="home">
          <Home />
        </RouteView.Match>
        <RouteView.Match segment="about">
          <About />
        </RouteView.Match>
      </RouteView>,
    );

    expect(document.title).toBe("Home");

    await go("about");

    expect(document.title).toBe("About");
  });

  it("does not stop the part beside it, which hydrates as well", async () => {
    const posts = pending();
    const friends = pending();

    const Posts = (): ComponentChildren => {
      posts.read();

      return <i>posts</i>;
    };

    const Friends = (): ComponentChildren => {
      friends.read();

      return <b>friends</b>;
    };

    await open(
      "/user/1/posts",
      <RouteView nodeName="">
        <RouteView.Match segment="user" fallback={<i>wait</i>}>
          <RouteView nodeName="user">
            <RouteView.Match segment="posts">
              <Posts />
            </RouteView.Match>
            <RouteView.Match segment="likes">
              <i>likes</i>
            </RouteView.Match>
          </RouteView>
          <Friends />
        </RouteView.Match>
        <RouteView.Match segment="home">
          <p>home</p>
        </RouteView.Match>
      </RouteView>,
      "<i>posts</i><b>friends</b>",
    );
    await go("user.likes", { id: "1" });
    friends.arrive();
    await settle();
    posts.arrive();
    await settle();

    expect(container.innerHTML).toBe("<i>likes</i><b>friends</b>");
    expect(thrown).toStrictEqual([]);
    await expect(go("home")).resolves.toBe("<p>home</p>");
  });
});
