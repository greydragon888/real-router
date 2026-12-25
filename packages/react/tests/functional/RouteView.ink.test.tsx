// `RouteView` and the enter/exit hooks of `/ink` in an ink tree (#3101). The logic they
// share with the main entry is held by the DOM suites; these cells hold what a terminal
// adds: what a hidden page prints, which keys it hears and where the focus goes.

import { createRouter } from "@real-router/core";
import { memoryPluginFactory } from "@real-router/memory-plugin";
import { Box, Text, useFocusManager, useInput } from "ink";
import { cleanup, render } from "ink-testing-library";
import { lazy, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  InkLink,
  InkRouterProvider,
  RouteView,
  useRouteEnter,
  useRouteExit,
} from "@real-router/react/ink";

import type { Router } from "@real-router/core";
import type { FC, ReactElement } from "react";

const TAB = "\t";
const WAIT_OPTS = { timeout: 5000, interval: 10 } as const;

const PEOPLE: Record<string, string> = { b: "Bob", c: "Carol" };

/** A page with state: a key selects a person. */
const Users: FC = () => {
  const [selected, setSelected] = useState("Alice");

  useInput((input) => {
    setSelected(PEOPLE[input] ?? selected);
  });

  return <Text>selected {selected}</Text>;
};

/** A page that shows the last key it heard. */
const About: FC = () => {
  const [heard, setHeard] = useState("nothing");

  useInput(setHeard);

  return <Text>about heard {heard}</Text>;
};

/** A page that takes the focus to its link each time the router enters it. */
const Links: FC = () => {
  const { focus } = useFocusManager();

  useRouteEnter(() => {
    focus("page");
  });

  return (
    <InkLink id="page" routeName="about">
      Page
    </InkLink>
  );
};

/** A kept page of links between two links of the layout; the first line names the focus. */
const Layout: FC = () => {
  const { activeId } = useFocusManager();

  return (
    <Box flexDirection="column">
      <Text>focus {activeId ?? "nowhere"}</Text>
      <InkLink id="menu" routeName="users">
        Menu
      </InkLink>
      <RouteView nodeName="">
        <RouteView.Match segment="users" keepAlive>
          <Links />
        </RouteView.Match>
      </RouteView>
      <InkLink id="footer" routeName="home">
        Footer
      </InkLink>
    </Box>
  );
};

const Visits: FC<{ readonly log: string[] }> = ({ log }) => {
  useRouteEnter(({ route, previousRoute }) => {
    log.push(`enter ${previousRoute.name} → ${route.name}`);
  });
  useRouteExit(({ route, nextRoute }) => {
    log.push(`exit ${route.name} → ${nextRoute.name}`);
  });

  return <Text>visits {log.length}</Text>;
};

