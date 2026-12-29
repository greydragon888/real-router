import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { render, screen } from "@testing-library/svelte";
import { userEvent } from "@testing-library/user-event";
import { flushSync, tick } from "svelte";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { createTestRouterWithADefaultRouter } from "../helpers";
import Counter from "../helpers/Counter.svelte";
import LayoutEffectApp from "../helpers/LayoutEffectApp.svelte";
import RouteViewBasicTest from "../helpers/RouteViewBasicTest.svelte";
import RouteViewBoundaryTest from "../helpers/RouteViewBoundaryTest.svelte";
import RouteViewLayoutsTest from "../helpers/RouteViewLayoutsTest.svelte";
import RouteViewNeighboursTest from "../helpers/RouteViewNeighboursTest.svelte";
import RouteViewNestedTest from "../helpers/RouteViewNestedTest.svelte";
import RouteViewNoNotFoundTest from "../helpers/RouteViewNoNotFoundTest.svelte";
import RouteViewOneSnippetTest from "../helpers/RouteViewOneSnippetTest.svelte";
import RouteViewPagesTest from "../helpers/RouteViewPagesTest.svelte";
import RouteViewSectionTest from "../helpers/RouteViewSectionTest.svelte";
import RouteViewSelfTest from "../helpers/RouteViewSelfTest.svelte";
import RouteViewSlotsTest from "../helpers/RouteViewSlotsTest.svelte";
import RouteViewSubtreeTest from "../helpers/RouteViewSubtreeTest.svelte";
import RouteViewSwapTest from "../helpers/RouteViewSwapTest.svelte";
import RouteViewTransitionsTest from "../helpers/RouteViewTransitionsTest.svelte";
import StepsTest from "../helpers/StepsTest.svelte";

import type { Router } from "@real-router/core";
import type { Component } from "svelte";

