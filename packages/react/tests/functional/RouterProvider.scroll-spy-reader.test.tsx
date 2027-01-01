/**
 * `RouterProvider`'s `scrollSpy` from a navigation, or the opening of the page,
 * to the reader's next scroll. Until then the address decides (#3369, #3370):
 * the place it names is the current one, and when it names none the spy names
 * the section in its zone. The page is the one of `../page/helpers`.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Link, RouterProvider, useRoute } from "@real-router/react";

import {
  fire,
  FRAME_MS,
  layOut,
  look,
  openPage,
  page,
  relayOut,
  REST_MS,
  scrollIn,
  scrollPage,
} from "../page/helpers";

import type { Place } from "../page/helpers";
import type { PluginFactory, Route, Router } from "@real-router/core";
import type { ComponentProps, ReactNode, RefCallback } from "react";

type SpyOptions = NonNullable<
  ComponentProps<typeof RouterProvider>["scrollSpy"]
>;
type RestorationOptions = ComponentProps<
  typeof RouterProvider
>["scrollRestoration"];

const WINDOW = 600;
// The zone holds one long section, and no short one that a link has brought to
// the top of the window: the section after that one stands in it. Few positions
// are whole pixels, as in a real page.
const LONG = 300;
const SHORT = 180.6;
/** A block that no heading but its own is in the zone with. */
const TALL = 900;
// The time that the spy takes to name what has come into its zone, or to find
// that a page which has stopped is at rest. A wait without a `scrollend` is
// longer than both.
const SOON_MS = 250;

/** Puts an element on the page while it is in the document. */
function laidOut(place: Place): RefCallback<HTMLElement> {
  let laid: HTMLElement | null = null;

  return (element) => {
    if (laid) {
      page.places.delete(laid);
    }

    laid = element;

    if (element) {
      layOut(element, place);
    }
  };
}

function elementOf(id: string): HTMLElement {
  const element = [...page.places.keys()].find((place) => place.id === id);

  if (!element) {
    throw new Error(`nothing is laid out as #${id}`);
  }

  return element;
}

const numbers = Array.from({ length: 12 }, (_, i) => i + 1);

/** Twelve headings, each at the top of a block of `SHORT` px. */
function Headings({
  count = 12,
  first = SHORT,
  margin = 0,
  position,
  tall = [],
  without,
}: Readonly<{
  count?: number;
  /** The height of the first block. */
  first?: number;
  /** The height of a header that covers the top of the window. */
  margin?: number;
  position?: "sticky";
  /** The blocks of `TALL` px. */
  tall?: readonly number[];
  without?: number;
}>): ReactNode {
  let end = 0;

  return numbers
    .filter((n) => n !== without && n <= count)
    .map((n, index) => {
      const y = end;
      const height = index === 0 ? first : SHORT;

      end += tall.includes(n) ? TALL : height;

      return (
        <h2
          key={n}
          id={`g${n}`}
          style={{ scrollMarginTop: margin }}
          ref={laidOut({ y, height: 40, end, ...(position && { position }) })}
        />
      );
    });
}

/** The box around the page: a selector as wide as `[id]` catches it, too. */
function Boxed({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  return (
    <main
      id="content"
      ref={laidOut({ y: 0, height: numbers.length * TALL, end: 0 })}
    >
      {children}
    </main>
  );
}

/** Such a box, and in it the list of contents that stays beside the text. */
function Framed({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  return (
    <Boxed>
      <aside
        id="beside"
        ref={laidOut({
          y: 100,
          height: 300,
          end: 0,
          position: "fixed",
          isBeside: true,
        })}
      />
      {children}
    </Boxed>
  );
}

const FRAMED = { selector: "main, aside, h2" };

/** A heading inside a block, which makes the page no longer. */
function Late({
  y = 60,
  className,
}: Readonly<{ y?: number; className?: string }>): ReactNode {
  return (
    <h2
      id="late"
      className={className}
      ref={laidOut({ y, height: 20, end: 0 })}
    />
  );
}

/** The sign that a page is loading, which may have an id, too. */
function Loading({ isOver }: Readonly<{ isOver: boolean }>): ReactNode {
  return isOver ? null : <Late />;
}

/** A title that stays beside the text, in the zone. */
function Beside(): ReactNode {
  return (
    <h2
      id="beside"
      ref={laidOut({
        y: 125,
        height: 20,
        end: 0,
        position: "fixed",
        isBeside: true,
      })}
    />
  );
}

/** What `navigation-plugin` tells of a navigation that the browser starts. */
const startedByBrowser =
  (navigationType: "push" | "traverse"): PluginFactory =>
  (client) => {
    const claim = getPluginApi(client).claimContextNamespace("navigation");

    return {
      onTransitionStart: (toState) => {
        claim.write(toState, { navigationType });
      },
      teardown: () => {
        claim.release();
      },
    };
  };

/** Twelve sections of `LONG` px, if not told otherwise. */
function Sections({
  page: name,
  count = 12,
  height = LONG,
  hidden = false,
}: Readonly<{
  page: string;
  count?: number;
  height?: number | undefined;
  hidden?: boolean;
}>): ReactNode {
  return numbers.slice(0, count).map((n) => (
    <h2
      key={n}
      id={`${name[0]}${n}`}
      ref={laidOut({
        y: (n - 1) * height,
        height,
        end: n * height,
        ...(hidden && { position: "hidden" }),
      })}
    />
  ));
}

/** Tells the time to a tenth of a second, each time with a new node: Vue writes a
 * text like this. */
function Clock(): ReactNode {
  const ref = useRef<HTMLTimeElement>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      ref.current!.textContent = String(Date.now());
    }, 100);

    return () => {
      clearInterval(timer);
    };
  }, []);

  return <time ref={ref} />;
}

/** Draws its content anew every so many ms, as a text that streams in is drawn. */
function Redrawn({
  every,
  children,
}: Readonly<{ every: number; children: ReactNode }>): ReactNode {
  const [times, setTimes] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimes((count) => count + 1);
    }, every);

    return () => {
      clearInterval(timer);
    };
  }, [every]);

  return <Fragment key={times}>{children}</Fragment>;
}

/** A page that is kept off the DOM while the router shows another one, and comes
 * back with the same elements: Vue keeps a page like this. */
function Kept({
  name,
  children,
}: Readonly<{ name: string; children: ReactNode }>): ReactNode {
  const [box] = useState(() => document.createElement("div"));
  const isShown = useRoute().route.name === name;

  return (
    <div
      ref={(place) => {
        place?.replaceChildren(...(isShown ? [box] : []));
      }}
    >
      {createPortal(children, box)}
    </div>
  );
}

/** The table of contents of the page. */
function Contents(): ReactNode {
  const { name } = useRoute().route;

  return (
    <nav id="contents">
      {numbers.map((n) => (
        <Link key={n} routeName={name} hash={`${name[0]}${n}`}>
          {`${name[0]}${n}`}
        </Link>
      ))}
    </nav>
  );
}

/** The address, and the active entries of the table of contents. */
function current(): { url: string; active: (string | null)[] } {
  return {
    url: globalThis.location.pathname + globalThis.location.hash,
    active: within(screen.getByRole("navigation"))
      .getAllByRole("link")
      .filter(({ className }) => className === "active")
      .map(({ textContent }) => textContent),
  };
}

const at = (url: string) => ({
  url,
  active: [url.slice(url.indexOf("#") + 1)],
});
/** At a place that is no entry of the table of contents. */
const noEntryAt = (url: string) => ({ url, active: [] });

/** Lets `ms` pass. React draws what each frame has brought, as it does live. */
async function advance(ms: number): Promise<void> {
  for (let left = ms; left >= 0; left -= FRAME_MS) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, FRAME_MS));
    });
  }
}

/** The reader scrolls by `distance`, and stops. */
async function readerScrolls(distance: number): Promise<void> {
  scrollPage(page.scrolled + distance);
  await advance(REST_MS);
}

/** An app's own animation, of 2 s: a browser ends the scroll of each step. */
async function appScrolls(
  to: number,
  ease: (part: number) => number,
): Promise<void> {
  const from = page.scrolled;

  for (let frame = 1; frame <= 120; frame++) {
    scrollPage(from + (to - from) * ease(frame / 120));
    await advance(FRAME_MS);
  }

  await advance(REST_MS);
}

/** The addresses during a scroll of the reader that does not end. */
async function addressesDuringScroll(
  distance: number,
  onStep?: (y: number) => void,
): Promise<string[]> {
  const seen = new Set<string>();

  for (let y = 0; y < Math.abs(distance); y += 6) {
    page.scrolled += 6 * Math.sign(distance);
    onStep?.(y);
    act(() => {
      fire("scroll", page.scroller);
      look();
    });
    await advance(FRAME_MS);
    seen.add(globalThis.location.hash);
  }

  return [...seen];
}