describe("RouteView in an ink tree", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "users",
          path: "/users",
          children: [{ name: "view", path: "/:id" }],
        },
        { name: "about", path: "/about" },
      ],
      { defaultRoute: "home", allowNotFound: true },
    );
    router.usePlugin(memoryPluginFactory());
    await router.start("/");
  });

  afterEach(() => {
    cleanup();
    router.stop();
  });

  const mount = (tree: ReactElement) => {
    const { frames, lastFrame, stdin } = render(
      <InkRouterProvider router={router}>{tree}</InkRouterProvider>,
    );

    return {
      frames,
      lastFrame,
      /** Presses `key` until the screen shows `text`: a listener registers after the frame. */
      press: (key: string, text: string): Promise<void> =>
        vi.waitFor(() => {
          stdin.write(key);

          expect(lastFrame()).toBe(text);
        }, WAIT_OPTS),
      /** Presses Tab once and answers the link that takes the focus. */
      tab: async (): Promise<string | undefined> => {
        const focused = () => /focus (\w+)/.exec(lastFrame() ?? "")?.[1];
        const before = focused();

        stdin.write(TAB);

        await expect.poll(focused, WAIT_OPTS).not.toBe(before);

        return focused();
      },
    };
  };

  it("prints the Match, the Self or the NotFound of the current route alone", async () => {
    const { lastFrame } = mount(
      <RouteView nodeName="">
        <RouteView.Match segment="users">
          <RouteView nodeName="users">
            <RouteView.Self>
              <Text>every user</Text>
            </RouteView.Self>
            <RouteView.Match segment="view">
              <Text>one user</Text>
            </RouteView.Match>
          </RouteView>
        </RouteView.Match>
        <RouteView.NotFound>
          <Text>no such page</Text>
        </RouteView.NotFound>
      </RouteView>,
    );

    await router.navigate("users");

    await expect.poll(lastFrame, WAIT_OPTS).toBe("every user");

    await router.navigate("users.view", { id: "1" });

    await expect.poll(lastFrame, WAIT_OPTS).toBe("one user");

    router.navigateToNotFound("/nope");

    await expect.poll(lastFrame, WAIT_OPTS).toBe("no such page");
  });

  it.each([
    { page: "a kept page", keepAlive: true, returned: "selected Bob" },
    {
      page: "a page without keepAlive",
      keepAlive: false,
      returned: "selected Alice",
    },
  ])(
    "$page, left and entered again, shows '$returned'",
    async ({ keepAlive, returned }) => {
      const { lastFrame, press } = mount(
        <RouteView nodeName="">
          <RouteView.Match segment="users" keepAlive={keepAlive}>
            <Users />
          </RouteView.Match>
          <RouteView.Match segment="about">
            <About />
          </RouteView.Match>
        </RouteView>,
      );

      await router.navigate("users");
      await press("b", "selected Bob");

      await router.navigate("about");
      // The whole screen: a hidden page prints nothing. Nor does it hear `c`,
      // which would select Carol.
      await press("c", "about heard c");

      await router.navigate("users");

      await expect.poll(lastFrame, WAIT_OPTS).toBe(returned);
    },
  );

  it("a link of a hidden page is no Tab stop", async () => {
    const { lastFrame, tab } = mount(<Layout />);

    await router.navigate("users");

    await expect
      .poll(lastFrame, WAIT_OPTS)
      .toBe("focus page\nMenu\nPage\nFooter");

    await router.navigate("about");

    await expect.poll(lastFrame, WAIT_OPTS).toBe("focus nowhere\nMenu\nFooter");

    expect(new Set([await tab(), await tab(), await tab()])).toStrictEqual(
      new Set(["menu", "footer"]),
    );
  });

  it("the focus leaves with a page, and its useRouteEnter gives it back", async () => {
    const { lastFrame } = mount(<Layout />);

    await router.navigate("users");

    await expect
      .poll(lastFrame, WAIT_OPTS)
      .toBe("focus page\nMenu\nPage\nFooter");

    await router.navigate("about");

    await expect.poll(lastFrame, WAIT_OPTS).toBe("focus nowhere\nMenu\nFooter");

    await router.navigate("users");

    await expect
      .poll(lastFrame, WAIT_OPTS)
      .toBe("focus page\nMenu\nPage\nFooter");
  });

  // The floor of the `ink` peer range: ink 7 prints such an element after the return.
  it("an element a kept page hides with display='none' stays hidden on return", async () => {
    const { lastFrame } = mount(
      <RouteView nodeName="">
        <RouteView.Match segment="users" keepAlive>
          <Box display="none">
            <Text>hidden</Text>
          </Box>
          <Text>shown</Text>
        </RouteView.Match>
        <RouteView.Match segment="about">
          <Text>about</Text>
        </RouteView.Match>
      </RouteView>,
    );

    await router.navigate("users");

    await expect.poll(lastFrame, WAIT_OPTS).toBe("shown");

    await router.navigate("about");

    await expect.poll(lastFrame, WAIT_OPTS).toBe("about");

    await router.navigate("users");

    await expect.poll(lastFrame, WAIT_OPTS).toBe("shown");
  });

  it("prints the fallback until a lazy page loads", async () => {
    const Lazy = lazy(() =>
      Promise.resolve({ default: () => <Text>loaded</Text> }),
    );
    const { frames, lastFrame } = mount(
      <RouteView nodeName="">
        <RouteView.Match segment="users" fallback={<Text>loading</Text>}>
          <Lazy />
        </RouteView.Match>
      </RouteView>,
    );

    await router.navigate("users");

    await expect.poll(lastFrame, WAIT_OPTS).toBe("loaded");

    expect(frames).toContain("loading");
  });

  it.each([{ keepAlive: true }, { keepAlive: false }])(
    "keepAlive=$keepAlive: useRouteEnter and useRouteExit run once per visit",
    async ({ keepAlive }) => {
      const log: string[] = [];

      mount(
        <RouteView nodeName="">
          <RouteView.Match segment="users" keepAlive={keepAlive}>
            <Visits log={log} />
          </RouteView.Match>
        </RouteView>,
      );

      const visit = ["enter home → users", "exit users → about"];

      await router.navigate("users");

      await expect.poll(() => log, WAIT_OPTS).toStrictEqual(visit.slice(0, 1));

      await router.navigate("about");
      await router.navigate("home");

      expect(log).toStrictEqual(visit);

      await router.navigate("users");

      await expect
        .poll(() => log, WAIT_OPTS)
        .toStrictEqual([...visit, visit[0]]);
    },
  );
});