describe("RouteView", () => {
  let router: Router;

  beforeEach(() => {
    router = createTestRouterWithADefaultRouter();
  });

  afterEach(() => {
    router.stop();
  });

  describe("State", () => {
    it("should render nothing if route is undefined (router not started)", () => {
      render(RouteViewBasicTest, { props: { router } });

      expect(screen.queryByTestId("test")).toBeNull();
      expect(screen.queryByTestId("home")).toBeNull();
      expect(screen.queryByTestId("not-found")).toBeNull();
    });
  });

  describe("Snippet Rendering", () => {
    it("should render matching snippet when router is started", async () => {
      await router.start("/");

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("test")).toHaveTextContent("Test Page");
    });

    it("should render different snippet when route changes", async () => {
      await router.start("/");

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("test")).toHaveTextContent("Test Page");

      await router.navigate("users.list");
      flushSync();

      expect(screen.queryByTestId("test")).toBeNull();
      expect(screen.getByTestId("users")).toHaveTextContent("Users Page");
    });

    it("should render notFound snippet for unknown route", async () => {
      await router.start("/nonexistent-path-xyz");

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("not-found")).toHaveTextContent("Not Found");
    });

    it("should render notFound snippet at the URL of the page that calls navigateToNotFound()", async () => {
      await router.start("/users/list");

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("users")).toBeInTheDocument();

      router.navigateToNotFound();
      flushSync();

      expect(router.getState()?.path).toBe("/users/list");
      expect(screen.queryByTestId("users")).toBeNull();
      expect(screen.getByTestId("not-found")).toHaveTextContent("Not Found");
    });

    // The node of such a view is the 404's own, and no segment is under that one.
    it.each([
      { at: "the page's own URL", path: undefined },
      { at: "an unknown URL", path: "/nowhere" },
    ])(
      "should render notFound at $at in a view keyed by the section it shows",
      async ({ path }) => {
        await router.start("/users/list");

        render(RouteViewSectionTest, { props: { router } });

        expect(screen.getByTestId("list")).toBeInTheDocument();

        router.navigateToNotFound(path);
        flushSync();

        expect(screen.queryByTestId("list")).toBeNull();
        expect(screen.getByTestId("not-found")).toBeInTheDocument();
      },
    );

    // The 404 is the node of such a view, so its self could fire there as well.
    it.each([
      { markers: ["self", "notFound"], shows: "Not Found" },
      { markers: ["self"], shows: "Index" },
    ])(
      "should render '$shows' on a 404 in a view keyed by the section it shows and given $markers",
      async ({ markers, shows }) => {
        await router.start("/users");

        const { container } = render(RouteViewSectionTest, {
          props: { router, markers },
        });

        expect(container.textContent.trim()).toBe("Index");

        router.navigateToNotFound("/nowhere");
        flushSync();

        expect(container.textContent.trim()).toBe(shows);

        await router.navigate("users");
        flushSync();

        expect(container.textContent.trim()).toBe("Index");
      },
    );

    it("should render nothing when no snippet matches and no notFound", async () => {
      await router.start("/nonexistent-path-xyz");

      render(RouteViewNoNotFoundTest, { props: { router } });

      expect(screen.queryByTestId("home")).toBeNull();
      expect(document.body.textContent.trim()).toBe("");
    });
  });

  describe("Nested RouteView", () => {
    it("should match sub-segments with nodeName", async () => {
      await router.start("/users/list");

      render(RouteViewNestedTest, { props: { router } });

      expect(screen.getByTestId("users-list")).toHaveTextContent("Users List");
    });

    it("should switch between sub-segments", async () => {
      await router.start("/users/list");

      render(RouteViewNestedTest, { props: { router } });

      expect(screen.getByTestId("users-list")).toHaveTextContent("Users List");

      await router.navigate("users.view", { id: "42" });
      flushSync();

      expect(screen.queryByTestId("users-list")).toBeNull();
      expect(screen.getByTestId("users-view")).toHaveTextContent("User View");
    });

    it("should render nothing when parent route is not active", async () => {
      await router.start("/home");

      render(RouteViewNestedTest, { props: { router } });

      expect(screen.queryByTestId("users-list")).toBeNull();
      expect(screen.queryByTestId("users-view")).toBeNull();
    });
  });

  describe("Self snippet", () => {
    it("renders self snippet when active route name === nodeName", async () => {
      await router.start("/users");

      render(RouteViewSelfTest, { props: { router } });

      expect(screen.getByTestId("users-self")).toHaveTextContent("UsersList");
      expect(screen.queryByTestId("users-view")).toBeNull();
    });

    it("does not render self when a descendant snippet matches", async () => {
      await router.start("/users/42");

      render(RouteViewSelfTest, { props: { router } });

      expect(screen.getByTestId("users-view")).toHaveTextContent("User View");
      expect(screen.queryByTestId("users-self")).toBeNull();
    });

    it("does not render self when route is unrelated to nodeName", async () => {
      await router.start("/home");

      render(RouteViewSelfTest, { props: { router } });

      expect(screen.queryByTestId("users-self")).toBeNull();
      expect(screen.queryByTestId("users-view")).toBeNull();
    });
  });

  it("one snippet for self and for two segments keeps its page between them", async () => {
    const moments: string[] = [];

    await router.start("/users");
    render(RouteViewOneSnippetTest, {
      props: {
        router,
        at: (moment: string) => {
          moments.push(moment);
        },
      },
    });

    for (const name of ["users.list", "users.view", "users"]) {
      await router.navigate(name, { id: "1" });
      flushSync();

      expect(document.body.textContent.trim()).toBe("[users]");
    }

    expect(moments).toStrictEqual(["script of users", "onMount of users"]);
  });

  // RouteView hands the walk its segment snippets alone: `nodeName`, `self`
  // and `notFound` are named props, so neither reserved snippet is a segment,
  // whatever the routes are called.
  describe("Segment matching", () => {
    it("matches a snippet at a segment boundary, not a route name that only starts with it", async () => {
      getRoutesApi(router).add([{ name: "user", path: "/user" }]);
      await router.start("/users/list");

      render(RouteViewBoundaryTest, { props: { router } });

      expect(screen.queryByTestId("user")).toBeNull();
      expect(screen.getByTestId("users")).toHaveTextContent("Users Page");
    });

    it("CONTROL — the snippet named like the route renders", async () => {
      getRoutesApi(router).add([{ name: "user", path: "/user" }]);
      await router.start("/user");

      render(RouteViewBoundaryTest, { props: { router } });

      expect(screen.getByTestId("user")).toHaveTextContent("User Page");
      expect(screen.queryByTestId("users")).toBeNull();
    });

    it("a route named notFound, or under it, does not render the notFound snippet", async () => {
      getRoutesApi(router).add([
        {
          name: "notFound",
          path: "/not-found",
          children: [{ name: "detail", path: "/detail" }],
        },
      ]);
      await router.start("/home");
      await router.navigate("notFound");

      render(RouteViewBasicTest, { props: { router } });

      const rendered = [document.body.textContent.trim()];

      await router.navigate("notFound.detail");
      flushSync();
      rendered.push(document.body.textContent.trim());

      expect(rendered).toStrictEqual(["", ""]);
    });

    it("a child route named self renders neither the self snippet nor a segment", async () => {
      getRoutesApi(router).add([{ name: "self", path: "/self" }], {
        parent: "users",
      });
      await router.start("/home");
      await router.navigate("users.self");

      render(RouteViewSelfTest, { props: { router } });

      expect(router.getState()?.name).toBe("users.self");
      expect(document.body.textContent.trim()).toBe("");
    });

    it.each([
      { slots: [] },
      { slots: ["self"] },
      { slots: ["notFound"] },
      { slots: ["self", "notFound"] },
    ])(
      "a child route that no snippet names leaves the view empty, given $slots",
      async ({ slots }) => {
        await router.start("/users/list");

        render(RouteViewSlotsTest, { props: { router, slots } });

        const rendered = [document.body.textContent.trim()];

        await router.navigate("users.view", { id: "42" });
        flushSync();
        rendered.push(document.body.textContent.trim());

        expect(rendered).toStrictEqual(["", "User View"]);
      },
    );
  });

  // A page may send the visitor on before Svelte has done showing it, and the
  // page after it may do the same (#2946).
  describe("pages that send the visitor on", () => {
    /** More microtasks than any of these cells is to ask for: a view without an end stops here. */
    const NO_END = 20_000;

    let thrown: string[];

    const shows = (): string => document.body.textContent.replaceAll(/\s/g, "");

    /** Every redirect may take a few microtasks of its own. */
    const rest = async (): Promise<void> => {
      await new Promise((resolve) => {
        setTimeout(resolve);
      });
    };

    beforeEach(() => {
      thrown = [];

      // What is thrown in a microtask, for the host to hear. The runner would
      // take it for a failure, as that of an application does.
      vi.spyOn(globalThis, "queueMicrotask").mockImplementation(
        (callback: VoidFunction) => {
          if (vi.mocked(queueMicrotask).mock.calls.length > NO_END) {
            return;
          }

          void Promise.resolve().then(() => {
            try {
              callback();
            } catch (error) {
              thrown.push((error as Error).message);
            }
          });
        },
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    interface Way {
      what: string;
      opened: string;
      links: string[];
      /** The moment of a page, and the route it sends the visitor to. */
      sends: [moment: string, to: string][];
      bar: boolean;
      shown: string;
    }

    it.each<Way>([
      {
        what: "a section out of itself, and the next page back into it",
        opened: "/home",
        links: ["users"],
        sends: [
          ["onMount of users", "about"],
          ["script of about", "users.list"],
        ],
        bar: false,
        shown: "[users[list]]",
      },
      {
        what: "the page the app opens at, into a section with a bar",
        opened: "/about",
        links: [],
        sends: [["script of about", "users.list"]],
        bar: true,
        shown: "[bar][users[list]]",
      },
      {
        what: "a page with a bar out of its section, and back to one without",
        opened: "/home",
        links: ["users.list"],
        sends: [
          ["onMount of users", "about"],
          ["script of about", "users"],
        ],
        bar: true,
        shown: "[users[all]]",
      },
      {
        what: "the page that opens after two missing addresses",
        opened: "/nowhere",
        links: ["/nowhere/else", "users"],
        sends: [["script of all", "about"]],
        bar: false,
        shown: "[about]",
      },
    ])("$what", async ({ opened, links, sends, bar, shown }) => {
      const left = [...sends];
      const at = (moment: string): void => {
        if (left[0]?.[0] === moment) {
          void router.navigate(left.shift()![1]);
        }
      };

      await router.start(opened);
      render(RouteViewPagesTest, { props: { router, bar, at } });
      await tick();

      for (const link of links) {
        if (link.startsWith("/")) {
          router.navigateToNotFound(link);
        } else {
          await router.navigate(link);
        }

        await tick();
      }

      expect(shows()).toBe(shown);
      expect(left).toStrictEqual([]);
    });

    it("the page the visitor is sent to is there after the click of a testing library", async () => {
      const link = document.createElement("button");

      link.addEventListener("click", () => {
        void router.navigate("about");
      });

      await router.start("/nowhere");
      render(RouteViewPagesTest, {
        props: {
          router,
          at: (moment: string) => {
            if (moment === "script of about") {
              void router.navigate("users.list");
            }
          },
        },
      });
      await userEvent.click(link);

      expect(shows()).toBe("[users[list]]");
    });

    // Svelte draws the whole document in one queue. An error that leaves the queue
    // half done, and nothing to go on with it, stops every component there is.
    it.each(["script", "effect", "onMount"])(
      "to one that throws in its %s, and the document goes on",
      async (moment) => {
        render(Counter);
        await router.start("/about");
        render(RouteViewPagesTest, {
          props: {
            router,
            reads: "home",
            at: (now: string) => {
              if (now === "script of about") {
                void router.navigate("home");
              } else if (now === `${moment} of home`) {
                throw new Error("no such record");
              }
            },
          },
        });
        await rest();

        expect(thrown).toStrictEqual([
          expect.stringMatching(/^no such record/),
        ]);

        // Svelte is to show these by itself: `tick()` and `flushSync()` would have
        // it done.
        screen.getByRole("button").click();
        await router.navigate("users");
        await rest();

        expect(shows()).toBe("1[users[all]]");
        expect(thrown).toHaveLength(1);
      },
    );

    // As a page does that goes on without its record.
    it("from one that throws as it mounts", async () => {
      await router.start("/home");
      render(RouteViewPagesTest, {
        props: {
          router,
          at: (moment: string) => {
            if (moment === "script of about") {
              router.navigateToNotFound();
            } else if (moment === "onMount of about") {
              throw new Error("no such record");
            }
          },
        },
      });
      await router.navigate("about");
      await rest();

      expect(shows()).toBe("[404]");
      expect(thrown).toStrictEqual([expect.stringMatching(/^no such record/)]);
    });

    interface Trip {
      through: string;
      app: Component<{ router: Router; at: (moment: string) => void }>;
      /** The moment of a page, and the route it sends the visitor to. */
      sends: Record<string, string>;
      pages: string[];
    }

    it.each<Trip>([
      {
        through: "a page in another layout of the app's",
        app: RouteViewLayoutsTest,
        sends: { "script of about": "users" },
        pages: ["home", "about", "users"],
      },
      {
        through: "one page after another",
        app: RouteViewPagesTest,
        sends: { "script of about": "users", "script of users": "home" },
        pages: ["home", "about", "users", "home"],
      },
    ])(
      "each page opens once and closes, through $through",
      async ({ app, sends, pages }) => {
        const opened: string[] = [];
        const closed: string[] = [];
        const at = (moment: string): void => {
          const page = moment.split(" ").at(-1)!;

          if (moment.startsWith("script")) {
            opened.push(page);
          } else if (moment.startsWith("onDestroy")) {
            closed.push(page);
          }

          if (sends[moment]) {
            void router.navigate(sends[moment]);
          }
        };

        await router.start("/home");
        render(app, { props: { router, at } });
        await router.navigate("about");
        await tick();

        expect(document.body.textContent.trim()).toBe(`[${pages.at(-1)}]`);

        // No page for this one. Svelte is to show that by itself, and `tick()`
        // would have it done.
        await router.navigate("test");
        await new Promise((resolve) => {
          setTimeout(resolve);
        });

        expect(opened).toStrictEqual(pages);
        expect(closed).toStrictEqual(pages);
      },
    );

    // On a later visit the view of the section is a new one, over a source that
    // nobody has listened to meanwhile.
    it("a page of a section mounts on every visit, and runs its clean-up", async () => {
      const visits: string[][] = [];
      let moments: string[] = [];

      await router.start("/home");
      render(RouteViewPagesTest, {
        props: {
          router,
          at: (moment: string) => {
            moments.push(moment);

            if (moment === "script of list") {
              void router.navigate("home");
            }
          },
        },
      });

      for (let visit = 1; visit <= 3; visit++) {
        moments = [];
        visits.push(moments);
        await router.navigate("users.list");
        await rest();

        expect(shows()).toBe("[home]");
      }

      const each = [
        "script of users",
        "script of list",
        "onDestroy of home",
        "onMount of list",
        "onMount of users",
        "script of home",
        "onDestroy of list",
        "onDestroy of users",
        "onMount of home",
      ];

      expect(visits).toStrictEqual([each, each, each]);
    });

    describe("to each other", () => {
      /** More redirects than any of these cells is to make: a view without an end stops here. */
      const TOO_MANY = 500;

      type Destination = [name: string, params?: { id: string }];

      let sent: number;
      let onScreen: string[];

      const go = (name: string, params?: { id: string }): void => {
        if (sent < TOO_MANY) {
          sent++;
          void router.navigate(name, params);
        }
      };

      /** Renders the app, whose pages tell `hears` of their moments. */
      const open = (
        hears: (moment: string) => void,
        { app = RouteViewPagesTest, bar = false, reads }: Partial<Pair> = {},
      ): void => {
        render(app as typeof RouteViewPagesTest, {
          props: {
            router,
            bar,
            reads,
            at: (moment: string) => {
              const page = moment.split(" ").at(-1)!;

              if (moment.startsWith("script")) {
                onScreen.push(page);
              } else if (moment.startsWith("onDestroy")) {
                onScreen.splice(onScreen.indexOf(page), 1);
              }

              hears(moment);
            },
          },
        });
      };

      beforeEach(() => {
        sent = 0;
        onScreen = [];

        // The development build of Svelte takes a stack of any depth at each write of a
        // source past the fifth in one pass, and the runner maps every frame of it. A
        // ring in layouts writes to one source more with each page, so the time grows
        // with the square of its length. Svelte does without a stack that is empty.
        // Every other error keeps its own.
        const format = Error.prepareStackTrace;

        vi.spyOn(Error, "prepareStackTrace").mockImplementation(
          (error, sites) =>
            Error.stackTraceLimit === Infinity ? "" : format(error, sites),
        );
      });

      interface Pair {
        what: string;
        app?: Trip["app"];
        bar?: boolean;
        reads?: string;
        /** The moment of a page that waits for Svelte then. */
        waits?: string;
        opensAt: string;
        sends: Record<string, string>;
        /** What the view is left with, none of these pages, and a link away. */
        stays: string;
        /**
         * `pages` have run no `onDestroy`. Svelte skips that of a page which goes
         * before it has mounted, or which an effect above the `onDestroy` closes.
         */
        out: { link: string; shows: string; pages: unknown };
      }

      const section = {
        "script of all": "users.list",
        "script of list": "users",
      };

      it.each<Pair>([
        {
          what: "two pages",
          opensAt: "/about",
          sends: { "script of about": "home", "script of home": "about" },
          stays: "",
          out: {
            link: "users",
            shows: "[users[all]]",
            pages: ["users", "all"],
          },
        },
        {
          // As one does that remembers where the visitor is to come back to.
          what: "a page and one with an effect that reads the route",
          reads: "home",
          opensAt: "/about",
          sends: { "script of about": "home", "effect of home": "about" },
          stays: "",
          out: {
            link: "users",
            shows: "[users[all]]",
            pages: expect.any(Array),
          },
        },
        {
          what: "two pages of a section, a bar beside one of them,",
          bar: true,
          opensAt: "/users",
          sends: section,
          stays: "[users]",
          out: { link: "about", shows: "[about]", pages: ["about"] },
        },
        {
          // As a breadcrumb does ahead of scrolling itself into view.
          what: "two pages of a section, a bar with a tick() beside one,",
          bar: true,
          waits: "onMount of bar",
          opensAt: "/users",
          sends: section,
          stays: "[users]",
          out: { link: "about", shows: "[about]", pages: ["about"] },
        },
        {
          what: "three pages of two sections",
          opensAt: "/about",
          sends: {
            "script of all": "users.list",
            "script of list": "about",
            "script of about": "users",
          },
          stays: "[users]",
          out: { link: "home", shows: "[home]", pages: expect.any(Array) },
        },
        {
          what: "two pages in layouts that the app makes anew",
          app: RouteViewLayoutsTest,
          opensAt: "/about",
          sends: { "script of about": "home", "script of home": "about" },
          stays: "",
          out: { link: "users", shows: "[users]", pages: ["users"] },
        },
      ])(
        "$what come to rest, with an error, until the next link",
        async ({ opensAt, sends, waits, stays, out, ...app }) => {
          await router.start(opensAt);
          open((moment) => {
            if (sends[moment]) {
              go(sends[moment]);
            } else if (moment === waits) {
              void tick();
            }
          }, app);
          await rest();

          expect(shows()).toBe(stays);
          expect(sent).toBe(101);
          expect(thrown).toStrictEqual([
            expect.stringMatching(
              /more than 100 pages in a row.*"(?:home|about|users)/,
            ),
          ]);

          await router.navigate(out.link);
          await rest();

          expect(shows()).toBe(out.shows);
          expect(onScreen).toStrictEqual(out.pages);
          expect(thrown).toHaveLength(1);
        },
      );

      it("two pages of a section come to rest at every visit", async () => {
        await router.start("/home");
        open((moment) => {
          if (moment in section) {
            go(section[moment as keyof typeof section]);
          }
        });

        for (const visits of [1, 2]) {
          await router.navigate("users");
          await rest();

          expect(shows()).toBe("[users]");
          expect(sent).toBe(101 * visits);
          expect(thrown).toHaveLength(visits);

          await router.navigate("home");
          await rest();

          expect(shows()).toBe("[home]");
        }
      });

      // Svelte may leave out the page that opens and goes in one pass of its own,
      // and then the pair comes to rest without an error.
      it("a page in its script and one that has mounted come to rest", async () => {
        await router.start("/about");
        open((moment) => {
          if (moment === "script of about") {
            go("home");
          } else if (moment === "onMount of home") {
            go("about");
          }
        });
        await rest();

        expect(sent).toBeLessThan(102);
        expect(thrown.length).toBeLessThan(2);

        await router.navigate("users");
        await rest();

        expect(shows()).toBe("[users[all]]");
      });

      // Svelte breaks off a loop of its own after a thousand turns. The view is not to
      // set it off again.
      it("a header that sends the visitor on from every page comes to rest", async () => {
        const ENDLESS = 10_000;
        let isOn = false;

        await router.start("/home");
        render(LayoutEffectApp, {
          props: {
            router,
            onRoute: (name: string) => {
              if (isOn && sent < ENDLESS) {
                sent++;
                void router.navigate(name === "home" ? "about" : "home");
              }
            },
          },
        });

        isOn = true;
        await router.navigate("about");
        await rest();

        expect(sent).toBeLessThan(ENDLESS);
        // Once at most, beside the errors of Svelte.
        expect(
          thrown.filter((message) => message.startsWith("RouteView")).length,
        ).toBeLessThan(2);

        isOn = false;
        await router.navigate("test");
        await router.navigate("home");
        await rest();

        expect(shows()).toBe("home");
      });

      // Svelte breaks this loop off by itself. A view asks for no more runs of its
      // blocks then, and its page opens with the next link.
      it.each<{
        what: string;
        opens: Destination;
        ring: Record<string, Destination>;
      }>([
        {
          what: "two pages",
          opens: ["users"],
          ring: {
            "onMount of users": ["items"],
            "onMount of items": ["users"],
          },
        },
        {
          what: "three pages",
          opens: ["items.item", { id: "1" }],
          ring: {
            "onMount of item": ["items"],
            "script of items": ["users"],
            "onMount of users": ["items.item", { id: "1" }],
          },
        },
        {
          what: "four pages",
          opens: ["users"],
          ring: {
            "onMount of users": ["users.list"],
            "script of list": ["items"],
            "onMount of items": ["items.item", { id: "1" }],
            "script of item": ["users"],
          },
        },
      ])("$what of two views side by side come to rest", async (row) => {
        const { opens, ring } = row;
        let isOn = true;

        await router.start("/home");
        render(RouteViewNeighboursTest, {
          props: {
            router,
            at: (moment: string) => {
              if (isOn && moment in ring) {
                void router.navigate(...ring[moment]);
              }
            },
          },
        });
        await router.navigate(...opens);
        await rest();

        expect(vi.mocked(queueMicrotask).mock.calls.length).toBeLessThan(
          NO_END,
        );
        expect(thrown).toHaveLength(1);

        isOn = false;
        await router.navigate("home");
        await router.navigate("items");
        await rest();

        expect(shows()).toBe("[items]");
      });

      it("a hundred times in a row are not too many", async () => {
        // The view of a section opens a page for the route that its own page is of.
        await router.start("/users");
        open((moment) => {
          if (moment in section && sent < 100) {
            go(section[moment as keyof typeof section]);
          }
        });
        await rest();

        expect(sent).toBe(100);
        expect(shows()).toBe("[users[all]]");
        expect(thrown).toStrictEqual([]);
      });

      describe("a hundred and ten of these are not in a row", () => {
        const MANY = 110;

        it.each([
          { sender: "script", from: "home" },
          { sender: "script", from: "where it sends" },
          { sender: "onMount", from: "home" },
          { sender: "onMount", from: "where it sends" },
        ])(
          "visits to a page whose $sender sends the visitor on, from $from",
          async ({ sender, from }) => {
            const links = from === "home" ? ["home", "about"] : ["about"];

            await router.start("/users");
            open((moment) => {
              if (moment === `${sender} of about`) {
                go("users");
              }
            });

            for (let visits = 0; visits < MANY; visits++) {
              for (const link of links) {
                await router.navigate(link);
                await tick();
              }
            }

            await rest();

            expect(shows()).toBe("[users[all]]");
            expect(thrown).toStrictEqual([]);
          },
        );

        // As a page does that fills in its own query.
        it.each(["script", "onMount"])(
          "visits to a page whose %s puts its params in order",
          async (sender) => {
            await router.start("/users");
            open((moment) => {
              if (
                moment === `${sender} of one` &&
                router.getState()!.params.id === "0"
              ) {
                go("users.view", { id: "1" });
              }
            });

            for (let visits = 0; visits < MANY; visits++) {
              await router.navigate("home");
              await tick();
              await router.navigate("users.view", { id: "0" });
              await tick();
            }

            await rest();

            expect(shows()).toBe("[users[one]]");
            expect(router.getState()!.params).toStrictEqual({ id: "1" });
            expect(thrown).toStrictEqual([]);
          },
        );

        it("visits in one task, a page that sends the visitor on ahead of them", async () => {
          await router.start("/about");
          open((moment) => {
            if (moment === "script of about") {
              go("users");
            }
          });
          await rest();

          void router.navigate("about");
          flushSync();

          for (let visits = 0; visits < MANY; visits++) {
            void router.navigate("home");
            flushSync();
            void router.navigate("users");
            flushSync();
          }

          expect(shows()).toBe("[users[all]]");

          await rest();

          expect(shows()).toBe("[users[all]]");
          expect(thrown).toStrictEqual([]);
        });

        // The next visit comes ahead of the look that this one asks for, or
        // between that look and the run of the blocks.
        it.each([
          { behind: "nothing", draw: () => {}, microtasks: 0 },
          { behind: "a microtask", draw: () => {}, microtasks: 1 },
          { behind: "flushSync()", draw: flushSync, microtasks: 0 },
          {
            behind: "flushSync() and a microtask",
            draw: flushSync,
            microtasks: 1,
          },
        ])("visits with $behind between them", async ({ draw, microtasks }) => {
          await router.start("/users");
          open((moment) => {
            if (moment === "script of about") {
              go("users");
            }
          });

          for (let visits = 0; visits < MANY; visits++) {
            await router.navigate("about");
            draw();

            for (let i = 0; i < microtasks; i++) {
              await Promise.resolve();
            }
          }

          await rest();

          expect(shows()).toBe("[users[all]]");
          expect(thrown).toStrictEqual([]);
        });

        it("visits after a page that has thrown", async () => {
          let isBroken = true;

          await router.start("/about");
          open((moment) => {
            if (moment === "script of about") {
              go("home");
            } else if (moment === "script of home" && isBroken) {
              isBroken = false;

              throw new Error("no such record");
            }
          });
          await rest();

          expect(thrown).toStrictEqual([
            expect.stringMatching(/^no such record/),
          ]);

          for (let visits = 0; visits < MANY; visits++) {
            void router.navigate("home");
            flushSync();
            void router.navigate("users");
            flushSync();
          }

          expect(shows()).toBe("[users[all]]");
          expect(thrown).toHaveLength(1);
        });

        it("steps that a page goes through by itself", async () => {
          await router.start("/users/1");
          render(StepsTest, { props: { router, last: MANY } });
          await rest();

          expect(shows()).toBe(`step${MANY}`);
          expect(thrown).toStrictEqual([]);
        });

        it("pages that the views of other routers open meanwhile", async () => {
          const others = Array.from({ length: MANY }, () =>
            createRouter([
              { name: "home", path: "/" },
              { name: "about", path: "/about" },
            ]),
          );

          for (const other of others) {
            await other.start("/");
            render(RouteViewPagesTest, { props: { router: other } });
          }

          await router.start("/about");
          open((moment) => {
            if (moment === "script of about") {
              go("users");
            } else if (moment === "script of users") {
              for (const other of others) {
                void other.navigate("about");
              }
            }
          });
          await rest();

          expect(shows()).toBe(`${"[about]".repeat(MANY)}[users[all]]`);
          expect(thrown).toStrictEqual([]);
        });
      });
    });
  });

  describe("transitions of the pages", () => {
    it("a page plays its out: as one of another kind takes its place", async () => {
      const played: string[] = [];
      const steps: string[][] = [];

      await router.start("/users");
      render(RouteViewTransitionsTest, { props: { router, played } });

      const take = (): void => {
        flushSync();
        steps.push(played.splice(0));
      };

      await router.navigate("users.view", { id: "1" });
      take();
      await router.navigate("users");
      take();
      await router.navigate("users.view", { id: "1" });
      take();
      // No page for this one.
      await router.navigate("users.edit", { id: "1" });
      take();
      await router.navigate("users.view", { id: "1" });
      take();
      router.navigateToNotFound();
      take();
      await router.navigate("home");
      take();

      expect(steps).toStrictEqual([
        ["out self", "in view"],
        ["out view", "in self"],
        ["out self", "in view"],
        ["out view"],
        ["in view"],
        ["out users", "in 404"],
        ["out 404", "in home"],
      ]);
    });

    describe("a page stays for its out:", () => {
      const screen = (): string => document.body.textContent;

      beforeEach(() => {
        // jsdom has no animations. This one does not end.
        Element.prototype.animate = () =>
          ({ cancel: () => {} }) as unknown as Animation;
      });

      afterEach(() => {
        delete (Element.prototype as Partial<Element>).animate;
      });

      it("when the one before it sent the visitor on", async () => {
        await router.start("/about");
        render(RouteViewTransitionsTest, {
          props: {
            router,
            played: [],
            duration: 1,
            at: (moment: string) => {
              if (moment === "script of about") {
                void router.navigate("home");
              }
            },
          },
        });
        await tick();
        // No page for this one.
        await router.navigate("test");
        await tick();

        expect(screen()).toContain("Home");
      });

      // `test` has no page.
      it.each([
        { next: "users", open: () => void router.navigate("users") },
        {
          next: "404",
          open: () => {
            router.navigateToNotFound();
          },
        },
      ])(
        "and plays nothing more as $next opens in its turn behind test",
        async ({ next, open }) => {
          const played: string[] = [];

          await router.start("/home");
          render(RouteViewTransitionsTest, {
            props: { router, played, duration: 1 },
          });
          await router.navigate("test");
          flushSync();

          expect(played.splice(0)).toStrictEqual(["out home"]);

          open();
          flushSync();

          expect(played).toStrictEqual([`in ${next}`]);
          expect(screen()).toContain("Home");
        },
      );

      it("when it shows the 404 as it mounts", async () => {
        await router.start("/home");
        render(RouteViewTransitionsTest, {
          props: {
            router,
            played: [],
            duration: 1,
            at: (moment: string) => {
              if (moment === "onMount of about") {
                router.navigateToNotFound();
              }
            },
          },
        });
        await router.navigate("about");
        await tick();

        expect(screen()).toContain("[about]");
        expect(screen()).toContain("Not found");
      });

      it.each([
        { url: "/home", swapped: "home", shows: "Other" },
        { url: "/home", swapped: "self", shows: "Home" },
        { url: "/home", swapped: "notFound", shows: "Home" },
        { url: "/nowhere", swapped: "notFound", shows: "Other" },
      ])(
        "at $url, once the app has given the view another snippet for $swapped",
        async ({ url, swapped, shows }) => {
          await router.start(url);

          const { rerender } = render(RouteViewSwapTest, { props: { router } });

          await rerender({ swapped });

          expect(screen()).toContain(shows);

          // No page for this one.
          await router.navigate("test");
          await tick();

          expect(screen()).toContain(shows);
        },
      );
    });

    it.each(["ahead of the view", "behind it"])(
      "the first page has none, the router started %s",
      async (order) => {
        const played: string[] = [];
        const steps = [
          async () => {
            await router.start("/home");
          },
          () => render(RouteViewTransitionsTest, { props: { router, played } }),
        ];

        for (const step of order.startsWith("ahead")
          ? steps
          : steps.toReversed()) {
          await step();
        }

        flushSync();

        expect(document.body.textContent.trim()).toBe("Home");
        expect(played).toStrictEqual([]);
      },
    );
  });

  describe("prototype extensions reach the render (#1853)", () => {
    const PLANTED = "items";

    afterEach(() => {
      if (Object.hasOwn(Object.prototype, PLANTED)) {
        delete (Object.prototype as Record<string, unknown>)[PLANTED];
      }
    });

    it("renders nothing instead of throwing when a slot name is inherited", async () => {
      // ⚑ The walk reads the bag's own keys, and `RouteView.svelte` then
      // indexes the bag with the name it took. That index resolves through the
      // prototype chain, so a walk that took an inherited name would render
      // the inherited value as a snippet and die with
      // `TypeError: snippet is not a function`.
      //
      // ⚠ Started BEFORE planting, deliberately. An enumerable member of
      // `Object.prototype` is also walked by `match()`'s own chain walk
      // (#1840), which would fail this cell for an unrelated reason.
      await router.start("/items/7");

      Object.defineProperty(Object.prototype, PLANTED, {
        value: 1,
        enumerable: true,
        writable: true,
        configurable: true,
      });

      // The fixture declares test / home / users / about / notFound — never
      // `items` — so nothing may render for the `items.item` route.
      expect(() =>
        render(RouteViewBasicTest, { props: { router } }),
      ).not.toThrow();
      expect(document.body.textContent.trim()).toBe("");
    });

    it("CONTROL — a declared slot still renders with the same name planted", async () => {
      await router.start("/users/list");

      Object.defineProperty(Object.prototype, PLANTED, {
        value: 1,
        enumerable: true,
        writable: true,
        configurable: true,
      });

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("users")).toHaveTextContent("Users Page");
    });
  });

  // #1439 — Svelte's structural exemption from the duplicate-<NotFound>
  // first-vs-last question. A RouteView marker is a named snippet, which
  // compiles to a lexical binding, so two same-named snippets are a duplicate
  // declaration — a COMPILE error, never a runtime last-wins/first-wins choice.
  // The other five adapters resolve duplicates in JS (React/Preact/Solid/Vue
  // first-wins via a guard, #1439); Svelte cannot express the duplicate at all.
  describe("duplicate marker exemption (#1439)", () => {
    it("two identically-named marker snippets fail to compile (declaration_duplicate)", async () => {
      const { compile } = await import("svelte/compiler");
      const duplicate =
        "{#snippet notFound()}first{/snippet}{#snippet notFound()}second{/snippet}";

      expect(() => compile(duplicate, { generate: "client" })).toThrow(
        /already been declared/,
      );
    });

    it("a single marker snippet compiles cleanly (control)", async () => {
      const { compile } = await import("svelte/compiler");
      const single = "{#snippet notFound()}only{/snippet}";

      expect(() => compile(single, { generate: "client" })).not.toThrow();
    });
  });

  // #1252 — F3: RouteView must PRESERVE the winning segment's rendered subtree
  // (and its component state) across an in-winner navigation (a route change
  // where the same top-level segment stays active). Remounting would lose local
  // state — the #1094 correctness bug the Solid adapter had. Mirrors
  // `packages/solid/tests/functional/RouteView.subtree.test.tsx`.
  describe("subtree preservation (F3, #1252)", () => {
    it("preserves the active subtree across an in-winner navigation", async () => {
      await router.start("/users/list");

      const probe = { mounts: 0, destroys: 0 };

      render(RouteViewSubtreeTest, { props: { router, probe } });
      flushSync();

      expect(screen.getByTestId("probe")).toBeInTheDocument();
      expect(probe.mounts).toBe(1);

      // users.list -> users.view: the winning "users" snippet stays active, so
      // the probe child must NOT remount.
      await router.navigate("users.view", { id: "42" });
      flushSync();

      expect(probe.mounts).toBe(1);
      expect(probe.destroys).toBe(0);
      expect(screen.getByTestId("probe")).toBeInTheDocument();
    });

    it("remounts when the winning segment changes (control)", async () => {
      await router.start("/users/list");

      const probe = { mounts: 0, destroys: 0 };

      render(RouteViewSubtreeTest, { props: { router, probe } });
      flushSync();

      expect(probe.mounts).toBe(1);

      // users.list -> about: the winner flips, so the probe subtree disposes and
      // the about subtree mounts. Proves the preservation above is real, not a
      // probe that never remounts.
      await router.navigate("about");
      flushSync();

      expect(probe.destroys).toBe(1);
      expect(screen.queryByTestId("probe")).toBeNull();
      expect(screen.getByTestId("about")).toBeInTheDocument();
    });
  });
});