describe("RouterProvider — scrollSpy until the reader scrolls", () => {
  let router: Router;
  let startRouter: () => Promise<unknown>;
  let endGuard: (allowed: boolean) => void;
  let rerender: (
    children: ReactNode,
    scrollSpy?: SpyOptions,
    late?: ReactNode,
  ) => void;
  let unmount: () => void;

  const routes: Route[] = [
    { name: "guide", path: "/guide?lang" },
    { name: "api", path: "/api" },
    {
      name: "held",
      path: "/held",
      canActivate: () => () =>
        new Promise<boolean>((resolve) => {
          endGuard = resolve;
        }),
    },
  ];

  /** Opens `address` in a new tab. */
  async function load(
    address: string,
    children: ReactNode,
    scrollRestoration?: RestorationOptions,
    scrollSpy?: Partial<SpyOptions>,
  ): Promise<void> {
    globalThis.history.replaceState(null, "", address);
    router = createRouter(routes);
    router.usePlugin(browserPluginFactory());
    await startRouter();

    // A provider keeps the options that it mounts with. The spy has one of its own,
    // as a page with a spy has: another selector brings a new spy, and leaves the
    // restoration as it is.
    const app = (content: ReactNode, given?: SpyOptions, late?: ReactNode) => {
      const spy = given ?? { selector: "h2", ...scrollSpy };

      return (
        <>
          <RouterProvider
            router={router}
            {...(scrollRestoration && { scrollRestoration })}
          >
            <Contents />
            {content}
            {late}
          </RouterProvider>
          <RouterProvider key={spy.selector} router={router} scrollSpy={spy}>
            {null}
          </RouterProvider>
        </>
      );
    };
    const view = render(app(children));

    rerender = (content, spy, late) => {
      view.rerender(app(content, spy, late));
    };
    unmount = view.unmount;
  }

  /** Opens `address` in a new tab, and waits until the page is at rest. */
  async function open(...args: Parameters<typeof load>): Promise<void> {
    await load(...args);
    await advance(REST_MS);
  }

  /** A heading comes into the zone of a page that stays as it is. */
  async function headingComes(
    content: ReactNode = <Headings />,
  ): Promise<void> {
    rerender(content, undefined, <Late y={page.scrolled + 150} />);
    await advance(REST_MS);
  }

  async function click(link: string): Promise<void> {
    fireEvent.click(screen.getByText(link));
    await advance(REST_MS);
  }

  async function navigate(
    search: Record<string, string>,
    options: { replace?: boolean } = {},
  ): Promise<void> {
    await act(async () => {
      await router.navigate("guide", {}, search, options);
    });
    await advance(REST_MS);
  }

  /** The hashes that the router commits from now on. */
  function hashesFromNow(): string[] {
    const hashes: string[] = [];

    router.subscribe(() => {
      hashes.push(globalThis.location.hash);
    });

    return hashes;
  }

  /** From now on every navigation makes a new spy, as it does when each page has a
   * provider of its own. */
  function renewSpy(content: ReactNode = <Headings />): void {
    let selector = "h2";

    router.subscribe(() => {
      selector += ", h2";
      rerender(content, { selector });
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    openPage(WINDOW);
    startRouter = () => router.start();
  });

  afterEach(() => {
    router.stop();
    // The frames are stubbed over the fake timers.
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.history.replaceState(null, "", "/");
  });

  const links = (
    <>
      <Link routeName="api">plain</Link>
      <Link routeName="api" hash="">
        cleared
      </Link>
      <Link routeName="api" hash="renamed">
        renamed
      </Link>
      <Link routeName="guide" hash="">
        the page itself
      </Link>
    </>
  );

  /** The sections of the page the router shows. React draws them anew, unless
   * `keyOf` gives both pages one key. */
  function Pages({
    keyOf = (name) => name,
    height,
  }: Readonly<{
    keyOf?: (name: string) => string;
    height?: number;
  }>): ReactNode {
    const { name } = useRoute().route;

    return <Sections key={keyOf(name)} page={name} height={height} />;
  }

  const loading = (isOver: boolean) => (
    <>
      {links}
      <Loading isOver={isOver} />
      <Pages />
    </>
  );

  describe("the address names no place on the page (#3369)", () => {
    it.each([
      { link: "plain", to: "/api#a1" },
      { link: "cleared", to: "/api#a1" },
      { link: "renamed", to: "/api#a1" },
      { link: "the page itself", to: "/guide#g1" },
    ])("names the section in the zone after a link: $link", async (cell) => {
      await open(
        "/guide",
        <>
          {links}
          <Pages />
        </>,
        {},
      );

      expect(current()).toStrictEqual(at("/guide#g1"));

      await click(cell.link);

      expect(current()).toStrictEqual(at(cell.to));
    });

    it.each(["auto", "smooth"] as const)(
      "names the section of the page that a link has opened, and no title that stays beside the text: %s",
      async (behavior) => {
        await open(
          "/guide",
          <>
            {links}
            <Beside />
            <Pages />
          </>,
          { behavior },
        );
        await readerScrolls(LONG);

        const hashes = hashesFromNow();

        await click("cleared");

        expect(current()).toStrictEqual(at("/api#a1"));
        expect(hashes).toStrictEqual(["", "#a1"]);
      },
    );

    it("names the section in the zone after a link when another anchor leaves the page as it comes to rest", async () => {
      await open("/guide", loading(false), {});

      const hashes = hashesFromNow();

      fireEvent.click(screen.getByText("the page itself"));
      // The spy looks 0.65 s after the click.
      await advance(2 * SOON_MS);
      rerender(loading(true));
      await advance(REST_MS);

      expect(hashes).toStrictEqual(["", "#g1"]);
    });

    it("names it when an anchor has come of which only its class tells", async () => {
      const content = (className: string) => (
        <>
          {links}
          <Pages />
          <Late y={2000} className={className} />
        </>
      );

      await open(
        "/guide",
        content("closed"),
        {},
        { selector: "h2:not(.closed)" },
      );
      rerender(content("open"));
      await click("the page itself");

      expect(current()).toStrictEqual(at("/guide#g1"));
    });

    it("names it while the rest of the page is still to come", async () => {
      await load("/guide", <Headings count={3} />);
      await advance(SOON_MS / 2);
      rerender(<Headings />);
      await advance(SOON_MS / 2);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names no section of the page left when a link comes right before the spy looks at it", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Pages />
        </>,
        {},
      );

      const seen: string[] = [];

      router.subscribe(() => {
        seen.push(globalThis.location.hash);
      });
      scrollPage(LONG);
      // The look at the second section is due in the next frame.
      await advance(11 * FRAME_MS);
      await click("plain");

      expect(seen).toStrictEqual(["#g1", "#a1"]);
    });

    it("names the first section in the zone after a link to the page itself, one that has not left the zone included", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Sections page="guide" height={100} />
        </>,
        {},
      );
      await readerScrolls(90);

      expect(current()).toStrictEqual(at("/guide#g4"));

      await click("the page itself");

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it("names the section where the smooth scroll of a link ends, and none on its way", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Sections page="guide" height={900} />
        </>,
        { behavior: "smooth" },
      );
      // The second one is in the zone long enough to be named.
      await readerScrolls(3600);

      expect(current()).toStrictEqual(at("/guide#g5"));

      const seen: string[] = [];

      router.subscribe(() => {
        seen.push(globalThis.location.hash);
      });
      await click("the page itself");

      expect(current()).toStrictEqual(at("/guide#g1"));
      expect(seen).toStrictEqual(["", "#g1"]);
    });

    it("names the section in the zone soon after a link has brought the page to its top", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Pages />
        </>,
        {},
      );
      await readerScrolls(4 * LONG);
      fireEvent.click(screen.getByText("the page itself"));
      await advance(2 * SOON_MS);

      expect(current()).toStrictEqual(at("/guide#g1"));
    });

    it.each([
      { link: "plain", what: "a strip on the page goes sideways", by: 0 },
      { link: "cleared", what: "a strip on the page goes sideways", by: 0 },
      { link: "plain", what: "a log on the page goes to its end", by: 20 },
      { link: "cleared", what: "a log on the page goes to its end", by: 20 },
    ])(
      "names the section in the zone after a link while $what by itself: $link",
      async ({ link, by }) => {
        await open(
          "/guide",
          <>
            {links}
            <div data-testid="box" />
            <Pages />
          </>,
        );
        fireEvent.click(screen.getByText(link));

        const box = screen.getByTestId("box");

        for (let passed = 0; passed < REST_MS; passed += 6 * FRAME_MS) {
          box.scrollTop += by;
          fire("scroll", box);
          fire("scrollend", box);
          await advance(6 * FRAME_MS);
        }

        expect(current()).toStrictEqual(at("/api#a1"));
      },
    );

    it("names no section that goes by when the app animates the scroll to the top", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Pages />
        </>,
      );
      await readerScrolls(8 * LONG);

      const seen: string[] = [];

      router.subscribe(() => {
        seen.push(globalThis.location.hash);
      });
      fireEvent.click(screen.getByText("the page itself"));
      await appScrolls(0, (part) => 1 - (1 - part) ** 3);

      expect(seen).toStrictEqual(["", "#g1"]);
    });

    it("names a section of the next page when the reader has just scrolled this one", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Pages />
        </>,
        {},
      );
      scrollPage(SHORT);
      await advance(60);
      await click("cleared");

      expect(current()).toStrictEqual(at("/api#a1"));
    });

    it.each([
      { when: "at once", late: 0 },
      { when: "later", late: 800 },
    ])(
      "names a section whose element the next page takes over $when",
      async ({ late }) => {
        // React keeps the elements of a component that draws both pages.
        await open(
          "/guide",
          <>
            {links}
            <Sections page="guide" />
          </>,
          {},
        );
        fireEvent.click(screen.getByText("plain"));
        await advance(late);
        rerender(
          <>
            {links}
            <Sections page="api" />
          </>,
        );
        await advance(REST_MS);

        expect(current()).toStrictEqual(at("/api#a1"));
      },
    );

    it("names no section far below when the next page takes over the elements of one that the reader was far down", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Sections page="guide" />
        </>,
        {},
      );
      await readerScrolls(6 * LONG);

      const seen: string[] = [];

      router.subscribe(() => {
        seen.push(globalThis.location.hash);
      });
      fireEvent.click(screen.getByText("plain"));
      rerender(
        <>
          {links}
          <Sections page="api" />
        </>,
      );
      await advance(REST_MS);

      expect(seen).toStrictEqual(["#g7", "#a1"]);
    });

    it.each([
      { next: "draws sections of its own", keyOf: (name: string) => name },
      { next: "gives the sections of this one new ids", keyOf: () => "kept" },
    ])(
      "names no box around the page and none beside it on the way to the next page, which $next",
      async ({ keyOf }) => {
        await open(
          "/guide",
          <>
            {links}
            <Framed>
              <Pages keyOf={keyOf} />
            </Framed>
          </>,
          {},
          FRAMED,
        );
        await readerScrolls(6 * LONG);

        const seen: string[] = [];

        router.subscribe(() => {
          seen.push(globalThis.location.hash);
        });
        await click("plain");

        expect(current()).toStrictEqual(at("/api#a1"));
        expect(seen).toStrictEqual(["#g7", "#a1"]);
      },
    );

    it("names the section in the zone when the one in the address stands on a page kept alive", async () => {
      function KeptAlive(): ReactNode {
        const { name } = useRoute().route;

        return ["guide", "api"].map((kept) => (
          <Sections key={kept} page={kept} hidden={kept !== name} />
        ));
      }

      await open(
        "/guide",
        <>
          {links}
          <KeptAlive />
        </>,
        {},
      );
      await click("plain");

      expect(current()).toStrictEqual(at("/api#a1"));
    });

    it("names the section in the zone when the page shown and the one left name theirs alike", async () => {
      function Alike(): ReactNode {
        return <Sections key={useRoute().route.name} page="section" />;
      }

      await open(
        "/guide",
        <>
          {links}
          <Alike />
        </>,
      );
      await readerScrolls(LONG);

      expect(current()).toStrictEqual(noEntryAt("/guide#s2"));

      fireEvent.click(screen.getByText("plain"));
      // An app that starts every page at its top.
      scrollPage(0);
      await advance(2 * SOON_MS);

      expect(current()).toStrictEqual(noEntryAt("/api#s1"));
    });

    it("names the section in the zone when the next page has the one in the address elsewhere", async () => {
      function Alike(): ReactNode {
        const { name } = useRoute().route;

        return (
          <Sections
            key={name}
            page="section"
            height={name === "guide" ? LONG : 200}
          />
        );
      }

      page.scrolled = 2 * LONG;
      await open(
        "/guide#s3",
        <>
          {links}
          <Alike />
        </>,
      );

      expect(current()).toStrictEqual(noEntryAt("/guide#s3"));

      await click("plain");

      expect(current()).toStrictEqual(noEntryAt("/api#s5"));
    });

    it("names the section in the zone when the next page has the one in the address elsewhere, every render making a new spy", async () => {
      function Alike(): ReactNode {
        const { name } = useRoute().route;

        return (
          <Sections
            key={name}
            page="section"
            height={name === "guide" ? LONG : 450}
          />
        );
      }

      const content = (
        <>
          {links}
          <Alike />
        </>
      );

      await open("/guide", content);
      renewSpy(content);
      await readerScrolls(2 * LONG);

      expect(current()).toStrictEqual(noEntryAt("/guide#s3"));

      // It is on the screen there, below the zone.
      await click("plain");

      expect(current()).toStrictEqual(noEntryAt("/api#s2"));
    });

    it("names no section of the page left on a page with nothing in the zone", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Sections page="guide" height={150} />
        </>,
      );

      expect(current()).toStrictEqual(at("/guide#g2"));

      scrollPage(150);
      await advance(60);
      fireEvent.click(screen.getByText("plain"));
      rerender(<Headings first={900} />);
      await advance(REST_MS);

      expect(current()).toStrictEqual(noEntryAt("/api#g2"));
    });

    it("names none when the router starts again at another page, with nothing in the zone", async () => {
      function Alike(): ReactNode {
        const { name } = useRoute().route;

        return (
          <h2
            key={name}
            id="intro"
            ref={laidOut({
              y: name === "guide" ? 700 : 20,
              height: 40,
              end: 2000,
            })}
          />
        );
      }

      await open("/guide", <Alike />);
      await act(async () => {
        router.stop();
        await router.start("/api");
      });
      await advance(REST_MS);

      expect(current()).toStrictEqual(noEntryAt("/api"));
    });

    it("names the section in the zone when a change of the query draws the page anew, and the reader has left the one in the address", async () => {
      await open("/guide", <Headings />);
      await readerScrolls(560);

      expect(current()).toStrictEqual(at("/guide#g5"));

      await act(async () => {
        await router.navigate("guide", {}, { lang: "en" });
      });
      rerender(<Headings first={2 * SHORT} />);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("names the section in the zone when the page comes back from a 404 at its path, and the reader had left the one in the address", async () => {
      await open("/guide", <Headings />);
      fireEvent.click(screen.getByText("g5"));
      elementOf("g5").scrollIntoView();
      await advance(REST_MS);
      await readerScrolls(-2 * SHORT);

      expect(current()).toStrictEqual(at("/guide#g4"));

      act(() => {
        router.navigateToNotFound();
      });
      rerender(null);
      relayOut({});
      await advance(REST_MS);
      await act(async () => {
        await router.navigate("guide", {}, {}, { reload: true });
      });
      rerender(<Headings />);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names the section the reader has scrolled to while a guard held a link", async () => {
      await open(
        "/guide",
        <>
          <Link routeName="held">held</Link>
          <Pages />
        </>,
      );
      fireEvent.click(screen.getByText("held"));
      await readerScrolls(1380);

      expect(current()).toStrictEqual(at("/guide#g1"));

      endGuard(false);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });
  });

  describe("the address names a place on the page (#3370)", () => {
    it.each([
      { id: "g3", scrolled: Math.round(2 * SHORT) },
      // The page ends before the last section comes to the top of the window.
      { id: "g12", scrolled: Math.round(12 * SHORT - WINDOW) },
    ])("keeps the section of a link: $id", async ({ id, scrolled }) => {
      await open("/guide", <Headings />, {});
      await click(id);

      expect(page.scrolled).toBe(scrolled);
      expect(current()).toStrictEqual(at(`/guide#${id}`));
    });

    it("keeps it through a smooth scroll", async () => {
      // No heading passes the zone on the way.
      await open("/guide", <Headings first={1800} />, { behavior: "smooth" });
      await click("g2");

      expect(page.scrolled).toBe(1800);
      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("keeps it when every render makes a new spy", async () => {
      await open("/guide", <Headings />, {});
      renewSpy();

      const made = page.observers.size;

      await click("g3");

      expect(current()).toStrictEqual(at("/guide#g3"));
      // `renewSpy` has made one, here and in the other cells that call it.
      expect(page.observers.size).toBeGreaterThan(made);
    });

    it("keeps it when every render makes a new spy, and the one before has named the same section", async () => {
      await open("/guide", <Headings />, {});
      renewSpy();
      await readerScrolls(560);

      expect(current()).toStrictEqual(at("/guide#g5"));

      await click("g9");
      await click("g5");

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it("keeps it when the spy comes after the link, and one has been here before", async () => {
      await open("/guide", <Headings />);
      await readerScrolls(560);

      expect(current()).toStrictEqual(at("/guide#g5"));

      rerender(<Headings />, { selector: "" });
      fireEvent.click(screen.getByText("g9"));
      // An app that keeps the heading clear of its header.
      scrollPage(8 * SHORT - 40);
      await advance(REST_MS);
      rerender(<Headings />);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it.each(["g3", "g9"])("keeps it when nothing scrolls: %s", async (id) => {
      await open("/guide", <Headings />);
      await click(id);

      expect(page.scrolled).toBe(0);
      expect(current()).toStrictEqual(at(`/guide#${id}`));
    });

    it.each([
      // An app that keeps the heading clear of its header.
      { link: "of the router", text: "g5", to: Math.round(4 * SHORT) - 40 },
      { link: "of the browser", text: "permalink", to: Math.round(4 * SHORT) },
    ])(
      "keeps it when the address has named it before the click: a link $link",
      async ({ text, to }) => {
        await open(
          "/guide",
          <>
            <a href="#g5">
              <span>permalink</span>
            </a>
            <Headings />
          </>,
        );
        await readerScrolls(560);

        expect(current()).toStrictEqual(at("/guide#g5"));

        // The router refuses a link to where it is, and the page goes there.
        fireEvent.click(screen.getByText(text));
        scrollPage(to);
        await advance(REST_MS);

        expect(current()).toStrictEqual(at("/guide#g5"));

        // So does a spy that comes now.
        rerender(<Headings />, { selector: "h2, h3" });
        await advance(REST_MS);

        expect(current()).toStrictEqual(at("/guide#g5"));
      },
    );

    it("keeps it when nothing scrolls after a double click", async () => {
      await open("/guide", <Headings />);
      await readerScrolls(560);
      fireEvent.click(screen.getByText("g12"));
      await advance(FRAME_MS);
      await click("g12");
      await headingComes();

      expect(current()).toStrictEqual(at("/guide#g12"));
    });

    it("keeps it when the address has named it before the click: a link in a shadow tree", async () => {
      const link = document.createElement("a");

      link.href = "#g5";
      await open(
        "/guide",
        <>
          <div
            ref={(host) => {
              if (host && !link.isConnected) {
                host.attachShadow({ mode: "open" }).append(link);
              }
            }}
          />
          <Headings />
        </>,
      );
      await readerScrolls(560);
      fireEvent.click(link);
      elementOf("g5").scrollIntoView();
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it("keeps it when the page it leads to has a spy of its own, and the reader has left one of the same name", async () => {
      const link = (
        <Link routeName="api" hash="g5">
          the other page
        </Link>
      );

      await open(
        "/guide",
        <>
          {link}
          <Headings />
        </>,
        {},
      );
      await readerScrolls(560);

      expect(current()).toStrictEqual(at("/guide#g5"));

      fireEvent.click(screen.getByText("the other page"));
      await advance(0);
      rerender(<Headings />, { selector: "h2, h3" });
      await advance(REST_MS);

      expect(page.scrolled).toBe(Math.round(4 * SHORT));
      expect(current()).toStrictEqual(noEntryAt("/api#g5"));
    });

    it("keeps it when the reader comes back to it", async () => {
      await open("/guide", <Headings />, {});
      await click("g5");
      await navigate({ lang: "en" });
      await readerScrolls(-100);

      expect(current()).toStrictEqual(at("/guide#g5"));

      globalThis.history.back();
      await advance(REST_MS);

      expect(globalThis.location.search).toBe("");
      expect(page.scrolled).toBe(Math.round(4 * SHORT));
      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it("keeps it when the reader comes back to it under `navigation-plugin`", async () => {
      await open("/guide", <Headings />);
      fireEvent.click(screen.getByText("g5"));
      elementOf("g5").scrollIntoView();
      await advance(REST_MS);
      await navigate({ lang: "en" });
      await readerScrolls(-100);

      expect(current()).toStrictEqual(at("/guide#g5"));

      router.usePlugin(startedByBrowser("traverse"));
      // The browser is at the entry already.
      await act(async () => {
        await router.navigate("guide", {}, {}, { replace: true });
      });
      elementOf("g5").scrollIntoView();
      await advance(REST_MS);

      expect(globalThis.location.search).toBe("");
      expect(page.scrolled).toBe(Math.round(4 * SHORT));
      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it.each([
      ["a page without sections", false, REST_MS, 0],
      ["one, and the page draws its text late", false, REST_MS, 400],
      ["a page that has not come to rest yet", true, 300, 0],
    ])(
      "keeps it when the reader comes back from %s",
      async (_which, hasSections, stay, late) => {
        let isOpened = false;

        function Guide(): ReactNode {
          const [isThere, setIsThere] = useState(!isOpened);

          useEffect(() => {
            isOpened = true;

            const coming = setTimeout(setIsThere, late, true);

            return () => {
              clearTimeout(coming);
            };
          }, []);

          return isThere && <Sections page="guide" />;
        }

        function Site(): ReactNode {
          const { name } = useRoute().route;

          return name === "guide" ? (
            <Guide />
          ) : (
            hasSections && <Sections page="api" />
          );
        }

        await open(
          "/guide",
          <>
            {links}
            <Site />
          </>,
          {},
        );
        // Two sections are in the zone then, and the next one is nearer its top.
        await readerScrolls(5 * LONG);
        await readerScrolls(-200);

        expect(globalThis.location.hash).toBe("#g5");

        fireEvent.click(screen.getByText("plain"));
        await advance(stay);

        const hashes = hashesFromNow();

        globalThis.history.back();
        await advance(REST_MS);

        expect(globalThis.location.pathname).toBe("/guide");
        expect(hashes).toStrictEqual(["#g5"]);
      },
    );

    it("keeps it when the link replaces the entry", async () => {
      await open(
        "/guide",
        <>
          <Link routeName="guide" hash="g5" routeOptions={{ replace: true }}>
            replace
          </Link>
          <Headings />
        </>,
      );
      await click("replace");
      rerender(
        <>
          <Headings />
          <Late />
        </>,
      );
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it("keeps it when nothing scrolls after a link that has scrolled", async () => {
      await open("/guide", <Headings />);
      fireEvent.click(screen.getByText("g5"));
      elementOf("g5").scrollIntoView();
      await advance(REST_MS);
      await click("g12");
      await headingComes();

      expect(page.scrolled).toBe(Math.round(4 * SHORT));
      expect(current()).toStrictEqual(at("/guide#g12"));
    });

    // The second is no identifier of CSS.
    it.each(["detail", "1.1"])(
      "keeps a place the spy does not watch: #%s",
      async (id) => {
        await open(
          "/guide",
          <>
            <Link routeName="guide" hash={id}>
              to it
            </Link>
            <Headings />
            <h4 id={id} ref={laidOut({ y: 760, height: 20, end: 900 })} />
          </>,
          {},
        );
        await click("to it");

        expect(current()).toStrictEqual(noEntryAt(`/guide#${id}`));
      },
    );

    it("keeps the section a page is opened at", async () => {
      // Where the browser has brought the page by itself.
      page.scrolled = Math.round(2 * SHORT);
      await open("/guide#g3", <Headings />, {});

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it("keeps the section a page is opened at when the router starts after the spy", async () => {
      globalThis.history.replaceState(null, "", "/guide#g3");
      router = createRouter([{ name: "guide", path: "/guide" }]);
      router.usePlugin(browserPluginFactory());
      render(
        <RouterProvider router={router} scrollSpy={{ selector: "h2" }}>
          <Headings />
        </RouterProvider>,
      );
      await act(async () => {
        await router.start();
      });
      await advance(REST_MS);

      expect(globalThis.location.hash).toBe("#g3");
    });

    it.each([
      { after: "during the wait", late: 300, before: <Headings count={3} /> },
      { after: "after it", late: REST_MS, before: <Late /> },
    ])(
      "keeps the section a page is opened at when its content comes later: $after",
      async ({ late, before }) => {
        await load("/guide#g9", before, {});
        await advance(late);
        rerender(<Headings />);
        await advance(REST_MS);

        expect(current()).toStrictEqual(at("/guide#g9"));
      },
    );

    it.each([
      { id: "g4", where: "on the screen", block: "start" },
      { id: "g9", where: "below it", block: "start" },
      { id: "g9", where: "below it", block: "center" },
    ] as const)(
      "keeps the section a page is opened at when the page is brought to it later: $where, to the $block",
      async ({ id, block }) => {
        await open(`/guide#${id}`, <Headings />, {});
        // The content comes in pieces.
        rerender(
          <>
            <Headings />
            <Late />
          </>,
        );
        await advance(REST_MS);

        expect(current()).toStrictEqual(at(`/guide#${id}`));

        // The browser at `load`, or the app.
        elementOf(id).scrollIntoView({ block });
        await advance(REST_MS);

        expect(page.scrolled).toBeGreaterThan(0);
        expect(current()).toStrictEqual(at(`/guide#${id}`));
      },
    );

    it("keeps an empty anchor that a page is opened at when the page is brought to it later", async () => {
      await open(
        "/guide#here",
        <>
          <Headings />
          <span id="here" ref={laidOut({ y: 1000, height: 0, end: 0 })} />
        </>,
      );
      elementOf("here").scrollIntoView();
      await advance(REST_MS);

      expect(page.scrolled).toBe(1000);
      expect(current()).toStrictEqual(noEntryAt("/guide#here"));
    });

    it("keeps the section a page is opened at when the end of it is on the screen", async () => {
      page.scrolled = 2 * TALL + 800;
      await open("/guide#g3", <Sections page="guide" height={TALL} />);

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it("keeps the section a page is opened at when the table of contents scrolls first", async () => {
      page.scrolled = 300;
      await load("/guide#g9", <Headings />);

      const contents = screen.getByRole("navigation");

      fire("scroll", contents);
      fire("scrollend", contents);
      await advance(300);
      elementOf("g9").scrollIntoView();
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it.each([
      { what: "its query", from: "/guide#g9", hash: undefined },
      {
        what: "a hash that has a new name",
        from: "/guide#renamed",
        hash: "g9",
      },
    ])(
      "keeps the section a page is opened at when the page replaces $what as it is drawn",
      async ({ from, hash }) => {
        // The effects of a page run before the one that creates the spy.
        function Page(): ReactNode {
          useEffect(() => {
            void router.navigate(
              "guide",
              {},
              { lang: "en" },
              { replace: true, ...(hash && { hash }) },
            );
          }, []);

          return <Headings />;
        }

        await open(from, <Page />, {});

        expect(globalThis.location.search).toBe("?lang=en");
        expect(current()).toStrictEqual(at("/guide#g9"));
      },
    );

    it("keeps the section a page is opened at when the app redirects to another page", async () => {
      await load("/guide#g9", <Headings />, {});
      await act(async () => {
        await router.navigate("api", {}, undefined, { replace: true });
      });
      await advance(REST_MS);

      expect(current()).toStrictEqual(noEntryAt("/api#g9"));
    });

    it("keeps the section a page is opened at when the page is too short to scroll at first", async () => {
      await open("/guide#g3", <Headings count={3} />, {});
      rerender(<Headings />);
      await advance(REST_MS);
      elementOf("g3").scrollIntoView();
      await advance(REST_MS);

      expect(page.scrolled).toBe(Math.round(2 * SHORT));
      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it("keeps the section a page is opened at when the page scrolls to it smoothly as soon as it is long enough", async () => {
      await load("/guide#g3", <Headings count={3} />);
      await advance(200);
      rerender(<Headings />);
      elementOf("g3").scrollIntoView({ behavior: "smooth" });
      await advance(REST_MS);

      expect(page.scrolled).toBe(Math.round(2 * SHORT));
      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it.each(["/guide", "/guide/"])(
      "keeps the section that the app has centred on the page opened at %s when a link changes the query, and a heading comes into the zone",
      async (address) => {
        await load(`${address}#g9`, <Headings />);
        elementOf("g9").scrollIntoView({ block: "center" });
        await advance(REST_MS);
        await navigate({ lang: "en" });
        await headingComes();

        expect(current()).toStrictEqual(at("/guide#g9"));
      },
    );

    it("keeps the section a page is opened at when the app replaces the query", async () => {
      await open("/guide#g9", <Headings />, {});
      await navigate({ lang: "en" }, { replace: true });

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it("keeps the section when a link of the browser leads to one of the same name on another page", async () => {
      await open("/guide", <Headings />);
      await readerScrolls(560);

      expect(current()).toStrictEqual(at("/guide#g5"));

      // `navigation-plugin` commits it so: the entry is there already.
      await act(async () => {
        await router.navigate("api", {}, undefined, { replace: true });
      });
      elementOf("g5").scrollIntoView();
      await advance(REST_MS);

      expect(page.scrolled).toBe(Math.round(4 * SHORT));
      expect(current()).toStrictEqual(noEntryAt("/api#g5"));
    });

    it("keeps the section of a link when it comes later than the top of its page", async () => {
      await open(
        "/api",
        <>
          <Link routeName="guide" hash="g9">
            the other page
          </Link>
          <Sections page="api" />
        </>,
        {},
      );
      await readerScrolls(4 * LONG);
      fireEvent.click(screen.getByText("the other page"));
      rerender(<Headings count={3} />);
      await advance(450);
      rerender(<Headings />);
      // An app that brings the page to the hash once its content is there.
      elementOf("g9").scrollIntoView();
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it("keeps the section of a link when it comes while the page scrolls to its top", async () => {
      const link = (
        <Link routeName="guide" hash="g9">
          the other page
        </Link>
      );

      await open(
        "/api",
        <>
          {link}
          <Sections page="api" />
        </>,
        { behavior: "smooth" },
      );
      await readerScrolls(4 * LONG);
      fireEvent.click(screen.getByText("the other page"));
      rerender(<Headings count={5} />);
      await advance(900);
      rerender(<Headings />);
      await advance(REST_MS);

      expect(page.scrolled).toBe(0);
      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it.each([
      { how: "evenly", ease: (part: number) => part },
      { how: "with a slow start", ease: (part: number) => part ** 4 },
    ])(
      "keeps the section of a link when the app animates the scroll $how",
      async ({ ease }) => {
        await open("/guide", <Headings />);
        fireEvent.click(screen.getByText("g9"));
        await appScrolls(8 * SHORT, ease);

        expect(current()).toStrictEqual(at("/guide#g9"));

        await readerScrolls(30);

        expect(current()).toStrictEqual(at("/guide#g10"));
      },
    );

    it("keeps the section of a link when the app then moves the page by the height of its header", async () => {
      await open("/guide", <Headings />, {});
      fireEvent.click(screen.getByText("g5"));
      await advance(100);
      scrollPage(page.scrolled - 50);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it("keeps the section of a link when the app takes the page to its top first", async () => {
      await open("/guide", <Headings />);
      await readerScrolls(1000);
      fireEvent.click(screen.getByText("g9"));
      scrollPage(0);
      await advance(300);
      elementOf("g9").scrollIntoView({ behavior: "smooth" });
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it("keeps the section of a link when its page comes long after the one left has gone", async () => {
      const links = (
        <>
          <Link routeName="api" hash="a5">
            this page
          </Link>
          <Link routeName="guide" hash="g9">
            the other page
          </Link>
        </>
      );

      await open(
        "/api",
        <>
          {links}
          <Sections page="api" />
        </>,
        {},
      );
      await click("this page");

      expect(page.scrolled).toBe(4 * LONG);

      fireEvent.click(screen.getByText("the other page"));
      rerender(links);
      act(() => {
        relayOut({});
      });
      await advance(REST_MS);
      rerender(<Headings />);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it("keeps the section of a link when it comes after a scroll of the reader, and the app brings the page to it", async () => {
      await open(
        "/api",
        <>
          <Link routeName="guide" hash="g9">
            the other page
          </Link>
          <Sections page="api" />
        </>,
        {},
      );
      fireEvent.click(screen.getByText("the other page"));
      rerender(<Headings count={1} first={TALL} />);
      await advance(REST_MS);
      await readerScrolls(100);

      expect(page.scrolled).toBe(100);

      rerender(<Headings />);
      elementOf("g9").scrollIntoView();
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it("keeps the section of a link when a page kept alive has one of the same name", async () => {
      function KeptAlive(): ReactNode {
        const { name } = useRoute().route;

        return ["guide", "api"].map((kept) => (
          <Sections key={kept} page="section" hidden={kept !== name} />
        ));
      }

      await open(
        "/guide",
        <>
          <Link routeName="api" hash="s5">
            the other page
          </Link>
          <KeptAlive />
        </>,
        {},
      );
      await click("the other page");

      expect(current()).toStrictEqual(noEntryAt("/api#s5"));
    });

    it.each([
      { change: "what is above it loads", id: "g5", to: { above: 400 } },
      { change: "what is below it folds up", id: "g12", to: { below: 0 } },
      // The page goes up to stay within its end.
      { change: "the window grows", id: "g12", to: { below: 0, window: 900 } },
      // The section is out of it now, and nothing has scrolled.
      {
        change: "the window shrinks",
        id: "g12",
        to: { below: 0, window: 400 },
      },
    ])("keeps the section when $change", async ({ change, id, to }) => {
      page.below = change === "what is below it folds up" ? WINDOW : 0;
      await open("/guide", <Headings />, {});
      await click(id);
      act(() => {
        relayOut(to);
      });
      await advance(REST_MS);
      // It is no less so when the spy has something to look at again.
      rerender(
        <>
          <Headings />
          <Late />
        </>,
      );
      await advance(REST_MS);

      expect(current()).toStrictEqual(at(`/guide#${id}`));
    });

    it("keeps the section of a link that has scrolled nothing when the page gets too short to stay where it is", async () => {
      page.below = WINDOW;
      await open("/guide", <Headings />);
      await readerScrolls(2000);
      await click("g3");
      act(() => {
        relayOut({ below: 0 });
      });
      await advance(REST_MS);

      expect(page.scrolled).toBe(Math.round(12 * SHORT - WINDOW));
      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it.each(["start", "center"] as const)(
      "keeps the section at the %s of the window when the page moves by less than a reader scrolls",
      async (block) => {
        await open("/guide", <Headings />);
        fireEvent.click(screen.getByText("g9"));
        elementOf("g9").scrollIntoView({ block });
        await advance(REST_MS);
        await readerScrolls(2);

        expect(current()).toStrictEqual(at("/guide#g9"));
      },
    );

    it("keeps the section that the app has centred when a link changes the query", async () => {
      await open("/guide", <Headings />);
      fireEvent.click(screen.getByText("g9"));
      elementOf("g9").scrollIntoView({ block: "center" });
      await advance(REST_MS);
      await navigate({ lang: "en" });
      rerender(
        <>
          <Headings />
          <Late />
        </>,
      );
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it("keeps the section when a change of the query draws it anew", async () => {
      await open("/guide", <Headings />, {});
      await click("g5");
      await act(async () => {
        await router.navigate("guide", {}, { lang: "en" });
      });
      await advance(50);
      rerender(<Headings without={5} />);
      await advance(300);
      rerender(<Headings />);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it("keeps the section where there is no `CSS`, as in jsdom before 30", async () => {
      vi.stubGlobal("CSS", undefined);
      await open("/guide", <Headings />, {});
      await click("g3");

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it("keeps the section when the reader moves a block sideways", async () => {
      const content = (
        <>
          <Headings />
          <div data-testid="wide">
            <Late />
          </div>
        </>
      );

      await open("/guide", content, {});
      await click("g3");
      fire("scroll", screen.getByTestId("wide"));
      await headingComes(content);

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it.each([
      { spy: "that the spy does not watch", selector: "h2" },
      { spy: "that the spy watches", selector: "nav, h2" },
    ])("keeps the section when another box scrolls, one $spy", async (cell) => {
      await open("/guide", <Headings />, {}, { selector: cell.selector });
      fireEvent.click(screen.getByText("g9"));

      const contents = screen.getByRole("navigation");

      // The table of contents brings its entry into view.
      contents.scrollTop = 40;
      fire("scroll", contents);
      fire("scrollend", contents);
      await advance(REST_MS);
      fire("scroll", contents);
      await headingComes();

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it.each([
      { when: "with the page", pause: 2 * FRAME_MS },
      { when: "when the page is at rest", pause: REST_MS },
    ])(
      "keeps the section when the app brings the list of contents to its entry, $when",
      async ({ pause }) => {
        await open(
          "/guide",
          <>
            <aside>
              {/* The spy watches the title of the list, too. */}
              <h2
                id="title"
                ref={laidOut({ y: 20, height: 20, end: 0, position: "fixed" })}
              />
            </aside>
            <Headings />
          </>,
          {},
        );
        fireEvent.click(screen.getByText("g9"));
        await advance(pause);
        screen.getByRole("complementary").scrollTop = 40;
        fire("scroll", screen.getByRole("complementary"));
        await advance(REST_MS);

        expect(current()).toStrictEqual(at("/guide#g9"));
      },
    );

    it("keeps a place that scrolls by itself", async () => {
      const content = (
        <>
          <Link routeName="guide" hash="code">
            code
          </Link>
          <Headings />
          <pre id="code" ref={laidOut({ y: 760, height: 100, end: 900 })} />
        </>
      );

      await open("/guide", content, {});
      await click("code");
      elementOf("code").scrollTop = 40;
      fire("scroll", elementOf("code"));
      await headingComes(content);

      expect(current()).toStrictEqual(noEntryAt("/guide#code"));
    });

    it("keeps the section when an app makes events of its own", async () => {
      const onError = vi.fn();

      await open("/guide", <Headings />, {});
      await click("g9");
      globalThis.addEventListener("error", onError);
      // What wakes a lazy loader; a browser fires at the document.
      globalThis.dispatchEvent(new Event("scroll"));
      globalThis.dispatchEvent(new Event("scrollend"));
      // What closes a menu; a browser fires at an element.
      document.dispatchEvent(new Event("click"));
      await advance(REST_MS);
      globalThis.removeEventListener("error", onError);

      expect(onError).not.toHaveBeenCalled();
      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it("keeps the section when a navigation that leaves the hash alone brings the page to it", async () => {
      await open("/guide", <Headings />, {});
      await readerScrolls(560);

      expect(current()).toStrictEqual(at("/guide#g5"));

      await navigate({ lang: "en" });

      expect(page.scrolled).toBe(Math.round(4 * SHORT));
      expect(current()).toStrictEqual(at("/guide#g5"));
    });
  });

  describe("the reader has scrolled", () => {
    it("names the section in the zone at the first scroll after a link", async () => {
      await open("/guide", <Headings />, {});
      await click("g3");
      await readerScrolls(6);

      // It stood there all the while, so the observer had nothing to report.
      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("names it at that scroll also when the app has just added a section to the page", async () => {
      await open("/guide", <Headings count={11} />, {});
      await click("g3");
      rerender(<Headings />);
      await readerScrolls(6);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("names it when the reader goes on by a few pixels twice", async () => {
      await open("/guide", <Headings />, {});
      await click("g3");
      await readerScrolls(3);

      expect(current()).toStrictEqual(at("/guide#g3"));

      await readerScrolls(3);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("writes nothing when the reader comes back to the heading of the section in the address", async () => {
      await open("/guide", <Headings tall={numbers} />, {});
      await click("g3");
      await readerScrolls(300);

      const onCommit = vi.fn();

      router.subscribe(onCommit);
      await readerScrolls(-450);

      expect(current()).toStrictEqual(at("/guide#g3"));
      expect(onCommit).not.toHaveBeenCalled();
    });

    it("names a section that the first pixels of a scroll have brought into the zone", async () => {
      // The second heading is 3 px below the zone.
      await open("/guide#g1", <Headings first={243} />);
      scrollPage(3);
      await advance(2 * FRAME_MS);
      await readerScrolls(3);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names the first of two sections in the zone, the second having come further into it", async () => {
      await open("/guide", <Sections page="guide" height={100} />);
      scrollPage(61);
      await advance(2 * FRAME_MS);
      await readerScrolls(114);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it.each([
      { way: "at once" },
      { way: "smoothly", behavior: "smooth" as const },
      { way: "in a frame of another site", isFramed: true },
    ])(
      "names the section of a link as long as it is in the zone, another one above it: the page goes there $way",
      async ({ behavior, isFramed = false }) => {
        page.isFramed = isFramed;
        await open(
          "/guide",
          <>
            <Headings margin={230} />
            <Late y={4 * SHORT - 60} />
          </>,
          { behavior },
        );
        await click("g4");
        await click("g5");
        await readerScrolls(6);

        expect(current()).toStrictEqual(at("/guide#g5"));
      },
    );

    it("names the section of a link still when another has come into the zone of the page at rest", async () => {
      await open("/guide", <Headings margin={130} />, {});
      await click("g5");
      await headingComes(<Headings margin={130} />);
      await readerScrolls(6);

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it("names none when the reader has gone up past a heading", async () => {
      page.scrolled = 3 * TALL + 30;
      await open("/guide", <Headings tall={numbers} />);
      scrollPage(3 * TALL - 130);
      await advance(2 * FRAME_MS);
      await readerScrolls(-200);

      expect(current()).toStrictEqual(noEntryAt("/guide"));
    });

    it("names a long section that the reader has gone into right after a link that scrolls nothing", async () => {
      await open("/guide", <Headings tall={numbers} />);
      fireEvent.click(screen.getByText("g9"));
      scrollPage(TALL - 150);
      await advance(3 * FRAME_MS);
      await readerScrolls(130);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it.each([
      // Its heading only touches the zone when the page is at rest.
      { what: "a long one", y: 80, height: 40, distance: 20 },
      // It stands in the zone, and starts above it.
      {
        what: "the last one, now left behind",
        y: 100,
        height: TALL,
        distance: 1200,
      },
    ])(
      "names a section that has been in the zone with the one of a link, and has gone up past it: $what",
      async ({ y, height, distance }) => {
        page.below = 1500;
        await open(
          "/guide",
          <>
            <h2 id="g1" ref={laidOut({ y: 0, height: 40, end: y })} />
            <h2 id="g2" ref={laidOut({ y, height, end: 2 * TALL })} />
          </>,
          {},
        );
        await click("g1");
        await readerScrolls(distance);

        expect(current()).toStrictEqual(at("/guide#g2"));
      },
    );

    it.each([
      { what: "a page", content: <Headings /> },
      {
        what: "a page with a title that stays beside the text",
        content: (
          <>
            <Beside />
            <Headings />
          </>
        ),
      },
    ])(
      "names the section that the reader stays in when they scroll right after a link that scrolls nothing: $what",
      async ({ content }) => {
        await open("/guide", content);
        await readerScrolls(560);
        fireEvent.click(screen.getByText("g12"));
        await advance(200);
        await readerScrolls(10);

        expect(current()).toStrictEqual(at("/guide#g5"));
      },
    );

    it("names it when one step brings the section of a link right to the top, the app having stopped short of it", async () => {
      await open("/guide", <Headings />);
      fireEvent.click(screen.getByText("g5"));
      scrollPage(4 * SHORT - 100);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g5"));

      await readerScrolls(100);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });

    it("names the section around the place of a link that is no section itself", async () => {
      await open(
        "/guide",
        <>
          <Link routeName="guide" hash="note">
            note
          </Link>
          <h2 id="g1" ref={laidOut({ y: 0, height: TALL, end: TALL })} />
          <h2
            id="g2"
            ref={laidOut({ y: TALL, height: 2 * TALL, end: 3 * TALL })}
          >
            <span
              id="note"
              ref={laidOut({ y: TALL + 300, height: 20, end: 0 })}
            />
          </h2>
        </>,
        {},
      );
      await click("note");

      expect(current()).toStrictEqual(noEntryAt("/guide#note"));

      await readerScrolls(50);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names the section of a link as long as it is in the zone, a part of it that is a section too standing there", async () => {
      await open(
        "/guide",
        <>
          <section id="g1" ref={laidOut({ y: 0, height: TALL, end: TALL })} />
          <section
            id="g2"
            ref={laidOut({ y: TALL, height: TALL, end: 3 * TALL })}
          >
            <h3
              id="part"
              ref={laidOut({ y: TALL + 150, height: 40, end: 0 })}
            />
          </section>
        </>,
        {},
        { selector: "section, h3" },
      );
      await click("g2");
      await readerScrolls(20);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names the section in the zone when the place of a link is the box around the sections", async () => {
      await open(
        "/guide#content",
        <Framed>
          <Sections page="guide" height={TALL} />
        </Framed>,
        {},
      );

      expect(current()).toStrictEqual(noEntryAt("/guide#content"));

      await readerScrolls(100);

      expect(current()).toStrictEqual(at("/guide#g1"));
    });

    it("names a long section that has been in the zone with the short one before it", async () => {
      await open(
        "/guide",
        <>
          <h2 id="g1" ref={laidOut({ y: 150, height: 40, end: 200 })} />
          <h2 id="g2" ref={laidOut({ y: 200, height: 40, end: 4 * TALL })} />
        </>,
      );

      expect(current()).toStrictEqual(at("/guide#g1"));

      await readerScrolls(80);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it.each([
      { height: LONG, down: 100, id: "g2", up: -100, to: "g1" },
      // One ends 4e-14 px below the place where the other starts.
      { height: SHORT, down: 350, id: "g4", up: -64, to: "g3" },
    ])(
      "names the section that has been in the zone all along when the reader goes back to it: $height px",
      async ({ height, down, id, up, to }) => {
        await open("/guide", <Sections page="guide" height={height} />);
        await readerScrolls(down);

        expect(current()).toStrictEqual(at(`/guide#${id}`));

        await readerScrolls(up);

        expect(current()).toStrictEqual(at(`/guide#${to}`));
      },
    );

    it("names no column beside the text when the reader goes back", async () => {
      await open(
        "/guide",
        <>
          <h2
            id="column"
            ref={laidOut({ y: 60, height: 4 * TALL, end: 4 * TALL })}
          />
          <Headings tall={numbers} />
        </>,
      );
      await readerScrolls(2 * TALL - 150);

      expect(current()).toStrictEqual(at("/guide#g3"));

      await readerScrolls(-150);

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it("names no section that comes for a moment, the page being where it was", async () => {
      await open("/guide", <Sections page="guide" height={100} />);
      await readerScrolls(190);

      expect(current()).toStrictEqual(at("/guide#g5"));

      scrollPage(170);
      await advance(2 * FRAME_MS);
      await readerScrolls(20);

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it("names the same section as long as it is in the zone of a window that has grown", async () => {
      await open("/guide", <Sections page="guide" height={60} />);
      page.below = 3000;
      await readerScrolls(58);
      relayOut({ window: 760 });
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g6"));

      // The section after it leaves the zone, and none comes.
      await readerScrolls(-10);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });

    it("names the section at the end of the page, and none that has flown by on the way", async () => {
      await open("/guide", <Headings tall={numbers} />);
      scrollPage(4 * TALL - 150);
      await advance(2 * FRAME_MS);
      await readerScrolls(12 * TALL);

      expect(current()).toStrictEqual(at("/guide#g12"));
    });

    it("names a long section when the reader comes to it in one step", async () => {
      await open("/guide", <Headings tall={[4]} />, {});
      await click("g3");
      // Its heading was in the zone, and is above it now.
      await readerScrolls(130);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("names a long section whose heading has gone through the zone at once", async () => {
      await open("/guide", <Headings tall={numbers} />);
      scrollPage(TALL - 150);
      await advance(3 * FRAME_MS);
      await readerScrolls(130);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it.each([
      {
        what: "a heading that a link before has shown",
        act: async (click: (link: string) => Promise<void>) => {
          await click("g2");
          await click("g9");
        },
      },
      {
        what: "a heading of the top, where an app has taken the page first",
        act: async (click: (link: string) => Promise<void>) => {
          await readerScrolls(3000);
          fireEvent.click(screen.getByText("g9"));
          scrollPage(0);
          await advance(100);
          await click("g9");
        },
      },
    ])(
      "names none in the middle of a long section: $what",
      async ({ act: go }) => {
        const tall = numbers.slice(2);

        await open("/guide", <Headings tall={tall} />, {});
        await go(click);
        elementOf("g9").scrollIntoView();
        await advance(REST_MS);
        await readerScrolls(130);

        expect(current()).toStrictEqual(at("/guide#g9"));
      },
    );

    it("names none in the middle of a long section: a heading of the top, the page having come late", async () => {
      await open("/guide#g9", <Headings tall={numbers.slice(2)} />);
      elementOf("g9").scrollIntoView();
      await advance(REST_MS);
      await readerScrolls(130);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it.each([
      { after: "after a link", from: "/guide", scrolled: 0, id: "g9" },
      {
        after: "after a link to the one that the box starts with",
        from: "/guide",
        scrolled: 0,
        id: "g1",
      },
      {
        after: "on a page opened at it",
        from: "/guide#g9",
        scrolled: 8 * TALL,
        id: "g9",
      },
    ])(
      "names neither the box around the page nor a box beside the text in the middle of a long section: $after",
      async ({ from, scrolled, id }) => {
        page.scrolled = scrolled;
        await open(
          from,
          <Framed>
            <Headings tall={numbers} />
          </Framed>,
          {},
          FRAMED,
        );
        await click(id);
        await readerScrolls(130);

        expect(current()).toStrictEqual(at(`/guide#${id}`));
      },
    );

    it("names no box around the page that comes into the zone with the reader who goes back to a long section", async () => {
      page.below = 1500;
      await open(
        "/guide",
        <Framed>
          <Headings tall={numbers} />
        </Framed>,
        {},
        FRAMED,
      );
      await click("g12");
      await readerScrolls(1500);
      await readerScrolls(-1000);

      expect(current()).toStrictEqual(at("/guide#g12"));
    });

    it.each([
      { how: "in one go", pause: 2 * FRAME_MS },
      { how: "with a stop on the way", pause: REST_MS },
    ])(
      "names no box around the page when the reader has left that behind too, $how",
      async ({ pause }) => {
        page.below = 1500;
        await open(
          "/guide",
          <Framed>
            <Headings tall={numbers} />
          </Framed>,
          {},
          FRAMED,
        );
        await click("g12");
        scrollPage(page.scrolled + 130);
        await advance(pause);
        await readerScrolls(2000);

        expect(current()).toStrictEqual(at("/guide#g12"));
      },
    );

    it("names none in the middle of a long section: a heading that stays above the zone", async () => {
      await open(
        "/guide",
        <>
          <h2
            id="contents"
            ref={laidOut({ y: 60, height: 20, end: 0, position: "fixed" })}
          />
          <Headings tall={numbers} />
        </>,
        {},
      );
      await click("g9");
      await readerScrolls(130);

      expect(current()).toStrictEqual(at("/guide#g9"));
    });

    it.each([
      { id: "g4", margin: 0, padding: 0, distance: 30, to: "g5" },
      { id: "g4", margin: 80, padding: 0, distance: 30, to: "g5" },
      { id: "g4", margin: 0, padding: 80, distance: 30, to: "g5" },
      // The page cannot take the first and the last one where it takes others.
      { id: "g1", margin: 80, padding: 0, distance: 30, to: "g2" },
      { id: "g12", margin: 0, padding: 0, distance: -30, to: "g10" },
    ])(
      "names it when the reader scrolls as soon as the page rests at a section: $id under $margin and $padding px",
      async ({ id, margin, padding, distance, to }) => {
        document.documentElement.style.scrollPaddingTop = `${padding}px`;
        await open("/guide", <Headings margin={margin} />, {});
        await readerScrolls(700);
        fireEvent.click(screen.getByText(id));
        await advance(SOON_MS);
        await readerScrolls(distance);

        expect(current()).toStrictEqual(at(`/guide#${to}`));
      },
    );

    it.each([
      { at: "end", before: "g11", id: "g12", distance: -30, to: "g10" },
      { at: "top", before: "g1", id: "g2", distance: 30, to: "g3" },
    ])(
      "names it when the reader scrolls a little after a link between two sections that the page shows at its $at",
      async ({ before, id, distance, to }) => {
        await open("/guide", <Headings first={60} margin={80} />, {});
        await click(before);
        await click(id);
        await readerScrolls(distance);

        expect(current()).toStrictEqual(at(`/guide#${to}`));
      },
    );

    it.each([
      { id: "g4", y: 3 * SHORT, margin: 0, padding: 0, by: 30, to: "g5" },
      { id: "g4", y: 3 * SHORT - 80, margin: 80, padding: 0, by: 30, to: "g5" },
      { id: "g4", y: 3 * SHORT - 80, margin: 0, padding: 80, by: 30, to: "g5" },
      // The end of the page is not at a whole pixel.
      { id: "g12", y: 1567, margin: 0, padding: 0, by: -30, to: "g10" },
    ])(
      "names it when the reader scrolls as soon as the page has opened at a section: $id under $margin and $padding px",
      async ({ id, y, margin, padding, by, to }) => {
        document.documentElement.style.scrollPaddingTop = `${padding}px`;
        page.scrolled = Math.round(y);
        await load(`/guide#${id}`, <Headings margin={margin} />);
        await readerScrolls(by);

        expect(current()).toStrictEqual(at(`/guide#${to}`));
      },
    );

    it("names it when the reader scrolls soon after the app has centred a section", async () => {
      await open("/guide", <Headings />);
      fireEvent.click(screen.getByText("g9"));
      elementOf("g9").scrollIntoView({ block: "center" });
      await advance(SOON_MS);
      await readerScrolls(-100);

      expect(current()).toStrictEqual(at("/guide#g8"));
    });

    it("names it when the reader scrolls a little after a change of the query, the page being at a section", async () => {
      await open("/guide", <Headings />, {});
      await click("g3");
      await navigate({ lang: "en" });
      await readerScrolls(30);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("names it when the reader goes on a little after a change of the query", async () => {
      await open("/guide", <Headings />);
      await readerScrolls(560);
      await navigate({ lang: "en" });

      expect(current()).toStrictEqual(at("/guide#g5"));

      await readerScrolls(110);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });

    it("names it when the reader goes on a little after a navigation that has brought the page to the section, every render making a new spy", async () => {
      await open("/guide", <Headings />, {});
      renewSpy();
      await readerScrolls(560);
      await navigate({ lang: "en" });

      expect(page.scrolled).toBe(Math.round(4 * SHORT));
      expect(current()).toStrictEqual(at("/guide#g5"));

      await readerScrolls(30);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });

    it("names it when the reader goes on a little after a click on the link of the section in the address", async () => {
      await open("/guide", <Headings />, {});
      await readerScrolls(560);
      await click("g5");

      expect(current()).toStrictEqual(at("/guide#g5"));

      await readerScrolls(110);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });

    it("names it when the reader goes on at once after a click on the link of the section that the page is at", async () => {
      await open("/guide", <Headings />, {});
      await click("g5");
      fireEvent.click(screen.getByText("g5"));
      await advance(100);
      await readerScrolls(30);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });

    it.each(["below", "above"])(
      "names it when the reader scrolls a little after what is %s the section has loaded",
      async (where) => {
        await open("/guide", <Headings />, {});
        await click("g5");
        act(() => {
          relayOut({ [where]: 300 });
        });
        await readerScrolls(30);

        expect(current()).toStrictEqual(at("/guide#g6"));
      },
    );

    it("names it when the reader goes far while what is above the section loads", async () => {
      await open("/guide", <Headings />, {});
      await click("g5");
      page.above = 400;
      await readerScrolls(400 + 4 * SHORT);

      expect(current()).toStrictEqual(at("/guide#g10"));
    });

    it("names it when the reader goes to the top of a page that nothing has brought to the section of a link", async () => {
      await open("/guide", <Headings />);
      await readerScrolls(1500);
      await click("g3");

      expect(current()).toStrictEqual(at("/guide#g3"));

      scrollPage(0);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names it when the reader goes on a little after a click on a link to elsewhere", async () => {
      await open(
        "/guide",
        <>
          <a href="/api" target="_blank" rel="noreferrer">
            in a new tab
          </a>
          <Headings />
        </>,
      );
      await readerScrolls(560);
      fireEvent.click(screen.getByText("in a new tab"));
      await readerScrolls(110);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });

    it("names it soon after a scroll of a page that nothing has brought to the section it is opened at", async () => {
      await open("/guide#g9", <Headings />);
      scrollPage(200);
      await advance(SOON_MS);

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it("names it at a scroll after a link to a section that is not on the page", async () => {
      await open(
        "/guide",
        <>
          <Link routeName="guide" hash="renamed">
            renamed
          </Link>
          <Sections page="guide" />
        </>,
        {},
      );
      await click("renamed");

      expect(current()).toStrictEqual(at("/guide#g1"));

      await readerScrolls(150);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it.each([
      { what: "headings", content: <Headings />, id: "g3", next: "#g5" },
      {
        what: "a section that is not on the screen",
        content: <Headings />,
        id: "g9",
        next: "#g4",
      },
      {
        what: "a section that is on the screen long after its top",
        content: <Sections page="guide" />,
        id: "g2",
        next: "#g3",
      },
    ])(
      "follows a scroll that goes on when the link has scrolled nothing: $what",
      async ({ content, id, next }) => {
        await open("/guide", content);
        await click(id);

        await expect(addressesDuringScroll(600)).resolves.toContain(next);
      },
    );

    it("follows a scroll that goes on after a link that changes the query", async () => {
      await open("/guide", <Headings />);
      await readerScrolls(560);
      await navigate({ lang: "en" });

      await expect(addressesDuringScroll(600)).resolves.toContain("#g7");
    });

    it.each([
      {
        // Chromium ends each turn of a wheel.
        what: "each step of which ends",
        onStep: () => {
          fire("scrollend", page.scroller);
        },
      },
      {
        what: "a strip on the page going sideways by itself",
        onStep: () => {
          fire("scroll", screen.getByTestId("strip"));
        },
      },
    ])(
      "follows a scroll that starts right after a link, $what",
      async ({ onStep }) => {
        await open(
          "/guide",
          <>
            {links}
            <div data-testid="strip" />
            <Pages />
          </>,
        );
        fireEvent.click(screen.getByText("plain"));

        await expect(
          addressesDuringScroll(3 * LONG, onStep),
        ).resolves.toContain("#a2");
      },
    );

    it("follows the reader who goes up right after a link, by turns of a wheel", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Pages />
        </>,
      );
      await readerScrolls(8 * LONG);
      fireEvent.click(screen.getByText("plain"));

      const hashes = hashesFromNow();

      for (let turn = 0; turn < 9; turn++) {
        await advance(SOON_MS);
        scrollPage(page.scrolled - 100);
      }

      expect(hashes).toStrictEqual(["#a9", "#a8", "#a7", "#a6"]);
    });

    it("follows a scroll that goes on after a link to a page with nothing in the zone", async () => {
      await open(
        "/guide#g1",
        <>
          <Link routeName="guide" hash="">
            the page itself
          </Link>
          <Headings first={900} />
        </>,
        {},
      );
      await click("the page itself");

      expect(current()).toStrictEqual(noEntryAt("/guide"));

      await expect(addressesDuringScroll(1200)).resolves.toContain("#g3");
    });

    it.each([
      { way: "down", from: 200, distance: 1200, to: "#g2" },
      { way: "up", from: 2000, distance: -1200, to: "#g3" },
    ])(
      "follows a scroll that goes on after a link to a section that is not on the page: $way",
      async ({ from, distance, to }) => {
        page.scrolled = from;
        await open(
          "/guide",
          <>
            <Link routeName="guide" hash="renamed">
              renamed
            </Link>
            <Headings tall={numbers} />
          </>,
        );
        await click("renamed");

        expect(current()).toStrictEqual(noEntryAt("/guide#renamed"));

        await expect(addressesDuringScroll(distance)).resolves.toContain(to);
      },
    );

    it("follows a scroll that starts with the click on a link to a section that is not on the page", async () => {
      await open(
        "/guide",
        <>
          <Link routeName="guide" hash="renamed">
            renamed
          </Link>
          <Headings />
        </>,
      );
      fireEvent.click(screen.getByText("renamed"));

      await expect(addressesDuringScroll(1200)).resolves.toContain("#g5");
    });

    it("follows a scroll that starts as soon as the page has stopped away from the section of a link", async () => {
      await open("/guide", <Headings />);
      fireEvent.click(screen.getByText("g9"));
      scrollPage(690);
      await advance(3 * FRAME_MS);
      // Nothing comes into the zone now, or leaves it.
      scrollPage(700);
      await advance(200);

      await expect(addressesDuringScroll(600)).resolves.toContain("#g7");
    });

    it("follows a scroll that goes on when the zone rests between two sections a little longer than the spy waits", async () => {
      // One section leaves the zone, and the next comes a frame later: nothing
      // changes in it for 160 ms then.
      await open("/guide", <Sections page="guide" height={66} />);
      page.below = 3000;

      const seen = await addressesDuringScroll(300);

      expect(seen).toStrictEqual(["#g3", "#g5", "#g6", "#g7", "#g8"]);
    });

    it("follows a scroll that goes on over headings that stick", async () => {
      await open("/guide", <Headings position="sticky" />, {});
      await click("g3");

      await expect(addressesDuringScroll(600)).resolves.toContain("#g6");
    });

    /** The app writes the place of the reader into the query every `step` px. */
    const replacingQuery = (step: number) => (y: number) => {
      if (y % step === 0) {
        const search = { lang: String(y) };

        void router.navigate("guide", {}, search, { replace: true });
      }
    };

    it("follows a scroll during which the app replaces the query", async () => {
      await open("/guide", <Headings />, {});

      await expect(
        addressesDuringScroll(900, replacingQuery(30)),
      ).resolves.toStrictEqual(["#g2", "#g3", "#g4", "#g5", "#g6"]);
    });

    it("follows the reader away from the section of a link when every scroll makes a new spy", async () => {
      await open("/guide", <Headings />, {});
      await click("g9");

      let selector = "h2";
      const onScroll = () => {
        selector += ", h2";
        rerender(<Headings />, { selector });
      };

      document.addEventListener("scroll", onScroll);
      await readerScrolls(-360);
      document.removeEventListener("scroll", onScroll);

      expect(current()).toStrictEqual(at("/guide#g8"));
    });

    it("follows a scroll when every render makes a new spy", async () => {
      await open("/guide", <Headings />, {});
      renewSpy();

      await expect(addressesDuringScroll(900)).resolves.toStrictEqual([
        "#g2",
        "#g3",
        "#g4",
        "#g5",
        "#g6",
      ]);
    });

    it("follows a scroll during which the app replaces the query, when every render makes a new spy", async () => {
      await open("/guide", <Headings />, {});
      renewSpy();

      await expect(
        addressesDuringScroll(900, replacingQuery(180)),
      ).resolves.toStrictEqual(["#g2", "#g3", "#g4", "#g5", "#g6"]);
    });

    it("follows it after a guard has held a navigation, too", async () => {
      await open(
        "/guide",
        <>
          <Link routeName="held">held</Link>
          <Headings />
        </>,
        {},
      );
      fireEvent.click(screen.getByText("held"));
      await readerScrolls(1);
      await readerScrolls(SHORT);
      endGuard(false);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g3"));

      await expect(
        addressesDuringScroll(720, replacingQuery(30)),
      ).resolves.toStrictEqual(["#g3", "#g4", "#g5", "#g6"]);
    });

    it.each([
      // One that a transform moves, or one in a box of a shadow tree.
      { what: "a page", content: <Headings />, by: 400, to: "g6" },
      {
        what: "a page with a title that stays beside the text",
        content: (
          <>
            <Beside />
            <Headings />
          </>
        ),
        by: 400,
        to: "g6",
      },
      {
        what: "slides, the edge of one a fraction of a pixel in the window",
        content: <Sections page="guide" height={WINDOW} />,
        by: WINDOW - 0.3,
        to: "g4",
      },
    ])(
      "names the section in the zone when no event tells of the scroll: $what",
      async ({ content, by, to }) => {
        await open("/guide", content, {});
        await click("g3");
        page.shifted = by;
        act(look);
        await advance(REST_MS);

        expect(current()).toStrictEqual(at(`/guide#${to}`));
      },
    );

    it.each([
      { where: "a section comes into the zone", tall: [], by: 904, to: "g7" },
      // Its heading is above the window.
      { where: "a long one goes on", tall: numbers, by: 1000, to: "g2" },
    ])(
      "names the section that the reader has gone to from a place that never leaves the window: $where",
      async ({ tall, by, to }) => {
        await open(
          "/guide",
          <>
            <Link routeName="guide" hash="top">
              top
            </Link>
            <header
              id="top"
              ref={laidOut({ y: 0, height: 40, end: 40, position: "fixed" })}
            />
            <Headings tall={tall} />
          </>,
          {},
        );
        await click("top");

        expect(current()).toStrictEqual(noEntryAt("/guide#top"));

        await readerScrolls(by);

        expect(current()).toStrictEqual(at(`/guide#${to}`));
      },
    );

    it("names the section in the zone when the reader has left the one in the address before the spy starts", async () => {
      page.scrolled = Math.round(6 * SHORT);
      await open("/guide#g3", <Headings />, {});

      expect(current()).toStrictEqual(at("/guide#g8"));
    });

    it.each([
      { under: "browser-plugin", plugins: [] },
      { under: "navigation-plugin", plugins: [startedByBrowser("push")] },
    ])(
      "names the section in the zone when the reader has left the one in the address before the app takes the server's page over, under `$under`",
      async ({ plugins }) => {
        const server = createRouter(routes);
        const served = serializeRouterState(
          await server.start("/guide?lang=en"),
        );

        server.dispose();
        // The commit that ends hydration replaces the server's query.
        startRouter = () => {
          router.usePlugin(...plugins);

          return hydrateRouter(router, served);
        };
        page.scrolled = Math.round(6 * SHORT);
        await open("/guide?lang=de#g3", <Headings />, {});

        expect(router.getState()?.search).toStrictEqual({ lang: "de" });
        expect(current()).toStrictEqual(at("/guide#g8"));
      },
    );

    it.each([true, false])(
      "names the section in the zone when a navigation comes right after the scroll, and replaces the entry: %s",
      async (replace) => {
        await open("/guide", <Headings />);
        fireEvent.click(screen.getByText("g3"));
        elementOf("g3").scrollIntoView();
        await advance(REST_MS);
        scrollPage(page.scrolled + 3 * SHORT);
        await advance(60);
        await navigate({ lang: "en" }, { replace });

        expect(current()).toStrictEqual(at("/guide#g7"));
      },
    );

    it("names the section in the zone when the one of a link leaves the page", async () => {
      await open("/guide", <Headings />, {});
      await click("g3");
      rerender(<Headings without={3} />);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it.each([
      { how: "by itself", follow: () => advance(0) },
      {
        how: "with a new query",
        follow: () => navigate({ lang: "en" }, { replace: true }),
      },
    ])(
      "names the first section in the zone when the app takes the one of a link away $how",
      async ({ follow }) => {
        function Cards({ without }: Readonly<{ without?: number }>): ReactNode {
          return numbers
            .filter((n) => n <= 6 && n !== without)
            .map((n, index) => {
              const y = 125 + 50 * (index - 2);

              return (
                <h2
                  key={n}
                  id={`g${n}`}
                  ref={laidOut({ y, height: 20, end: y + 50 })}
                />
              );
            });
        }

        await open("/guide", <Cards />, {});
        await click("g3");
        rerender(<Cards without={3} />);
        await follow();
        await advance(REST_MS);

        // The fourth stands in the zone since the opening, the sixth comes.
        expect(current()).toStrictEqual(at("/guide#g4"));
      },
    );
  });

  describe("the page changes meanwhile, and may never stop (#3428)", () => {
    it.each([
      { next: "draws sections of its own", keyOf: (name: string) => name },
      { next: "gives the sections of this one new ids", keyOf: () => "kept" },
    ])(
      "names each section of the next page that the reader comes to beside a clock: the page $next",
      async ({ keyOf }) => {
        await open(
          "/guide",
          <>
            {links}
            <Clock />
            <Pages keyOf={keyOf} />
          </>,
          {},
        );
        await click("plain");

        const opened = current();
        const time = screen.getByRole("time").textContent;

        await readerScrolls(2 * LONG);

        expect(screen.getByRole("time").textContent).not.toBe(time);
        expect([opened, current()]).toStrictEqual([
          at("/api#a1"),
          at("/api#a3"),
        ]);
      },
    );

    it("names the section of the next page, and no title beside it, when the page takes over the elements of this one where they stand", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Beside />
          <Pages keyOf={() => "kept"} />
        </>,
        {},
      );
      await click("cleared");

      expect(current()).toStrictEqual(at("/api#a1"));
    });

    it("names the section in the zone beside a clock when the content of the page comes late", async () => {
      await open("/guide", <Clock />);
      rerender(
        <>
          <Clock />
          <Pages />
        </>,
      );
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g1"));
    });

    it.each([100, 2 * FRAME_MS, FRAME_MS])(
      "names each section that the reader comes to while the page is drawn anew every %i ms",
      async (every) => {
        await open(
          "/guide",
          <Redrawn every={every}>
            <Pages />
          </Redrawn>,
        );

        const opened = current();
        const first = elementOf("g1");

        await readerScrolls(2 * LONG);

        expect(elementOf("g1")).not.toBe(first);
        expect([opened, current()]).toStrictEqual([
          at("/guide#g1"),
          at("/guide#g3"),
        ]);
      },
    );

    it("names a long section that the reader jumps into while the page is drawn anew all the time", async () => {
      await open(
        "/guide",
        <Redrawn every={100}>
          <Headings tall={[4]} />
        </Redrawn>,
      );
      await readerScrolls(5 * SHORT);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("names the section of a link as long as it is in the zone, the page being drawn anew all the time", async () => {
      await open(
        "/guide",
        <Redrawn every={100}>
          <Headings margin={230} />
          <Late y={4 * SHORT - 60} />
        </Redrawn>,
        {},
      );
      await click("g5");
      await readerScrolls(6);

      expect(current()).toStrictEqual(at("/guide#g5"));

      await readerScrolls(2 * SHORT);

      expect(current()).toStrictEqual(at("/guide#g7"));
    });

    it.each([
      // The one before it stands in the zone, too, and right under its top.
      { by: [60], section: "g6" },
      // Its last 2 px are in the zone.
      { by: [60, -32], section: "g3" },
    ])(
      "names the same section when the page is drawn anew around the reader: $section",
      async ({ by, section }) => {
        const content = (times: number) => (
          <Sections key={times} page="guide" height={50} />
        );

        await open("/guide", content(1));
        relayOut({ below: WINDOW });

        for (const distance of by) {
          await readerScrolls(distance);
        }

        expect(current()).toStrictEqual(at(`/guide#${section}`));

        rerender(content(2));
        await advance(REST_MS);

        expect(current()).toStrictEqual(at(`/guide#${section}`));
      },
    );

    it.each(["/guide", "/guide/"])(
      "names the same section when a change of the query draws the page opened at %s anew around the reader",
      async (address) => {
        const content = (times: number) => (
          <Sections key={times} page="guide" height={50} />
        );

        await open(address, content(1));
        relayOut({ below: WINDOW });
        await readerScrolls(60);

        const hashes = hashesFromNow();

        await act(async () => {
          await router.navigate("guide", {}, { lang: "en" });
        });
        rerender(content(2));
        await advance(REST_MS);

        expect(hashes).toStrictEqual(["#g6"]);
      },
    );

    it("names the same section when a change of the query draws the box that scrolls anew around the reader", async () => {
      const content = (times: number) => (
        <main
          key={times}
          ref={(box) => {
            if (box) {
              scrollIn(box, 0);
            }
          }}
        >
          <Sections page="guide" height={50} />
        </main>
      );
      const spy = {
        selector: "h2",
        scrollContainer: () => screen.queryByRole("main"),
      };

      await open("/guide", content(1), undefined, spy);
      relayOut({ below: WINDOW });
      await readerScrolls(60);

      const hashes = hashesFromNow();

      rerender(content(2), spy);
      await navigate({ lang: "en" });
      await readerScrolls(50);

      expect(hashes).toStrictEqual(["#g6", "#g8"]);
    });

    it("names a section that grows when it is drawn anew, and moves the current one out of the zone", async () => {
      const content = (first: number) => (
        <Fragment key={first}>
          <h2 id="g1" ref={laidOut({ y: 0, height: first, end: first })} />
          <h2
            id="g2"
            ref={laidOut({ y: first, height: LONG, end: first + TALL })}
          />
        </Fragment>
      );

      await open("/guide", content(130));

      expect(current()).toStrictEqual(at("/guide#g2"));

      rerender(content(TALL));
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g1"));
    });

    it.each([true, false])(
      "names a section that comes into the zone when the current one gets shorter, both drawn anew or not: %s",
      async (isRedrawn) => {
        const content = (first: number) => (
          <Fragment key={isRedrawn ? first : "one"}>
            <h2
              id="g1"
              ref={laidOut({ y: 130, height: 40, end: 130 + first })}
            />
            <h2
              id="g2"
              ref={laidOut({ y: 130 + first, height: 40, end: 2 * TALL })}
            />
          </Fragment>
        );

        await open("/guide", content(LONG));

        expect(current()).toStrictEqual(at("/guide#g1"));

        rerender(content(60));
        await advance(REST_MS);

        expect(current()).toStrictEqual(at("/guide#g2"));
      },
    );

    it("names each section that the reader comes to under a header that sticks to the window, the text being drawn anew all the time", async () => {
      await open(
        "/guide",
        <>
          <h2
            id="header"
            ref={laidOut({ y: 0, height: 60, end: 0, position: "sticky" })}
          />
          <Redrawn every={100}>
            <Headings />
          </Redrawn>
        </>,
        undefined,
        { rootMargin: "0% 0% -60% 0%" },
      );

      expect(current()).toStrictEqual(noEntryAt("/guide#header"));

      const hashes = hashesFromNow();

      for (let times = 0; times < 3; times++) {
        await readerScrolls(SHORT);
      }

      expect(hashes).toStrictEqual(["#g3", "#g4", "#g5"]);
    });

    it("names the same section while another part of the page is drawn anew", async () => {
      const content = (times: number) => (
        <>
          <div>
            <Late y={130} />
          </div>
          <div key={times}>
            <h2 id="g1" ref={laidOut({ y: 190, height: 40, end: TALL })} />
          </div>
        </>
      );

      await open("/guide", content(1));

      expect(current()).toStrictEqual(noEntryAt("/guide#late"));

      rerender(content(2));
      await advance(REST_MS);

      expect(current()).toStrictEqual(noEntryAt("/guide#late"));
    });

    it.each([
      { how: "next to it", Block: Fragment, isAnew: false, height: 40 },
      { how: "in blocks", Block: "div", isAnew: false, height: 40 },
      {
        how: "next to it, all anew",
        Block: Fragment,
        isAnew: true,
        height: 40,
      },
      { how: "in blocks, all anew", Block: "div", isAnew: true, height: 40 },
      {
        how: "each one deeper in a list",
        Block: "div",
        isAnew: false,
        height: 40,
        step: 20,
      },
      { how: "as empty anchors", Block: "div", isAnew: false, height: 0 },
    ] as const)(
      "names the same section while the page adds others after it: $how",
      async ({ Block, isAnew, height, step = 0 }) => {
        const content = (count: number) => (
          <Fragment key={isAnew ? count : "one"}>
            {numbers.slice(0, count).map((n) => {
              const y = 70 + 60 * n;

              return (
                <Block key={n}>
                  <h2
                    id={`g${n}`}
                    ref={laidOut({
                      y,
                      height,
                      end: y + 40,
                      indent: 20 + n * step,
                    })}
                  />
                </Block>
              );
            })}
          </Fragment>
        );

        await open("/guide", content(1));

        const hashes = hashesFromNow();

        // The second one is in the zone, too.
        for (const count of [2, 3]) {
          rerender(content(count));
          await advance(REST_MS);
        }

        expect(hashes).toStrictEqual([]);
        expect(current()).toStrictEqual(at("/guide#g1"));
      },
    );

    it("names the same section when the page adds an empty anchor on the line of its heading", async () => {
      const content = (isMarked: boolean) => (
        <>
          {isMarked && (
            <h2 id="mark" ref={laidOut({ y: 130, height: 0, end: 0 })} />
          )}
          <h2 id="g1" ref={laidOut({ y: 130, height: 40, end: TALL })} />
        </>
      );

      await open("/guide", content(false));

      const hashes = hashesFromNow();

      rerender(content(true));
      await advance(REST_MS);

      expect(hashes).toStrictEqual([]);
      expect(current()).toStrictEqual(at("/guide#g1"));
    });

    it.each([
      {
        after: "the title above it",
        isTextBeside: false,
        content: (text: ReactNode) => (
          <>
            <h2 id="opened" ref={laidOut({ y: 90, height: 40, end: 130 })} />
            {text}
          </>
        ),
      },
      {
        after: "the title to the left of it",
        isTextBeside: true,
        content: (text: ReactNode) => (
          <>
            <h2 id="opened" ref={laidOut({ y: 130, height: 40, end: 170 })} />
            {text}
          </>
        ),
      },
      {
        after: "the title to the right of it",
        isTextBeside: false,
        content: (text: ReactNode) => (
          <>
            <h2
              id="opened"
              ref={laidOut({ y: 130, height: 40, end: 170, isBeside: true })}
            />
            {text}
          </>
        ),
      },
      {
        after: "the box around it",
        isTextBeside: false,
        content: (text: ReactNode) => (
          <div id="opened" ref={laidOut({ y: 130, height: TALL, end: 0 })}>
            {text}
          </div>
        ),
      },
    ])(
      "names the section of a text that comes later than $after",
      async ({ isTextBeside, content }) => {
        const spy = { selector: "div, h2" };

        await open("/guide", content(null), undefined, spy);

        expect(current()).toStrictEqual(noEntryAt("/guide#opened"));

        rerender(
          content(
            <h2
              id="g1"
              ref={laidOut({
                y: 200,
                height: 40,
                end: TALL,
                isBeside: isTextBeside,
              })}
            />,
          ),
          spy,
        );
        await advance(REST_MS);

        expect(current()).toStrictEqual(at("/guide#g1"));
      },
    );

    it.each([
      { from: "another one", Place: "h2" },
      { from: "a place that is no anchor", Place: "div" },
    ] as const)(
      "names a section that the page adds as the reader comes to it from $from",
      async ({ Place }) => {
        const content = (text: ReactNode) => (
          <>
            <Place
              id="g1"
              ref={laidOut({ y: 180, height: 40, end: 2 * TALL })}
            />
            {text}
          </>
        );

        await open("/guide#g1", content(null));

        expect(current()).toStrictEqual(at("/guide#g1"));

        scrollPage(50);
        await advance(FRAME_MS);
        // It would have been below the zone before.
        rerender(
          content(<h2 id="g2" ref={laidOut({ y: 250, height: 40, end: 0 })} />),
        );
        await advance(REST_MS);

        expect(current()).toStrictEqual(at("/guide#g2"));
      },
    );

    it.each([
      {
        how: "writes the ids of the sections again",
        write: (element: Element, id: string) => {
          element.setAttribute("id", id);
        },
      },
      {
        // A list of contents may do so, to look for ids that are there twice.
        how: "takes the ids of the sections away and sets them again",
        write: (element: Element, id: string) => {
          element.removeAttribute("id");
          element.setAttribute("id", id);
        },
      },
    ])("names the same section when the app $how", async ({ write }) => {
      await open("/guide", <Sections page="guide" />);
      await readerScrolls(3 * LONG);
      // The section after it is in the zone still.
      await readerScrolls(70 - LONG);

      expect(current()).toStrictEqual(at("/guide#g3"));

      for (const element of page.places.keys()) {
        write(element, element.id);
      }

      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it.each([1, 2])(
      "names the same section when the page is drawn anew, and each one has a part of the same name: g%i",
      async (n) => {
        const content = (times: number) =>
          [1, 2].map((part) => (
            <Fragment key={part * times}>
              <h2
                id={`g${part}`}
                ref={laidOut({
                  y: (part - 1) * TALL + 130,
                  height: 40,
                  end: part * TALL,
                })}
              />
              <h2
                id="part"
                ref={laidOut({
                  y: (part - 1) * TALL + 190,
                  height: 40,
                  end: (part + 1) * TALL,
                })}
              />
            </Fragment>
          ));

        vi.spyOn(console, "warn").mockReturnValue();
        await open("/guide", content(1));
        await readerScrolls((n - 1) * TALL);

        expect(current()).toStrictEqual(at(`/guide#g${n}`));

        rerender(content(3));
        await advance(REST_MS);

        expect(current()).toStrictEqual(at(`/guide#g${n}`));
      },
    );

    it("names a long section, and no title beside it that is drawn anew all the time", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Redrawn every={100}>
            <Beside />
          </Redrawn>
          <Headings tall={[2]} />
        </>,
        {},
      );
      await click("g2");
      await readerScrolls(LONG);

      expect(current()).toStrictEqual(at("/guide#g2"));

      const hashes = hashesFromNow();

      await click("the page itself");

      expect(hashes).toStrictEqual(["", "#g2"]);
    });

    it.each([
      {
        when: "with the page",
        restoration: { behavior: "smooth" } as const,
        scrollsItself: () => Promise.resolve(),
      },
      {
        when: "0.3 s after it",
        restoration: undefined,
        scrollsItself: async () => {
          // The page before it fades out first.
          await advance(300);
          scrollPage(0, "smooth");
        },
      },
      {
        when: "with the page, a strip going sideways by itself",
        restoration: { behavior: "smooth" } as const,
        scrollsItself: async () => {
          for (let passed = 0; passed < REST_MS; passed += FRAME_MS) {
            fire("scroll", screen.getByTestId("strip"));
            await advance(FRAME_MS);
          }
        },
      },
    ])(
      "names no section that the page passes on its way to the top after a link, which begins $when",
      async ({ restoration, scrollsItself }) => {
        await open(
          "/guide",
          <>
            {links}
            <div data-testid="strip" />
            <Pages height={TALL} />
          </>,
          restoration,
        );
        await readerScrolls(3 * TALL);

        const hashes = hashesFromNow();

        fireEvent.click(screen.getByText("plain"));
        await scrollsItself();
        await advance(REST_MS);
        await readerScrolls(3 * TALL);
        fireEvent.click(screen.getByText("the page itself"));
        await scrollsItself();
        await advance(REST_MS);

        expect(hashes).toStrictEqual(["#g4", "#a1", "#a4", "", "#g1"]);
      },
    );

    it("names no section that the page passes on its way to the top after a link, its headings coming late", async () => {
      const content = (name?: string) => (
        <>
          {links}
          {/* It keeps the page as long as it was. */}
          <div ref={laidOut({ y: 0, height: 0, end: 12 * TALL })} />
          {name && <Sections key={name} page={name} height={TALL} />}
        </>
      );

      await open("/guide", content("guide"), { behavior: "smooth" });
      await readerScrolls(3 * TALL);

      const hashes = hashesFromNow();

      fireEvent.click(screen.getByText("plain"));
      rerender(content());
      await advance(400);
      rerender(content("api"));
      await advance(REST_MS);

      expect(hashes).toStrictEqual(["#g4", "#a1"]);
    });

    it("names the section in the zone of a page that comes back with its elements", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Kept name="guide">
            <Sections page="guide" />
          </Kept>
        </>,
        {},
      );
      await readerScrolls(4 * LONG);

      expect(current()).toStrictEqual(at("/guide#g5"));

      await click("cleared");

      const hashes = hashesFromNow();

      await click("the page itself");

      expect(hashes).toStrictEqual(["", "#g1"]);
    });

    it("names the section of a link when the reader scrolls a little, and another one ends at the top of the zone", async () => {
      await open(
        "/guide",
        <Redrawn every={100}>
          <Headings margin={230} />
          <Late y={4 * SHORT - 128} />
        </Redrawn>,
        {},
      );
      await click("g5");
      await readerScrolls(-6);

      expect(current()).toStrictEqual(at("/guide#g5"));

      await readerScrolls(2 * SHORT);

      expect(current()).toStrictEqual(at("/guide#g7"));
    });

    it("names the section of a link to another page when the reader scrolls a little as soon as the page has come to it", async () => {
      const content = (
        <>
          <Link routeName="api" hash="a5">
            to a section of another page
          </Link>
          <Pages height={50} />
        </>
      );

      await open("/guide", content, {});
      relayOut({ below: WINDOW });
      // Every section of this page is above the zone.
      await readerScrolls(WINDOW);
      document.documentElement.style.scrollPaddingTop = "130px";
      fireEvent.click(screen.getByText("to a section of another page"));
      await advance(SOON_MS - 2 * FRAME_MS);

      expect(page.scrolled).toBe(4 * 50 - 130);

      // The next section is nearer to the top of the zone then.
      await readerScrolls(20);

      expect(current()).toStrictEqual(at("/api#a5"));

      await readerScrolls(100);

      expect(current()).toStrictEqual(at("/api#a8"));
    });

    it("names the section that the reader comes to before the browser has told where the zone is", async () => {
      await load("/guide#g1", <Pages />);
      await readerScrolls(100);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names the section in the zone after a link when an anchor comes right before the spy looks, and soon goes", async () => {
      await open("/guide", loading(true), {});

      const hashes = hashesFromNow();

      fireEvent.click(screen.getByText("the page itself"));
      // The spy looks 0.65 s after the click.
      await advance(560);
      rerender(loading(false));
      await advance(160);
      rerender(loading(true));
      await advance(REST_MS);

      expect(hashes).toStrictEqual(["", "#g1"]);
    });

    it("names the section in the zone after a link when an anchor is drawn anew all the time", async () => {
      await open(
        "/guide",
        <>
          {links}
          <Redrawn every={100}>
            <Late />
          </Redrawn>
          <Pages />
        </>,
        {},
      );

      const hashes = hashesFromNow();

      await click("the page itself");

      expect(hashes).toStrictEqual(["", "#g1"]);
    });

    it("names a long section that the reader has come into when an anchor comes far below right after", async () => {
      const headings = <Headings count={3} first={500} tall={[2]} />;

      await open("/guide", headings);
      // The heading comes into the zone, and leaves it through the top.
      scrollPage(300);
      await advance(3 * FRAME_MS);
      scrollPage(700);
      await advance(3 * FRAME_MS);
      rerender(headings, undefined, <Late y={6000} />);
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names no box around the page when the reader scrolls right after it is drawn anew", async () => {
      const content = (times: number) => (
        <Framed>
          <Sections key={times} page="guide" />
        </Framed>
      );

      await open("/guide", content(1), {}, FRAMED);
      await readerScrolls(LONG);

      const hashes = hashesFromNow();

      rerender(content(2), FRAMED);
      await readerScrolls(LONG);

      expect(hashes).toStrictEqual(["#g3"]);
    });

    it("names no box around the page when an anchor has no box itself", async () => {
      await open(
        "/guide",
        <>
          <Framed>
            <Headings />
          </Framed>
          <h2
            id="closed"
            ref={laidOut({ y: 0, height: 0, end: 0, position: "hidden" })}
          />
        </>,
        {},
        FRAMED,
      );

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names no anchor without a box, which a chart draws anew all the time, in a zone from the top of the screen", async () => {
      page.scrolled = LONG + 50;
      await load(
        "/guide",
        <>
          <div data-testid="chart" />
          <Sections page="guide" />
        </>,
        undefined,
        { rootMargin: "0% 0% -80% 0%" },
      );

      const hashes = hashesFromNow();
      const chart = screen.getByTestId("chart");
      // The spy looks when one has been reported, and the next one has not.
      const timer = setInterval(() => {
        const mark = document.createElement("h2");

        mark.id = "mark";
        layOut(mark, { y: 0, height: 0, end: 0, position: "hidden" });
        chart.replaceChildren(mark);
      }, 7);

      await advance(REST_MS);
      clearInterval(timer);

      expect(hashes).toStrictEqual(["#g2"]);
    });

    it("names the section in a zone that is the top edge of the screen", async () => {
      await open(
        "/guide",
        <Sections page="guide" />,
        {},
        { rootMargin: "0% 0% -100% 0%" },
      );
      await click("g5");
      // The end of it was at the edge.
      await readerScrolls(-10);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("names the section in a zone that is the left edge of the screen", async () => {
      await open("/guide", <Sections page="guide" height={100} />, undefined, {
        rootMargin: "-20% -100% -60% 0%",
      });

      expect(current()).toStrictEqual(at("/guide#g3"));
    });

    it("names the section in the zone when a heading without an `id` stands above it", async () => {
      await open(
        "/guide",
        <>
          <h2 ref={laidOut({ y: 125, height: 20, end: 0 })} />
          <Headings />
        </>,
      );

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it.each([
      {
        when: "starts long after the page",
        address: "/guide",
        before: () => {},
        after: () => {
          void router.start();
        },
      },
      {
        when: "waits long for the guard of its first page",
        address: "/held",
        before: () => {
          void router.start();
        },
        after: () => {
          endGuard(true);
        },
      },
    ])(
      "names the section in the zone when the router $when",
      async ({ address, before, after }) => {
        globalThis.history.replaceState(null, "", address);
        router = createRouter(routes);
        router.usePlugin(browserPluginFactory());
        before();
        render(
          <RouterProvider router={router} scrollSpy={{ selector: "h2" }}>
            <Headings />
          </RouterProvider>,
        );
        await advance(REST_MS);

        expect(globalThis.location.hash).toBe("");

        after();
        await advance(REST_MS);

        expect(globalThis.location.hash).toBe("#g2");
      },
    );
  });

  it("says nothing of a scroll once the router has stopped", async () => {
    const onError = vi.fn();

    globalThis.addEventListener("error", onError);
    await open("/guide#g3", <Headings />, {});
    router.stop();
    await readerScrolls(SHORT);
    globalThis.removeEventListener("error", onError);

    expect(onError).not.toHaveBeenCalled();
    expect(globalThis.location.hash).toBe("#g3");
  });

  it("listens to no scroll once a navigation has taken it down", async () => {
    await open("/guide#g5", <Headings />);
    router.subscribe(() => {
      unmount();
    });
    // The spy made now hears of a navigation after that.
    rerender(<Headings />, { selector: "h2, h3" });
    await advance(REST_MS);

    const listen = vi.spyOn(globalThis, "addEventListener");

    await navigate({ lang: "en" });

    expect(listen.mock.calls.map(([type]) => type)).not.toContain("scroll");
  });

  describe("another part of the page has a spy of its own", () => {
    /** The headings of the first part and of the other one, by their places. */
    async function openParts(first: number[], other: number[]): Promise<void> {
      const heading = (y: number) => ({
        ref: laidOut({ y, height: 40, end: y + 4 * TALL }),
      });

      await open(
        "/guide",
        first.map((y, i) => <h2 key={y} id={`g${i + 1}`} {...heading(y)} />),
      );
      render(
        <RouterProvider router={router} scrollSpy={{ selector: "h3" }}>
          {other.map((y, i) => (
            <h3 key={y} id={`o${i + 1}`} {...heading(y)} />
          ))}
        </RouterProvider>,
      );
      await advance(REST_MS);
    }

    it("names the section of the other part that the reader has come to", async () => {
      await openParts([0, 300], [380]);
      await readerScrolls(160);

      expect(current()).toStrictEqual(noEntryAt("/guide#o1"));

      // The last section of the first part leaves the zone.
      await readerScrolls(80);

      expect(current()).toStrictEqual(noEntryAt("/guide#o1"));
    });

    it("names the section of the first part that the reader has come back to", async () => {
      await openParts([0, 300], [360, 410]);
      await readerScrolls(240);

      expect(current()).toStrictEqual(noEntryAt("/guide#o1"));

      // The second section of the other part leaves the zone.
      await readerScrolls(-75);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("follows a scroll that goes on from one part to the other and back", async () => {
      await openParts([0, 300], [600, 900]);

      await expect(addressesDuringScroll(840)).resolves.toStrictEqual([
        "",
        "#g2",
        "#o1",
        "#o2",
      ]);
      await expect(addressesDuringScroll(-840)).resolves.toStrictEqual([
        "#o2",
        "#o1",
        "#g2",
      ]);
    });
  });

  describe("in a deck, whose slides go on to the right", () => {
    const slides = <Sections page="guide" height={800} />;
    const zone = { rootMargin: "0px -49% 0px -49%" };

    beforeEach(() => {
      page.isSideways = true;
    });

    it("keeps the slide of a link, and names the one that the reader goes on to", async () => {
      await open("/guide", slides, {}, zone);
      await click("g3");

      expect(page.scrolled).toBe(1600);
      expect(current()).toStrictEqual(at("/guide#g3"));

      scrollPage(2400, "smooth");
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it("keeps the slide a page is opened at when the app brings the deck to it later, and names the one that the reader goes on to", async () => {
      await open("/guide#g5", slides, undefined, zone);
      elementOf("g5").scrollIntoView({ behavior: "smooth" });
      await advance(REST_MS);

      expect(page.scrolled).toBe(3200);
      expect(current()).toStrictEqual(at("/guide#g5"));

      scrollPage(4000, "smooth");
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g6"));
    });
  });

  describe("in a scroll container", () => {
    /** Opens a page of a box that starts `top` px below the top of the window. */
    async function openBox(
      address: string,
      top: number,
      isSpyTold = true,
    ): Promise<void> {
      function Box(): ReactNode {
        return (
          <>
            <Link routeName="guide" hash="content">
              to the content
            </Link>
            <Link routeName="guide" hash="top">
              to the top
            </Link>
            <header
              id="top"
              ref={laidOut({ y: 0, height: top, end: 0, position: "fixed" })}
            />
            <main
              id="content"
              ref={(box) => {
                if (box) {
                  scrollIn(box, top);
                }
              }}
            >
              <Headings />
            </main>
          </>
        );
      }

      const scrollContainer = () => screen.queryByRole("main");

      await open(
        address,
        <Box />,
        { scrollContainer },
        isSpyTold ? { scrollContainer } : {},
      );
    }

    it("keeps the section of a link until the reader scrolls the box", async () => {
      await openBox("/guide", 50);
      await click("g3");

      expect(current()).toStrictEqual(at("/guide#g3"));

      await readerScrolls(6);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it.each([true, false])(
      "names the section in the zone when the reader scrolls as soon as the box rests at one: the spy is told of the box: %s",
      async (isSpyTold) => {
        await openBox("/guide", 50, isSpyTold);
        fireEvent.click(screen.getByText("g4"));
        await advance(SOON_MS);
        await readerScrolls(30);

        expect(current()).toStrictEqual(at("/guide#g5"));
      },
    );

    it.each([true, false])(
      "keeps the section when a navigation that leaves the hash alone brings the box to it: the spy is told of the box: %s",
      async (isSpyTold) => {
        await openBox("/guide", 50, isSpyTold);
        await readerScrolls(560);

        expect(current()).toStrictEqual(at("/guide#g5"));

        await navigate({ lang: "en" });

        expect(page.scrolled).toBe(Math.round(4 * SHORT));
        expect(current()).toStrictEqual(at("/guide#g5"));
      },
    );

    it("names the section in the zone when the reader goes on at once after a click on the link of the section that the box is at", async () => {
      await openBox("/guide", 50);
      await click("g4");
      fireEvent.click(screen.getByText("g4"));
      await advance(100);
      await readerScrolls(30);

      expect(current()).toStrictEqual(at("/guide#g5"));
    });

    it.each([true, false])(
      "names no section that the box passes on its way to the top after a link: the spy is told of the box: %s",
      async (isSpyTold) => {
        const scrollContainer = () => screen.queryByRole("main");

        await open(
          "/guide",
          <>
            <Link routeName="guide" hash="">
              the page itself
            </Link>
            <h2
              id="title"
              ref={laidOut({ y: 0, height: 60, end: 0, position: "fixed" })}
            />
            <main
              ref={(box) => {
                if (box) {
                  scrollIn(box, 0);
                }
              }}
            >
              <Sections page="guide" height={TALL} />
            </main>
          </>,
          { scrollContainer, behavior: "smooth" },
          isSpyTold ? { scrollContainer } : {},
        );
        await readerScrolls(3 * TALL);

        const hashes = hashesFromNow();

        await click("the page itself");

        expect(hashes).toStrictEqual(["", "#g1"]);
      },
    );

    it("names the section in the zone soon after a link has brought the box to its top", async () => {
      const scrollContainer = () => screen.queryByRole("main");

      await open(
        "/guide",
        <>
          <Link routeName="guide" hash="">
            the page itself
          </Link>
          <main
            ref={(box) => {
              if (box) {
                scrollIn(box, 0);
              }
            }}
          >
            <Sections page="guide" />
          </main>
        </>,
        { scrollContainer },
        { scrollContainer },
      );
      await readerScrolls(4 * LONG);
      fireEvent.click(screen.getByText("the page itself"));
      await advance(2 * SOON_MS);

      expect(current()).toStrictEqual(at("/guide#g1"));
    });

    it("names the section in the zone after a link when another anchor leaves the box as it comes to rest, and the page has one beside the box", async () => {
      const content = (isOver: boolean) => (
        <>
          <Link routeName="guide" hash="">
            the page itself
          </Link>
          <Beside />
          <main
            ref={(box) => {
              if (box) {
                scrollIn(box, 50);
              }
            }}
          >
            <Loading isOver={isOver} />
            <Headings />
          </main>
        </>
      );

      await open("/guide", content(false), undefined, {
        scrollContainer: () => screen.queryByRole("main"),
      });
      fireEvent.click(screen.getByText("the page itself"));
      await advance(2 * SOON_MS);
      rerender(content(true));
      await advance(REST_MS);

      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("names the first section in the zone of the box when the app tells of it later", async () => {
      let isTold = false;
      const content = (
        <main
          ref={(box) => {
            if (box) {
              scrollIn(box, 110);
            }
          }}
        >
          <Late y={25} />
          <Headings first={105} />
        </main>
      );

      await open("/guide", content, undefined, {
        scrollContainer: () => (isTold ? screen.queryByRole("main") : null),
      });

      expect(current()).toStrictEqual(noEntryAt("/guide#late"));

      isTold = true;
      // The spy asks for the box when something on the page has changed.
      rerender(content, undefined, <p />);
      await advance(REST_MS);

      // It has been in the zone of the window, too.
      expect(current()).toStrictEqual(at("/guide#g2"));
    });

    it("takes a section above the box for one the reader has left", async () => {
      // It stands 20 px below the top of the window, where the box is not.
      page.scrolled = 450;
      await openBox("/guide#g3", 110);

      expect(current()).toStrictEqual(at("/guide#g4"));
    });

    it.each([
      { link: "to the content", what: "the box itself", id: "content" },
      { link: "to the top", what: "what is outside it", id: "top" },
    ])("follows the reader after a link to $what", async ({ link, id }) => {
      await openBox("/guide", 50);
      await click(link);

      expect(current()).toStrictEqual(noEntryAt(`/guide#${id}`));

      await readerScrolls(5 * SHORT);

      expect(current()).toStrictEqual(at("/guide#g7"));
    });
  });
});
