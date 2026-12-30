/**
 * `RouterProvider`'s `scrollSpy` when `scrollContainer` names another box: the
 * next page brings one of its own, a tab hides, the reader picks a pane (#3346).
 * The address then names the section it would name on a page that has opened with
 * that box. The page is the one of `../page/helpers`.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Fragment, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RouterErrorBoundary,
  RouterProvider,
  useRoute,
} from "@real-router/react";

import { labelOf } from "../helpers";
import {
  boxAt,
  FRAME_MS,
  layBox,
  layOut,
  look,
  openPage,
  page,
  REST_MS,
  scrollBox,
  scrollPage,
} from "../page/helpers";

import type { NavigationOptions, Router } from "@real-router/core";
import type { RenderOptions } from "@testing-library/react";
import type { ComponentProps, ComponentType, ReactNode } from "react";

type SpyOptions = NonNullable<
  ComponentProps<typeof RouterProvider>["scrollSpy"]
>;
type GetBox = NonNullable<SpyOptions["scrollContainer"]>;

const WINDOW = 600;
/** The zone of a box holds one section of this height. */
const SECTION = 300;

const numbers = Array.from({ length: 12 }, (_, i) => i + 1);

interface SectionsProps {
  of: string;
  /** How high a heading is. The text of its section comes below. */
  heading?: number | undefined;
}

function Sections({
  of: name,
  heading = SECTION,
}: Readonly<SectionsProps>): ReactNode {
  return numbers.map((n) => (
    <h2
      key={n}
      id={`${name}-${n}`}
      ref={(section) => {
        if (section) {
          layOut(section, {
            y: (n - 1) * SECTION,
            height: heading,
            end: n * SECTION,
          });
        }
      }}
    />
  ));
}

interface ScrollerProps
  extends ComponentProps<"main">, Pick<SectionsProps, "heading"> {
  name: string;
  top?: number;
  height?: number;
  /** Gets the box, and `null` when it leaves. */
  give?: ((box: HTMLElement | null) => void) | undefined;
}

/** Twelve sections, or what it is given, in a box that scrolls by itself. */
function Scroller({
  name,
  top = 0,
  height = WINDOW,
  heading,
  give,
  children = <Sections of={name} heading={heading} />,
  ...props
}: Readonly<ScrollerProps>): ReactNode {
  const ref = useCallback(
    (box: HTMLElement | null) => {
      if (box) {
        layBox(box, { top, height });
      }

      give?.(box);
    },
    [top, height, give],
  );

  return (
    <main {...props} ref={ref}>
      {children}
    </main>
  );
}

/** Whether `ms` have passed. */
function useLater(ms: number): boolean {
  const [isLater, setIsLater] = useState(false);

  useEffect(() => {
    const coming = setTimeout(setIsLater, ms, true);

    return () => {
      clearTimeout(coming);
    };
  }, [ms]);

  return isLater;
}

interface PagesProps extends Omit<ScrollerProps, "name"> {
  /** How long the page before stays, as an exit animation keeps it. */
  leave?: number;
  /** How long the page waits for its data. */
  late?: number;
  /** The page that has no box, and scrolls the window. */
  plain?: string;
}

/** The page of the router, with a box of its own. */
function Pages({
  leave = 0,
  late = 0,
  plain,
  ...props
}: Readonly<PagesProps>): ReactNode {
  const { name } = useRoute().route;
  const [drawn, setDrawn] = useState(name);
  const [left, setLeft] = useState(name);

  useEffect(() => {
    const drawing = setTimeout(setDrawn, late, name);
    const leaving = setTimeout(setLeft, leave, name);

    return () => {
      clearTimeout(drawing);
      clearTimeout(leaving);
    };
  }, [name, late, leave]);

  const before = left !== name && leave > 0 ? left : undefined;
  const now = drawn === name || late === 0 ? name : undefined;

  return [before, now].map(
    (shown) =>
      shown &&
      (shown === plain ? (
        <Sections key={shown} of={shown} />
      ) : (
        <Scroller key={shown} name={shown} {...props} />
      )),
  );
}

/** What the page of the router has in it. */
function PageSections(): ReactNode {
  const { name } = useRoute().route;

  return <Sections key={name} of={name} />;
}

/** Tabs, each a box of its own. One that is not shown leaves the page, or hides. */
function Tabs({
  kept,
}: Readonly<{ kept?: readonly string[] | undefined }>): ReactNode {
  const [tab, setTab] = useState("first");
  const [seen, setSeen] = useState(kept ?? []);

  return (
    <>
      {["first", "second"].map((name) => (
        <button
          key={name}
          onClick={() => {
            setTab(name);
            setSeen((before) => [...new Set([...before, name])]);
          }}
        >
          {name}
        </button>
      ))}
      {(kept ? seen : [tab]).map((name) => (
        <Scroller key={name} name={name} hidden={name !== tab} />
      ))}
    </>
  );
}

/** Boxes that lie one over the other. All are on the screen, and one is on top. */
function Pile({
  names,
  top,
}: Readonly<{ names: readonly string[]; top: string }>): ReactNode {
  return names.map((name) => (
    <Scroller key={name} name={name} className={name === top ? "top" : ""} />
  ));
}

/** Such a pile, and nobody else hears which one is on top. */
function Layers(): ReactNode {
  const [top, setTop] = useState("first");

  return (
    <>
      <button
        onClick={() => {
          setTop("second");
        }}
      >
        second
      </button>
      <Pile names={["first", "second"]} top={top} />
    </>
  );
}

/** Opens over the page and closes, by one button. */
function Dialog({ children }: Readonly<{ children?: ReactNode }>): ReactNode {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        dialog
      </button>
      {isOpen && (
        <Scroller name="dialog" id="dialog">
          {children}
        </Scroller>
      )}
    </>
  );
}

/** A heading in a long text. */
function Heading({
  id,
  y,
  height = 30,
}: Readonly<{ id: string; y: number; height?: number }>): ReactNode {
  return (
    <h2
      id={id}
      ref={(heading) => {
        if (heading) {
          layOut(heading, { y, height, end: 12 * SECTION });
        }
      }}
    />
  );
}

/** The title stands above the box, and has an address of its own. */
function Titled({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  return (
    <>
      <h1
        id="top"
        ref={(title) => {
          if (title) {
            layOut(title, { y: 0, height: 40, end: 40 });
          }
        }}
      />
      {children}
    </>
  );
}

/** What a link "skip to the content" names stands around the box. */
function Wrapped({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  return (
    <div
      id="top"
      ref={(content) => {
        if (content) {
          layOut(content, { y: 0, height: WINDOW, end: WINDOW });
        }
      }}
    >
      {children}
    </div>
  );
}

const shown = boxAt("main:not([hidden])");
const onTop = boxAt("main.top");
const dialog = boxAt("#dialog");
const dialogOrPage = (): HTMLElement | null => dialog() ?? shown();

const url = (): string =>
  globalThis.location.pathname + globalThis.location.hash;

/** Lets `ms` pass. A browser looks at the page in every frame. */
async function advance(ms: number): Promise<void> {
  for (let left = ms; left >= 0; left -= FRAME_MS) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, FRAME_MS));
      look();
    });
  }
}

/** The address as it is, and once the reader has scrolled the box to section 5. */
async function read(getBox: GetBox = shown): Promise<string[]> {
  const before = url();

  scrollBox(getBox()!, 4 * SECTION);
  await advance(REST_MS);

  return [before, url()];
}

/** The reader scrolls the page to section 5, and on to where no heading is in the zone. */
async function readFifth(): Promise<void> {
  scrollBox(shown()!, 4 * SECTION - 100);
  await advance(REST_MS);
  scrollBox(shown()!, 4 * SECTION + 50);
  await advance(REST_MS);

  expect(url()).toBe("/guide#guide-5");
}

const pick = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await advance(REST_MS);
};

describe("RouterProvider — scrollSpy goes over to the box that the app names now", () => {
  let router: Router;

  function App({
    children,
    selector = "h2",
    scrollContainer = shown,
  }: Readonly<
    Partial<Pick<SpyOptions, "selector" | "scrollContainer">> & {
      children: ReactNode;
    }
  >): ReactNode {
    return (
      <RouterProvider router={router} scrollSpy={{ selector, scrollContainer }}>
        {children}
      </RouterProvider>
    );
  }

  /** Opens `address` in a new tab, and waits until the page is at rest. */
  async function open(
    address: string,
    app: ReactNode,
    options?: RenderOptions,
  ): Promise<ReturnType<typeof render>> {
    globalThis.history.replaceState(null, "", address);
    router = createRouter(
      [
        { name: "guide", path: "/guide?tab" },
        { name: "api", path: "/api" },
      ],
      { allowNotFound: true },
    );
    router.usePlugin(browserPluginFactory());
    await router.start();

    const view = render(app, options);

    await advance(REST_MS);

    return view;
  }

  async function navigate(
    name: string,
    options?: NavigationOptions,
    search: Record<string, string> = {},
  ): Promise<void> {
    await act(async () => {
      await router.navigate(name, {}, search, options);
    });
    await advance(REST_MS);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    openPage(WINDOW);
  });

  afterEach(() => {
    router.stop();
    // The frames are stubbed over the fake timers.
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.history.replaceState(null, "", "/");
  });

  it.each<[string, PagesProps]>([
    ["at once", {}],
    ["while the page before it is still leaving", { leave: 1000 }],
    ["when its data has come", { late: 1000 }],
  ])("the next page has a box of its own, drawn %s", async (_when, times) => {
    await open(
      "/guide",
      <App>
        <Pages {...times} />
      </App>,
    );

    await expect(read()).resolves.toStrictEqual([
      "/guide#guide-1",
      "/guide#guide-5",
    ]);

    await navigate("api");

    await expect(read()).resolves.toStrictEqual(["/api#api-1", "/api#api-5"]);
  });

  it.each<[string, PagesProps]>([
    ["at once", {}],
    ["when its data has come", { late: 1000 }],
  ])(
    "a page opens in a box over one that scrolls the window, %s",
    async (_when, times) => {
      await open(
        "/guide",
        <App>
          <Pages {...times} plain="guide" leave={60_000} />
        </App>,
      );
      scrollPage(4 * SECTION);
      await advance(REST_MS);

      expect(url()).toBe("/guide#guide-5");

      await navigate("api");

      await expect(read()).resolves.toStrictEqual(["/api#api-1", "/api#api-5"]);
    },
  );

  it.each([
    ["above", Titled],
    ["around", Wrapped],
  ])(
    "the address names what is %s the box, and the box comes later",
    async (_where, Frame) => {
      function Late(): ReactNode {
        return (
          <Frame>
            {useLater(1000) && (
              <Scroller name="guide" top={60} height={WINDOW - 60} />
            )}
          </Frame>
        );
      }

      await open(
        "/guide#top",
        <App>
          <Late />
        </App>,
      );

      await expect(read()).resolves.toStrictEqual([
        "/guide#top",
        "/guide#guide-5",
      ]);
    },
  );

  it("a component keeps the box in its state", async () => {
    function Stateful(): ReactNode {
      const [box, setBox] = useState<HTMLElement | null>(null);

      return (
        <App scrollContainer={() => box}>
          {/* Below the zone of the window. */}
          <Pages give={setBox} top={320} height={240} />
        </App>
      );
    }

    await open("/guide", <Stateful />);

    await expect(read()).resolves.toStrictEqual([
      "/guide#guide-1",
      "/guide#guide-5",
    ]);

    await navigate("api");

    await expect(read()).resolves.toStrictEqual(["/api#api-1", "/api#api-5"]);
  });

  it("the function answers with a box that has left the page", async () => {
    let box: HTMLElement | null = null;
    const keep = (next: HTMLElement | null): void => {
      box = next ?? box;
    };

    await open(
      "/guide",
      <App scrollContainer={() => box}>
        <Pages give={keep} plain="api" />
      </App>,
    );
    await read();
    await navigate("api");

    expect(url()).toBe("/api#api-1");

    scrollPage(4 * SECTION);
    await advance(REST_MS);

    expect(url()).toBe("/api#api-5");
  });

  it("the function answers with a box that the page does not have yet", async () => {
    const box = document.createElement("main");

    /** Solid writes the element of a `ref` before the page has it, too. */
    function Waiting(): ReactNode {
      const isThere = useLater(1000);
      const put = useCallback(
        (place: HTMLElement | null) => {
          layBox(box, { top: 0, height: WINDOW });

          if (isThere) {
            place?.append(box);
          }
        },
        [isThere],
      );

      return (
        <>
          <Heading id="menu" y={150} />
          <div ref={put} />
          {createPortal(<Sections of="guide" />, box)}
        </>
      );
    }

    await open(
      "/guide#guide-3",
      <App scrollContainer={() => box}>
        <Waiting />
      </App>,
    );

    await expect(read(() => box)).resolves.toStrictEqual([
      "/guide#guide-3",
      "/guide#guide-5",
    ]);
  });

  it("the function answers with what scrolls the window", async () => {
    await open(
      "/guide",
      <App scrollContainer={() => document.documentElement}>
        <Sections of="guide" />
      </App>,
    );
    scrollPage(4 * SECTION);
    await advance(REST_MS);

    expect(url()).toBe("/guide#guide-5");
  });

  it.each<[string, string[] | undefined, string]>([
    ["leaves the page", undefined, "first-1"],
    ["hides", ["first"], "first-5"],
    ["hides, and all are there from the start", ["first", "second"], "first-5"],
  ])("a tab that is not shown %s", async (_how, kept, again) => {
    await open(
      "/guide",
      <App>
        <Tabs kept={kept} />
      </App>,
    );

    await expect(read()).resolves.toStrictEqual([
      "/guide#first-1",
      "/guide#first-5",
    ]);

    await pick("second");

    await expect(read()).resolves.toStrictEqual([
      "/guide#second-1",
      "/guide#second-5",
    ]);

    await pick("first");

    await expect(read()).resolves.toStrictEqual([
      `/guide#${again}`,
      "/guide#first-5",
    ]);
  });

  it("a tab hides with none of its headings in the zone", async () => {
    function TwoTabs(): ReactNode {
      const [tab, setTab] = useState("list");

      return (
        <>
          <button
            onClick={() => {
              setTab("text");
            }}
          >
            text
          </button>
          <Scroller name="list" heading={30} hidden={tab !== "list"} />
          <Scroller name="text" hidden={tab !== "text"} />
        </>
      );
    }

    await open(
      "/guide",
      <App>
        <TwoTabs />
      </App>,
    );

    expect(url()).toBe("/guide");

    await pick("text");

    expect(url()).toBe("/guide#text-1");
  });

  it("the page before stays on the screen, under the next one", async () => {
    function PileOfPages(): ReactNode {
      return <Pile names={["guide", "api"]} top={useRoute().route.name} />;
    }

    await open(
      "/guide",
      <App scrollContainer={onTop}>
        <PileOfPages />
      </App>,
    );

    await expect(read(onTop)).resolves.toStrictEqual([
      "/guide#guide-1",
      "/guide#guide-5",
    ]);

    await navigate("api");

    await expect(read(onTop)).resolves.toStrictEqual([
      "/api#api-1",
      "/api#api-5",
    ]);
  });

  it("the app replaces the query, and another tab is on top", async () => {
    function PileOfTabs(): ReactNode {
      const { tab } = useRoute().route.search;

      return (
        <Pile
          names={["first", "second"]}
          top={tab === "second" ? tab : "first"}
        />
      );
    }

    await open(
      "/guide",
      <App scrollContainer={onTop}>
        <PileOfTabs />
      </App>,
    );
    await read(onTop);
    await act(async () => {
      await router.navigate("guide", {}, { tab: "second" }, { replace: true });
    });
    await advance(REST_MS);

    await expect(read(onTop)).resolves.toStrictEqual([
      "/guide#second-1",
      "/guide#second-5",
    ]);
  });

  it.each([
    ["sections", "a box", "", "dialog-5"],
    ["sections", "the window", "guide", "dialog-5"],
    ["a title", "a box", "", "guide-12"],
    ["a title", "the window", "guide", "guide-12"],
  ])(
    "a dialog with %s opens over a page in %s, and closes",
    async (content, _where, plain, inDialog) => {
      await open(
        "/guide#guide-12",
        <App scrollContainer={dialogOrPage}>
          <Pages plain={plain} />
          <Dialog>
            {content === "a title" ? <Heading id="title" y={0} /> : undefined}
          </Dialog>
        </App>,
      );
      await pick("dialog");

      await expect(read(dialog)).resolves.toStrictEqual([
        "/guide#guide-12",
        `/guide#${inDialog}`,
      ]);

      await pick("dialog");

      expect(url()).toBe("/guide#guide-12");
    },
  );

  describe.each<{
    where: string;
    getPage: GetBox;
    scrollTo: (y: number) => void;
    Frame: ComponentType<{ children: ReactNode }>;
  }>([
    {
      where: "a box",
      getPage: shown,
      scrollTo: (y) => {
        scrollBox(shown()!, y);
      },
      Frame: ({ children }) => <Scroller name="guide">{children}</Scroller>,
    },
    {
      where: "the window",
      getPage: () => null,
      scrollTo: scrollPage,
      Frame: Fragment,
    },
  ])(
    "the reader comes back from a dialog to a page in $where",
    ({ getPage, scrollTo, Frame }) => {
      const CLOSING_MS = 1000;

      const first = boxAt("#first");
      const second = boxAt("#second");

      interface OverlaidProps {
        /** How long a dialog stays once it has closed, as an exit animation keeps it. */
        closing?: number;
        title?: ReactNode;
        inFirst?: ReactNode;
        children?: ReactNode;
      }

      /** The page, and the dialogs that open over it. The app names the one on top. */
      function Overlaid({
        closing = 0,
        title,
        inFirst,
        children = <Sections of="guide" heading={30} />,
      }: Readonly<OverlaidProps>): ReactNode {
        const [open, setOpen] = useState<readonly string[]>([]);
        const [onScreen, setOnScreen] = useState<readonly string[]>([]);
        const [drawing, setDrawing] = useState(0);
        const content = <Fragment key={drawing}>{children}</Fragment>;

        const show = (...names: readonly string[]) => ({
          onClick: (): void => {
            setOpen(names);
            setOnScreen((before) => [...new Set([...before, ...names])]);
            setTimeout(setOnScreen, closing, names);
          },
        });

        return (
          <App
            scrollContainer={() =>
              open.length === 0 ? getPage() : boxAt(`#${open.at(-1)}`)()
            }
          >
            <button {...show("first")}>first</button>
            <button {...show("second")}>second</button>
            <button {...show("first", "second")}>both</button>
            <button {...show()}>close</button>
            <button
              onClick={() => {
                setDrawing(drawing + 1);
              }}
            >
              draw anew
            </button>
            {title}
            <Frame>{content}</Frame>
            {onScreen.map((name) => (
              <Scroller key={name} name={name} id={name}>
                {name === "first" ? inFirst : undefined}
              </Scroller>
            ))}
          </App>
        );
      }

      /** Opens the page, and scrolls it to where no heading is in the zone. */
      async function openAtFifth(
        app: ReactNode,
        address = "/guide",
      ): Promise<void> {
        await open(address, app);
        scrollTo(4 * SECTION - 100);
        await advance(REST_MS);
        // The heading leaves through the top.
        scrollTo(4 * SECTION + 50);
        await advance(REST_MS);

        expect(url()).toBe("/guide#guide-5");
      }

      /** Opens the first dialog, and scrolls it. */
      async function readFirst(): Promise<void> {
        await pick("first");
        await read(first);

        expect(url()).toBe("/guide#first-5");
      }

      /** Opens the first dialog, and follows a link to a section of it. */
      async function followInFirst(): Promise<void> {
        await pick("first");
        await navigate("guide", {
          hash: "first-2",
          force: true,
          hashChange: true,
        });

        expect(url()).toBe("/guide#first-2");
      }

      it.each([
        ["stands still", 0, 0],
        ["slides away", -60, 0],
        [
          "slides away, and the page behind it comes back into its place",
          -60,
          2,
        ],
      ])("that %s as it closes", async (_how, step, pageStep) => {
        await openAtFifth(<Overlaid closing={CLOSING_MS} />);
        page.shifted = (-pageStep * CLOSING_MS) / 100;
        await readFirst();

        const box = page.boxes.get(first()!)!;

        fireEvent.click(screen.getByRole("button", { name: "close" }));

        for (let ms = 0; ms < CLOSING_MS; ms += 100) {
          box.top += step;
          page.shifted += pageStep;
          await advance(100);
        }

        await advance(REST_MS);

        expect(url()).toBe("/guide#guide-5");
      });

      it("that a link has led to a section of", async () => {
        await openAtFifth(<Overlaid closing={CLOSING_MS} />);
        await followInFirst();
        await pick("close");

        expect(url()).toBe("/guide#guide-5");
      });

      it("that closes together with the one under it", async () => {
        await openAtFifth(<Overlaid closing={CLOSING_MS} />);
        await readFirst();
        await pick("both");
        await read(second);

        expect(url()).toBe("/guide#second-5");

        await pick("close");

        expect(url()).toBe("/guide#guide-5");
      });

      it("and opens the next one at once", async () => {
        await openAtFifth(<Overlaid />);
        await readFirst();
        fireEvent.click(screen.getByRole("button", { name: "close" }));
        await advance(100);
        await pick("second");
        await read(second);
        await pick("close");

        expect(url()).toBe("/guide#guide-5");
      });

      it("and the page has been drawn anew under it", async () => {
        await openAtFifth(<Overlaid />);
        await readFirst();
        await pick("draw anew");
        await pick("close");

        expect(url()).toBe("/guide#guide-5");
      });

      describe("and the page is drawn anew some time later", () => {
        function Refetched({
          children,
        }: Readonly<{ children: ReactNode }>): ReactNode {
          const [isThere, setIsThere] = useState(true);

          return (
            <>
              <button
                onClick={() => {
                  setIsThere(false);
                  setTimeout(setIsThere, 500, true);
                }}
              >
                refetch
              </button>
              {isThere && children}
            </>
          );
        }

        it("with no heading in the zone", async () => {
          await openAtFifth(
            <Overlaid>
              <Refetched>
                <Sections of="guide" heading={30} />
              </Refetched>
            </Overlaid>,
          );
          await readFirst();
          fireEvent.click(screen.getByRole("button", { name: "refetch" }));
          await pick("close");

          expect(url()).toBe("/guide#guide-5");
        });

        it("with the next heading in the zone", async () => {
          await open(
            "/guide",
            <Overlaid>
              <Refetched>
                <Heading id="intro" y={150} />
                <Heading id="setup" y={200} />
              </Refetched>
            </Overlaid>,
          );
          scrollTo(40);
          await advance(REST_MS);

          expect(url()).toBe("/guide#intro");

          await readFirst();
          fireEvent.click(screen.getByRole("button", { name: "refetch" }));
          await pick("close");

          expect(url()).toBe("/guide#intro");
        });
      });

      it("and the address has named a section above the zone, with another one in it", async () => {
        await open(
          "/guide#intro",
          <Overlaid>
            <Heading id="intro" y={0} />
            <Heading id="setup" y={150} />
          </Overlaid>,
        );
        await readFirst();
        await pick("draw anew");
        await pick("close");

        expect(url()).toBe("/guide#intro");
      });

      it("and the reader has gone on a little in a section, with the next one in the zone", async () => {
        await open(
          "/guide",
          <Overlaid>
            <Heading id="intro" y={150} />
            <Heading id="setup" y={200} />
          </Overlaid>,
        );
        scrollTo(40);
        await advance(REST_MS);

        expect(url()).toBe("/guide#intro");

        await readFirst();
        await pick("draw anew");
        await pick("close");

        expect(url()).toBe("/guide#intro");
      });

      it.each([
        ["the page", "intro", "/guide#intro"],
        ["the dialog itself", "first-2", "/guide#setup"],
      ])(
        "that a link has opened, and named a section of %s",
        async (_where, hash, address) => {
          await open(
            "/guide",
            <Overlaid>
              <Heading id="intro" y={0} />
              <Heading id="setup" y={150} />
            </Overlaid>,
          );

          expect(url()).toBe("/guide#setup");

          fireEvent.click(screen.getByRole("button", { name: "first" }));
          await navigate("guide", { hash, force: true, hashChange: true });

          expect(url()).toBe(`/guide#${hash}`);

          await readFirst();
          await pick("close");

          expect(url()).toBe(address);
        },
      );

      it.each([
        ["it opens again", "first"],
        ["the page hides, and it opens again", "hide"],
      ])(
        "by a link to another section, and %s before the page is at rest",
        async (_how, button) => {
          function Hiding(): ReactNode {
            const [isHidden, setIsHidden] = useState(false);

            return (
              <>
                <button
                  onClick={() => {
                    setIsHidden(true);
                    setTimeout(setIsHidden, REST_MS, false);
                  }}
                >
                  hide
                </button>
                <div hidden={isHidden}>
                  <Heading id="intro" y={0} />
                  <Heading id="setup" y={150} />
                </div>
              </>
            );
          }

          await open(
            "/guide",
            <Overlaid>
              <Hiding />
            </Overlaid>,
          );
          await readFirst();
          fireEvent.click(screen.getByRole("button", { name: "close" }));
          await act(async () => {
            await router.navigate(
              "guide",
              {},
              {},
              { hash: "intro", force: true, hashChange: true },
            );
          });
          await advance(300);
          fireEvent.click(screen.getByRole("button", { name: button }));
          fireEvent.click(screen.getByRole("button", { name: "first" }));
          await advance(REST_MS);
          await read(first);

          expect(url()).toBe("/guide#first-5");

          await pick("close");

          expect(url()).toBe("/guide#intro");
        },
      );

      it("that has opened while a link was taking the page to a section", async () => {
        await open(
          "/guide",
          <Overlaid>
            <Heading id="intro" y={0} />
            <Heading id="setup" y={150} />
            <Heading id="usage" y={2000} />
          </Overlaid>,
        );
        scrollTo(1850);
        await advance(REST_MS);

        expect(url()).toBe("/guide#usage");

        await act(async () => {
          await router.navigate(
            "guide",
            {},
            {},
            { hash: "intro", force: true, hashChange: true },
          );
        });
        scrollTo(900);
        fireEvent.click(screen.getByRole("button", { name: "first" }));
        await advance(100);
        scrollTo(0);
        await advance(REST_MS);
        await read(first);

        expect(url()).toBe("/guide#first-5");

        await pick("close");

        expect(url()).toBe("/guide#intro");
      });

      it("that has opened as soon as a link has led to a section of the page", async () => {
        function Page(): ReactNode {
          const { name } = useRoute().route;

          return name === "guide" ? (
            <>
              <Heading id="intro" y={0} />
              <Heading id="setup" y={150} />
            </>
          ) : (
            <Sections of={name} heading={30} />
          );
        }

        await open(
          "/api",
          <Overlaid>
            <Page />
          </Overlaid>,
        );
        scrollTo(4 * SECTION - 100);
        await advance(REST_MS);

        expect(url()).toBe("/api#api-5");

        await act(async () => {
          await router.navigate("guide", {}, {}, { hash: "intro" });
        });
        scrollTo(0);
        fireEvent.click(screen.getByRole("button", { name: "first" }));
        await advance(REST_MS);
        await read(first);

        expect(url()).toBe("/guide#first-5");

        await pick("close");

        expect(url()).toBe("/guide#intro");
      });

      it("and the address has named the title above the page", async () => {
        await open(
          "/guide#top",
          <Overlaid
            title={
              <Titled>
                <hr />
              </Titled>
            }
          />,
        );
        await readFirst();
        await pick("close");

        expect(url()).toBe("/guide#top");
      });

      it("and no section of the page has been the current one", async () => {
        await open("/guide", <Overlaid />);

        expect(url()).toBe("/guide");

        await readFirst();
        await pick("close");

        expect(url()).toBe("/guide");

        scrollTo(4 * SECTION - 100);
        await advance(REST_MS);

        expect(url()).toBe("/guide#guide-5");
      });

      it.each([
        ["and leaves its hash there", { hash: "" }, "/api"],
        ["with its hash", {}, "/api#guide-5"],
      ])(
        "and the reader had come from another page to the top of this one, %s",
        async (_how, options, address) => {
          function Page(): ReactNode {
            const { name } = useRoute().route;

            return <Sections key={name} of={name} heading={30} />;
          }

          await openAtFifth(
            <Overlaid>
              <Page />
            </Overlaid>,
          );
          scrollTo(0);
          await navigate("api", options);

          expect(url()).toBe(address);

          await pick("first");
          await read(first);

          expect(url()).toBe("/api#first-5");

          await pick("close");

          expect(url()).toBe(address);
        },
      );

      it.each([
        ["one link", "a link has led to a section of it", 1, followInFirst],
        ["one link", "the reader has scrolled it", 1, readFirst],
        ["two links", "a link has led to a section of it", 2, followInFirst],
        ["two links", "the reader has scrolled it", 2, readFirst],
      ])(
        "by %s that keep the hash, once %s",
        async (_links, _how, count, use) => {
          await openAtFifth(<Overlaid />);
          await use();
          fireEvent.click(screen.getByRole("button", { name: "close" }));

          for (let link = 1; link <= count; link++) {
            await act(async () => {
              await router.navigate("guide", {}, { tab: String(link) });
            });
          }

          await advance(REST_MS);

          expect(url()).toBe("/guide#guide-5");
        },
      );

      it("that holds the page at its top, and the page is drawn anew under it", async () => {
        await open(
          "/guide",
          <Overlaid>
            <Heading id="intro" y={150} />
            <Heading id="setup" y={200} />
          </Overlaid>,
        );
        scrollTo(40);
        await advance(REST_MS);

        expect(url()).toBe("/guide#intro");

        // The app takes the page out of the flow, so that nothing scrolls it.
        scrollTo(0);
        await pick("first");
        await read(first);

        expect(url()).toBe("/guide#first-5");

        await pick("draw anew");
        scrollTo(40);
        await pick("close");

        expect(url()).toBe("/guide#intro");
      });

      it("that has held the page at its top, and leaves it there, drawn anew", async () => {
        await open(
          "/guide",
          <Overlaid>
            <Heading id="intro" y={150} />
            <Heading id="setup" y={500} />
          </Overlaid>,
        );
        scrollTo(350);
        await advance(REST_MS);

        expect(url()).toBe("/guide#setup");

        scrollTo(0);
        await pick("first");
        await read(first);
        await pick("draw anew");
        await pick("close");

        expect(url()).toBe("/guide#intro");
      });

      it("that a link to a section has opened, the reader having scrolled the page beside it", async () => {
        await open("/guide", <Overlaid />);
        fireEvent.click(screen.getByRole("button", { name: "first" }));
        await act(async () => {
          await router.navigate(
            "guide",
            {},
            {},
            { hash: "guide-3", force: true, hashChange: true },
          );
        });
        // The browser takes the page there.
        scrollTo(2 * SECTION);
        await advance(REST_MS);

        expect(url()).toBe("/guide#guide-3");

        scrollTo(6 * SECTION - 150);
        await advance(REST_MS);
        await pick("close");

        expect(url()).toBe("/guide#guide-7");
      });

      describe("that has a path of its own", () => {
        /** The page stays under it, or is drawn anew. */
        function Modal({
          isDrawnAnew = false,
          title,
          children = <Sections of="guide" heading={30} />,
        }: Readonly<{
          isDrawnAnew?: boolean;
          title?: ReactNode;
          children?: ReactNode;
        }>): ReactNode {
          const { name } = useRoute().route;

          return (
            <>
              {title}
              <Frame>
                <Fragment key={isDrawnAnew ? name : ""}>{children}</Fragment>
              </Frame>
              {name === "api" && <Scroller name="first" id="first" />}
            </>
          );
        }

        const firstOrPage: GetBox = () => first() ?? getPage();

        /**
         * Opens the dialog by a link, reads it, and closes it by another one. The page
         * under it may have moved `to` elsewhere meanwhile.
         */
        async function readModal(to?: number): Promise<void> {
          await navigate("api");
          await read(first);

          expect(url()).toBe("/api#first-5");

          if (to !== undefined) {
            scrollTo(to);
            await advance(REST_MS);
          }

          await navigate("guide");
        }

        it.each([
          ["stays", false, undefined],
          ["is drawn anew", true, undefined],
          ["moves a little", false, 4 * SECTION + 20],
          ["moves a little, and is drawn anew", true, 4 * SECTION + 20],
          // The links of the app have no slash at the end.
          ["was opened at /guide/", false, 4 * SECTION + 20, "/guide/"],
        ])(
          "over a page at a section, that %s",
          async (_how, isDrawnAnew, to, address?: string) => {
            await openAtFifth(
              <App scrollContainer={firstOrPage}>
                <Modal isDrawnAnew={isDrawnAnew} />
              </App>,
              address,
            );
            await readModal(to);

            expect(url()).toBe("/guide#guide-5");
          },
        );

        it("over a page on which a link has just named a section", async () => {
          await open(
            "/guide",
            <App scrollContainer={firstOrPage}>
              <Modal>
                <Heading id="intro" y={0} />
                <Heading id="setup" y={150} />
              </Modal>
            </App>,
          );

          expect(url()).toBe("/guide#setup");

          await act(async () => {
            await router.navigate(
              "guide",
              {},
              {},
              { hash: "intro", force: true, hashChange: true },
            );
          });
          await advance(100);
          await readModal();

          expect(url()).toBe("/guide#intro");
        });

        it.each([
          ["stays", undefined],
          ["moves a little", 20],
        ])(
          "over a page with no section in the zone, that %s",
          async (_how, to) => {
            await open(
              "/guide",
              <App scrollContainer={firstOrPage}>
                <Modal />
              </App>,
            );
            await readModal(to);

            expect(url()).toBe("/guide");
          },
        );

        it.each([
          ["stays", undefined],
          ["moves a little", 20],
        ])("over a page at its title, that %s", async (_how, to) => {
          await open(
            "/guide#top",
            <App selector="h1, h2" scrollContainer={firstOrPage}>
              <Modal
                title={
                  <Titled>
                    <hr />
                  </Titled>
                }
              />
            </App>,
          );
          await readModal(to);

          expect(url()).toBe("/guide#top");
        });
      });

      describe("that stands beside it, and has no sections", () => {
        /** A panel that the query tells of, or a path of its own. */
        function Beside({
          children = <Sections of="guide" heading={30} />,
        }: Readonly<{ children?: ReactNode }>): ReactNode {
          const { name, search } = useRoute().route;

          return (
            <>
              <Frame>{children}</Frame>
              {(name === "api" || search.tab === "filters") && (
                <Scroller name="first" id="first">
                  <form />
                </Scroller>
              )}
            </>
          );
        }

        it.each([
          ["the query", "guide", { tab: "filters" }],
          ["a path of its own", "api", {}],
        ])(
          "the reader has gone on there, and %s tells of it",
          async (_what, name, search) => {
            await openAtFifth(
              <App scrollContainer={() => first() ?? getPage()}>
                <Beside />
              </App>,
            );
            await navigate(name, undefined, search);
            scrollTo(6 * SECTION - 150);
            await advance(REST_MS);
            await navigate("guide");

            expect(url()).toBe("/guide#guide-7");
          },
        );

        // The page scrolls by 3000 px at most.
        it.each<{
          where: string;
          usage: number;
          to: number;
          onClose?: () => void;
          section: string;
        }>([
          {
            where: "to the end of the page",
            usage: 3080,
            to: 3000,
            section: "credits",
          },
          {
            where: "to the end of the page, which gets shorter as it closes",
            usage: 3080,
            to: 3000,
            onClose: () => {
              for (const place of page.places.values()) {
                place.y -= 20;
                place.end -= 20;
              }

              scrollTo(2980);
            },
            section: "credits",
          },
          {
            where: "to where the section in the address is at the very top",
            usage: 1080,
            to: 1080,
            section: "credits",
          },
          {
            where: "far, and the app takes the page to the one in the address",
            usage: 1080,
            to: 2000,
            onClose: () => {
              scrollTo(1080);
            },
            section: "usage",
          },
        ])(
          "the reader has gone on there $where",
          async ({ usage, to, onClose, section }) => {
            await open(
              "/guide",
              <App scrollContainer={() => first() ?? getPage()}>
                <Beside>
                  <Heading id="usage" y={usage} />
                  <Heading id="credits" y={usage + 120} />
                </Beside>
              </App>,
            );
            scrollTo(usage - 150);
            await advance(REST_MS);

            expect(url()).toBe("/guide#usage");

            await navigate("guide", undefined, { tab: "filters" });
            scrollTo(to);
            await advance(REST_MS);
            await act(async () => {
              await router.navigate("guide");
            });

            onClose?.();
            await advance(REST_MS);

            expect(url()).toBe(`/guide#${section}`);
          },
        );

        it("a link has led to a section, and the reader has gone on a little there", async () => {
          await open(
            "/guide",
            <App scrollContainer={() => first() ?? getPage()}>
              <Beside>
                <Heading id="usage" y={1080} height={200} />
                <Heading id="credits" y={1340} />
              </Beside>
            </App>,
          );
          await act(async () => {
            await router.navigate(
              "guide",
              {},
              {},
              { hash: "usage", force: true, hashChange: true },
            );
          });
          scrollTo(1080);
          await advance(REST_MS);

          expect(url()).toBe("/guide#usage");

          await navigate("guide", undefined, { tab: "filters" });
          scrollTo(1140);
          await advance(REST_MS);
          await navigate("guide");

          expect(url()).toBe("/guide#credits");
        });

        it("the reader has not touched it, and goes back", async () => {
          await openAtFifth(
            <App scrollContainer={() => first() ?? getPage()}>
              <Beside />
            </App>,
          );
          await navigate("guide", undefined, { tab: "filters" });

          const hashes: string[] = [];

          router.subscribe(() => {
            hashes.push(globalThis.location.hash);
          });
          globalThis.history.back();
          await advance(REST_MS);

          expect(hashes).toStrictEqual(["#guide-5"]);
        });
      });

      it("by a link that clears the hash, and takes the page to its top", async () => {
        await openAtFifth(<Overlaid />);
        await readFirst();
        fireEvent.click(screen.getByRole("button", { name: "close" }));
        await navigate("guide", { hash: "", force: true });
        scrollTo(0);
        await advance(REST_MS);

        expect(url()).toBe("/guide");
      });

      it("by a link that leads up the page, and scrolls on at once", async () => {
        await openAtFifth(<Overlaid />);
        await readFirst();
        fireEvent.click(screen.getByRole("button", { name: "close" }));
        await act(async () => {
          await router.navigate(
            "guide",
            {},
            {},
            {
              hash: "guide-3",
              force: true,
              hashChange: true,
            },
          );
        });
        // The app takes the page there, and the reader goes on.
        scrollTo(2 * SECTION);
        await advance(100);
        scrollTo(2 * SECTION + 50);
        await advance(REST_MS);

        expect(url()).toBe("/guide#guide-3");
      });
    },
  );

  describe("a dialog closes over a box that has no sections", () => {
    /** The pages have a form each, and the dialog has sections. */
    function Forms({ isModal }: Readonly<{ isModal?: boolean }>): ReactNode {
      const { name } = useRoute().route;

      return (
        <>
          <Scroller name="guide" key={isModal ? "" : name}>
            <form />
          </Scroller>
          {isModal ? (
            name === "api" && <Scroller name="dialog" id="dialog" />
          ) : (
            <Dialog />
          )}
        </>
      );
    }

    it.each([
      ["a page opened directly", "/guide", "/guide"],
      [
        "a page whose address names nothing on it",
        "/guide#gone",
        "/guide#gone",
      ],
    ])("of %s", async (_which, address, after) => {
      await open(
        address,
        <App scrollContainer={dialogOrPage}>
          <Forms />
        </App>,
      );
      await pick("dialog");
      await read(dialog);

      expect(url()).toBe("/guide#dialog-5");

      await pick("dialog");

      expect(url()).toBe(after);
    });

    it("of a page that a link has led to", async () => {
      await open(
        "/guide#gone",
        <App scrollContainer={dialogOrPage}>
          <Forms />
        </App>,
      );
      await navigate("api");
      await pick("dialog");
      await read(dialog);

      expect(url()).toBe("/api#dialog-5");

      await pick("dialog");

      expect(url()).toBe("/api#gone");
    });

    it("and has a path of its own", async () => {
      await open(
        "/guide",
        <App scrollContainer={dialogOrPage}>
          <Forms isModal />
        </App>,
      );
      await navigate("api");
      await read(dialog);

      expect(url()).toBe("/api#dialog-5");

      await navigate("guide");

      expect(url()).toBe("/guide");
    });
  });

  it("the app keeps a dialog with no heading in its zone, and opens it over another section", async () => {
    function Reopened(): ReactNode {
      const [isOpen, setIsOpen] = useState(false);

      return (
        <App scrollContainer={() => boxAt(isOpen ? "#dialog" : "#page")()}>
          <button
            onClick={() => {
              setIsOpen(!isOpen);
            }}
          >
            dialog
          </button>
          <Scroller name="guide" id="page" heading={30} />
          <Scroller name="dialog" id="dialog" hidden={!isOpen} heading={30} />
        </App>
      );
    }

    await open("/guide#guide-1", <Reopened />);
    await pick("dialog");
    await pick("dialog");

    expect(url()).toBe("/guide#guide-1");

    scrollBox(boxAt("#page")()!, 4 * SECTION - 100);
    await advance(REST_MS);

    expect(url()).toBe("/guide#guide-5");

    await pick("dialog");

    expect(url()).toBe("/guide#guide-5");
  });

  it("the app keeps a dialog with a title, and opens it over another section", async () => {
    function Kept(): ReactNode {
      const [isOpen, setIsOpen] = useState(false);

      return (
        <App scrollContainer={() => boxAt(isOpen ? "#dialog" : "#page")()}>
          <button
            onClick={() => {
              setIsOpen(!isOpen);
            }}
          >
            dialog
          </button>
          <Scroller name="guide" id="page" heading={30} />
          <Scroller name="dialog" id="dialog" hidden={!isOpen}>
            <Heading id="title" y={0} />
          </Scroller>
        </App>
      );
    }

    await open("/guide", <Kept />);
    await pick("dialog");
    await pick("dialog");

    expect(url()).toBe("/guide");

    scrollBox(boxAt("#page")()!, 4 * SECTION - 100);
    await advance(REST_MS);

    expect(url()).toBe("/guide#guide-5");

    await pick("dialog");

    expect(url()).toBe("/guide#guide-5");

    await pick("dialog");

    expect(url()).toBe("/guide#guide-5");
  });

  it("the app keeps a dialog with a title, and another one opens over it and closes", async () => {
    function Nested(): ReactNode {
      const [top, setTop] = useState("page");

      return (
        <App scrollContainer={boxAt(`#${top}`)}>
          {["page", "settings", "confirm"].map((name) => (
            <button
              key={name}
              onClick={() => {
                setTop(name);
              }}
            >
              {name}
            </button>
          ))}
          <Scroller name="guide" id="page" heading={30} />
          <Scroller name="settings" id="settings" hidden={top === "page"}>
            <Heading id="title" y={0} />
          </Scroller>
          <Scroller name="confirm" id="confirm" hidden={top !== "confirm"}>
            <form />
          </Scroller>
        </App>
      );
    }

    await open("/guide", <Nested />);
    await pick("settings");
    await pick("page");

    expect(url()).toBe("/guide");

    scrollBox(boxAt("#page")()!, 4 * SECTION - 100);
    await advance(REST_MS);
    await pick("settings");
    await pick("confirm");
    await pick("settings");

    expect(url()).toBe("/guide#guide-5");

    await pick("page");

    expect(url()).toBe("/guide#guide-5");
  });

  it.each([
    ["as it closes", 0, false],
    ["once it has slid away", 1000, true],
    ["some time after it has hidden", 1000, false],
  ])(
    "the app keeps a dialog, and takes its text out %s",
    async (_when, ms, slides) => {
      function Emptied(): ReactNode {
        const [isOpen, setIsOpen] = useState(false);
        const [hasText, setHasText] = useState(false);

        return (
          <App scrollContainer={() => boxAt(isOpen ? "#dialog" : "#page")()}>
            <button
              onClick={() => {
                setIsOpen(!isOpen);
                setTimeout(setHasText, isOpen ? ms : 0, !isOpen);
              }}
            >
              dialog
            </button>
            <Scroller name="guide" id="page" heading={30} />
            <Scroller
              name="dialog"
              id="dialog"
              hidden={slides ? !hasText : !isOpen}
            >
              {hasText && <Sections of="dialog" heading={30} />}
            </Scroller>
          </App>
        );
      }

      await open("/guide", <Emptied />);
      await pick("dialog");
      scrollBox(dialog()!, 4 * SECTION - 100);
      await advance(REST_MS);

      expect(url()).toBe("/guide#dialog-5");

      await pick("dialog");

      expect(url()).toBe("/guide");

      await advance(ms);
      // An empty box has nowhere to scroll.
      scrollBox(dialog()!, 0);
      await pick("dialog");

      expect(url()).toBe("/guide");
    },
  );

  it("the page loads its data anew while a dialog closes", async () => {
    // The app names the window until the page is there.
    function Reloaded(): ReactNode {
      const [isOpen, setIsOpen] = useState(true);
      const [loads, setLoads] = useState(0);
      const [isLoading, setIsLoading] = useState(false);

      return (
        <App scrollContainer={() => (isOpen ? dialog() : shown())}>
          <button
            onClick={() => {
              setIsOpen(!isOpen);
              setIsLoading(isOpen);
              setTimeout(() => {
                setLoads(loads + 1);
                setIsLoading(false);
              }, 1000);
            }}
          >
            dialog
          </button>
          <Scroller name="guide" hidden={isLoading}>
            <Fragment key={loads}>
              <Heading id="intro" y={150} />
              <Heading id="setup" y={200} />
            </Fragment>
          </Scroller>
          {isOpen && <Scroller name="dialog" id="dialog" />}
        </App>
      );
    }

    await open("/guide", <Reloaded />);
    await pick("dialog");
    await advance(1000);

    expect(url()).toBe("/guide#intro");

    scrollBox(shown()!, 40);
    await advance(REST_MS);
    await pick("dialog");

    expect(url()).toBe("/guide#dialog-1");

    await pick("dialog");
    await advance(1000);

    expect(url()).toBe("/guide#intro");
  });

  it("the page hides while it loads its data again, and a dialog opens as it is there", async () => {
    function Guide(): ReactNode {
      const [isLoading, setIsLoading] = useState(false);

      return (
        <>
          <button
            onClick={() => {
              setIsLoading(true);
              setTimeout(setIsLoading, 400, false);
              void router.navigate("guide", {}, { tab: "new" });
            }}
          >
            load again
          </button>
          <Scroller name="guide" top={200} height={300} hidden={isLoading}>
            <Heading id="title" y={0} height={40} />
            <Heading id="text" y={60} height={40} />
          </Scroller>
        </>
      );
    }

    await open(
      "/guide#title",
      <App scrollContainer={dialogOrPage}>
        <Guide />
        <Dialog />
      </App>,
    );
    fireEvent.click(screen.getByRole("button", { name: "load again" }));
    await advance(500);
    await pick("dialog");
    await read(dialog);
    await pick("dialog");

    expect(url()).toBe("/guide#title");
  });

  it("the page loads its data, and loads it again later", async () => {
    // React hides what a `<Suspense>` has shown, and empties its refs meanwhile.
    function Loaded(): ReactNode {
      const [isLoading, setIsLoading] = useState(true);

      return (
        <div
          id="root"
          ref={(root) => {
            if (root) {
              layOut(root, { y: 0, height: 30, end: 30 });
            }
          }}
        >
          <button
            onClick={() => {
              setIsLoading(!isLoading);
            }}
          >
            load
          </button>
          <Scroller name="guide" hidden={isLoading} />
        </div>
      );
    }

    await open(
      "/guide",
      <App selector="[id]">
        <Loaded />
      </App>,
    );

    expect(url()).toBe("/guide");

    await pick("load");

    await expect(read()).resolves.toStrictEqual([
      "/guide#guide-1",
      "/guide#guide-5",
    ]);

    await pick("load");

    expect(url()).toBe("/guide#guide-5");

    await pick("load");

    expect(url()).toBe("/guide#guide-5");
  });

  it("a dialog closes, and a link leads to a page with sections of the same names", async () => {
    function SamePages(): ReactNode {
      return (
        <Fragment key={useRoute().route.name}>
          <Heading id="intro" y={0} />
          <Heading id="setup" y={600} />
        </Fragment>
      );
    }

    await open(
      "/guide#intro",
      <App scrollContainer={dialog}>
        <SamePages />
        <Dialog />
      </App>,
    );
    await pick("dialog");
    await read(dialog);

    expect(url()).toBe("/guide#dialog-5");

    fireEvent.click(screen.getByRole("button"));
    // The spy has gone back to the window, and has not looked at the page yet.
    await advance(100);
    await navigate("api", { hash: "" });

    expect(url()).toBe("/api");
  });

  it("a dialog has sections of the same names as the page", async () => {
    await open(
      "/guide",
      <App scrollContainer={dialogOrPage}>
        <Pages heading={30} />
        <Dialog>
          <Sections of="guide" heading={30} />
        </Dialog>
      </App>,
    );
    scrollBox(shown()!, 4 * SECTION - 100);
    await advance(REST_MS);
    // The heading leaves through the bottom, and the one before it does not come.
    scrollBox(shown()!, 3 * SECTION + 50);
    await advance(REST_MS);

    expect(url()).toBe("/guide#guide-5");

    await pick("dialog");
    scrollBox(dialog()!, 2 * SECTION - 100);
    await advance(REST_MS);

    expect(url()).toBe("/guide#guide-3");

    await pick("dialog");

    expect(url()).toBe("/guide#guide-5");
  });

  describe("a wide window gives the page a box, and a narrow one scrolls the page itself", () => {
    function Resizable(): ReactNode {
      const [isNarrow, setIsNarrow] = useState(false);

      return (
        <App
          selector="h1, h2"
          scrollContainer={() => (isNarrow ? null : shown())}
        >
          <button
            onClick={() => {
              page.boxes.delete(shown()!);
              setIsNarrow(true);
            }}
          >
            narrow
          </button>
          <button
            onClick={() => {
              page.scrolled = 0;
              layBox(shown()!, { top: 0, height: WINDOW });
              setIsNarrow(false);
            }}
          >
            wide
          </button>
          <Titled>
            <Scroller name="guide" />
          </Titled>
        </App>
      );
    }

    it("and the address names a section", async () => {
      await open("/guide#guide-2", <Resizable />);
      await pick("narrow");

      expect(url()).toBe("/guide#guide-2");

      scrollPage(4 * SECTION);
      await advance(REST_MS);

      expect(url()).toBe("/guide#guide-5");

      await pick("wide");
      await read();

      // The window is at its top again.
      await pick("narrow");

      expect(url()).toBe("/guide#guide-1");
    });

    it("and the address names the title above the box", async () => {
      await open("/guide#top", <Resizable />);
      await pick("narrow");
      await pick("wide");

      await expect(read()).resolves.toStrictEqual([
        "/guide#top",
        "/guide#guide-5",
      ]);

      await pick("narrow");

      expect(url()).toBe("/guide#top");

      scrollPage(6 * SECTION);
      await advance(REST_MS);

      expect(url()).toBe("/guide#guide-7");
    });
  });

  it("the page moves while a dialog is open over it", async () => {
    await open(
      "/guide#guide-12",
      <App scrollContainer={dialogOrPage}>
        <Pages plain="guide" />
        <Dialog />
      </App>,
    );
    await pick("dialog");
    await read(dialog);
    // An image has loaded above, in a browser that does not make up for it.
    page.above = 200;
    await pick("dialog");

    expect(url()).toBe("/guide#guide-12");
  });

  it("the address names the title, and a dialog opens over the page and closes", async () => {
    await open(
      "/guide#top",
      <App scrollContainer={dialogOrPage}>
        <Titled>
          <Pages plain="guide" />
        </Titled>
        <Dialog />
      </App>,
    );
    await pick("dialog");

    await expect(read(dialog)).resolves.toStrictEqual([
      "/guide#top",
      "/guide#dialog-5",
    ]);

    await pick("dialog");

    expect(url()).toBe("/guide#top");
  });

  it("the reader scrolls fast past a heading of a dialog", async () => {
    await open(
      "/guide",
      <App scrollContainer={dialogOrPage}>
        <Pages />
        <Dialog>
          <Heading id="title" y={0} />
          <Heading id="terms" y={400} />
        </Dialog>
      </App>,
    );
    await pick("dialog");
    scrollBox(dialog()!, 10);
    await advance(REST_MS);

    expect(url()).toBe("/guide#guide-1");

    // It is in the zone for a frame.
    scrollBox(dialog()!, 250);
    await advance(FRAME_MS);
    scrollBox(dialog()!, 500);
    await advance(REST_MS);

    expect(url()).toBe("/guide#terms");
  });

  it("a link leads to the title above the box of the next page", async () => {
    await open(
      "/guide",
      <App>
        <Titled>
          <Pages />
        </Titled>
      </App>,
    );
    await read();
    await navigate("api", { hash: "top" });

    await expect(read()).resolves.toStrictEqual(["/api#top", "/api#api-5"]);
  });

  it.each<[string, () => ReactNode, string]>([
    ["The next page has a box of its own", () => <Pages />, "api-1"],
    [
      "One box is there for both pages",
      () => (
        <Scroller name="page">
          <PageSections />
        </Scroller>
      ),
      "top",
    ],
  ])(
    "the title of the page before is above the box of the next one. %s",
    async (_whose, draw, opened) => {
      await open(
        "/guide#top",
        <App>
          <Titled>{draw()}</Titled>
        </App>,
      );

      expect(url()).toBe("/guide#top");

      // The hash comes along.
      await navigate("api");

      await expect(read()).resolves.toStrictEqual([
        `/api#${opened}`,
        "/api#api-5",
      ]);
    },
  );

  it("a page that the app keeps is where the reader has left it", async () => {
    // The sections of both pages have the same names.
    function Kept(): ReactNode {
      const { name } = useRoute().route;

      return ["guide", "api"].map((kept) => (
        <Scroller key={kept} name="docs" hidden={kept !== name} />
      ));
    }

    await open(
      "/guide",
      <App>
        <Kept />
      </App>,
    );
    await read();
    await navigate("api", { hash: "docs-9" });

    expect(url()).toBe("/api#docs-9");

    await navigate("guide");

    expect(url()).toBe("/guide#docs-5");

    // Both sections are in the zone now.
    scrollBox(shown()!, 4 * SECTION + 100);
    await advance(REST_MS);

    expect(url()).toBe("/guide#docs-6");

    // The page adds one that is far from it.
    const more = document.createElement("h2");

    more.id = "more";
    shown()!.append(more);
    layOut(more, { y: 12 * SECTION, height: 30, end: 13 * SECTION });
    await advance(REST_MS);

    expect(url()).toBe("/guide#docs-6");
  });

  it("a page that the app keeps is where the reader has left it, in the middle of a long section", async () => {
    function Kept(): ReactNode {
      const { name } = useRoute().route;

      return (
        <>
          <Scroller name="guide" hidden={name !== "guide"}>
            <Heading id="intro" y={150} />
            <Heading id="setup" y={2000} />
          </Scroller>
          <Scroller name="api" hidden={name !== "api"} />
        </>
      );
    }

    await open(
      "/guide",
      <App>
        <Kept />
      </App>,
    );
    scrollBox(shown()!, 100);
    await advance(REST_MS);

    // No heading comes into the zone, or leaves it.
    scrollBox(shown()!, 1000);
    await advance(REST_MS);

    expect(url()).toBe("/guide#intro");

    await navigate("api");

    expect(url()).toBe("/api#api-1");

    await navigate("guide");

    expect(url()).toBe("/guide#intro");
  });

  it("a page that the app keeps is where the reader has left it, drawn anew", async () => {
    function Kept(): ReactNode {
      const { name } = useRoute().route;

      return (
        <>
          <Scroller name="guide" hidden={name !== "guide"}>
            <Fragment key={name}>
              <Sections of="guide" heading={30} />
            </Fragment>
          </Scroller>
          <Scroller name="api" hidden={name !== "api"} />
        </>
      );
    }

    await open(
      "/guide",
      <App>
        <Kept />
      </App>,
    );
    await readFifth();
    await navigate("api");

    expect(url()).toBe("/api#api-1");

    await navigate("guide");

    expect(url()).toBe("/guide#guide-5");
  });

  it("a link of a dialog leads to another path, and the list under it stays", async () => {
    await open(
      "/guide",
      <App scrollContainer={dialogOrPage}>
        <Scroller name="guide" heading={30} />
        <Dialog />
      </App>,
    );
    await readFifth();
    await pick("dialog");
    await read(dialog);
    await navigate("api");

    expect(url()).toBe("/api#dialog-5");

    await pick("dialog");

    expect(url()).toBe("/api#guide-5");
  });

  it("a link of a dialog leads to a page with sections of the same names", async () => {
    function SamePages(): ReactNode {
      return (
        <Fragment key={useRoute().route.name}>
          <Heading id="intro" y={0} />
          <Heading id="setup" y={150} />
        </Fragment>
      );
    }

    await open(
      "/guide#intro",
      <App scrollContainer={dialogOrPage}>
        <Scroller name="guide">
          <SamePages />
        </Scroller>
        <Dialog />
      </App>,
    );

    expect(url()).toBe("/guide#intro");

    await pick("dialog");
    await read(dialog);
    await navigate("api");

    expect(url()).toBe("/api#dialog-5");

    await pick("dialog");

    // As when it is opened directly.
    expect(url()).toBe("/api#setup");
  });

  it("a page that the app keeps begins anew once a link has taken it to its top", async () => {
    const blocks = numbers.map((n) => (
      <Heading key={n} id={`block-${n}`} y={(n - 1) * 100} height={100} />
    ));

    function Kept(): ReactNode {
      const { name } = useRoute().route;

      return (
        <>
          <Scroller name="guide" hidden={name !== "guide"}>
            {blocks}
          </Scroller>
          <Scroller name="api" hidden={name !== "api"} />
        </>
      );
    }

    await open(
      "/guide",
      <App>
        <Kept />
      </App>,
    );

    expect(url()).toBe("/guide#block-3");

    scrollBox(shown()!, 100);
    await advance(REST_MS);

    expect(url()).toBe("/guide#block-4");

    await navigate("api");
    await act(async () => {
      await router.navigate("guide");
    });
    scrollBox(shown()!, 0);
    await advance(REST_MS);

    expect(url()).toBe("/guide#block-3");
  });

  it.each([
    ["one box for all pages", () => ""],
    ["a box of its own on each", (name: string) => name],
  ])(
    "the reader comes back from a page without sections, with %s",
    async (_how, keyOf) => {
      function Site(): ReactNode {
        const { name } = useRoute().route;

        return (
          <Scroller name="guide" key={keyOf(name)}>
            {name === "guide" ? <Sections of="guide" /> : <form />}
          </Scroller>
        );
      }

      await open(
        "/guide",
        <App>
          <Site />
        </App>,
      );
      // Two sections are in the zone then, and the next one is nearer its top.
      scrollBox(shown()!, 5 * SECTION);
      await advance(REST_MS);
      scrollBox(shown()!, 5 * SECTION - 200);
      await advance(REST_MS);

      expect(url()).toBe("/guide#guide-5");

      await navigate("api");
      globalThis.history.back();
      await advance(2 * FRAME_MS);
      scrollBox(shown()!, 5 * SECTION - 200);
      await advance(REST_MS);

      expect(url()).toBe("/guide#guide-5");
    },
  );

  it("the next box comes some time after the one before has hidden", async () => {
    function Steps(): ReactNode {
      const [step, setStep] = useState(0);

      return (
        <>
          <button
            onClick={() => {
              setStep(1);
              setTimeout(setStep, 1000, 2);
            }}
          >
            next
          </button>
          <Scroller name="first" hidden={step > 0} />
          {step > 1 && <Scroller name="second" />}
        </>
      );
    }

    await open(
      "/guide",
      <App scrollContainer={boxAt("main:last-of-type")}>
        <Steps />
      </App>,
    );
    await pick("next");

    expect(url()).toBe("/guide#second-1");
  });

  it("the sections of a box in a shadow tree come while it is below the screen", async () => {
    function Late(): ReactNode {
      const isThere = useLater(1000);

      return (
        <main
          ref={(box) => {
            if (box) {
              layBox(box, { top: 2 * WINDOW, height: WINDOW });
            }
          }}
        >
          {isThere && <Sections of="guide" />}
        </main>
      );
    }

    const host = document.createElement("div");
    const tree = host.attachShadow({ mode: "open" });

    document.body.append(host);

    const { unmount } = await open(
      "/guide",
      <App scrollContainer={boxAt("main", tree)}>
        <Late />
      </App>,
      { container: tree as unknown as HTMLElement },
    );

    expect(url()).toBe("/guide#guide-1");

    unmount();
    host.remove();
  });

  it("the reader picks another pane of the page", async () => {
    function Panes(): ReactNode {
      const [pane, setPane] = useState("#list");

      return (
        <App scrollContainer={boxAt(pane)}>
          <button
            onClick={() => {
              setPane("#text");
            }}
          >
            text
          </button>
          <Scroller name="list" id="list" height={300} />
          <Scroller name="text" id="text" height={300} top={300} />
        </App>
      );
    }

    await open("/guide", <Panes />);

    await expect(read(boxAt("#list"))).resolves.toStrictEqual([
      "/guide#list-1",
      "/guide#list-5",
    ]);

    await pick("text");

    await expect(read(boxAt("#text"))).resolves.toStrictEqual([
      "/guide#text-1",
      "/guide#text-5",
    ]);
  });

  it("the app renders, and its function names another box now", async () => {
    function Root(): ReactNode {
      const [top, setTop] = useState("first");

      return (
        <App scrollContainer={onTop}>
          <button
            onClick={() => {
              setTop("second");
            }}
          >
            second
          </button>
          <Pile names={["first", "second"]} top={top} />
        </App>
      );
    }

    await open("/guide", <Root />);
    await pick("second");

    expect(url()).toBe("/guide#second-1");
  });

  it("the box that has been on top scrolls on", async () => {
    await open(
      "/guide",
      <App scrollContainer={onTop}>
        <Layers />
      </App>,
    );

    const first = onTop()!;

    fireEvent.click(screen.getByRole("button"));
    scrollBox(first, 4 * SECTION);
    await advance(REST_MS);

    expect(url()).toBe("/guide#second-1");
  });

  it("nothing but the reader's scroll tells of the box on top", async () => {
    await open(
      "/guide",
      <App scrollContainer={onTop}>
        <Layers />
      </App>,
    );
    await read(onTop);
    await pick("second");

    const [, scrolled] = await read(onTop);

    expect(scrolled).toBe("/guide#second-5");
  });

  describe("asks for the box when it may be another one", () => {
    /** Writes to a chat beside the box, ten times a second. */
    async function chat(): Promise<void> {
      const log = document.createElement("div");

      document.body.append(log);

      for (let line = 0; line < 20; line++) {
        log.append(document.createElement("p"));
        await advance(100);
      }

      log.remove();
    }

    it("and not for what changes beside the one on the screen", async () => {
      const getBox = vi.fn(shown);

      await open(
        "/guide",
        <App scrollContainer={getBox}>
          <Tabs kept={["first"]} />
        </App>,
      );
      getBox.mockClear();
      await chat();

      expect(getBox).not.toHaveBeenCalled();

      // The page takes it off the screen, and back.
      const box = page.boxes.get(shown()!)!;

      box.top = 2 * WINDOW;
      await advance(REST_MS);
      box.top = 0;
      await advance(REST_MS);
      getBox.mockClear();
      await chat();

      expect(getBox).not.toHaveBeenCalled();
    });

    it("and not when the one before it leaves the screen", async () => {
      const getBox = vi.fn(onTop);

      await open(
        "/guide",
        <App scrollContainer={getBox}>
          <Layers />
        </App>,
      );

      const before = page.boxes.get(onTop()!)!;

      await pick("second");
      await read(onTop);

      expect(url()).toBe("/guide#second-5");

      getBox.mockClear();
      before.top = 2 * WINDOW;
      await advance(REST_MS);

      expect(getBox).not.toHaveBeenCalled();
    });

    it("and not in each frame in which it scrolls", async () => {
      const getBox = vi.fn(shown);

      await open(
        "/guide",
        <App scrollContainer={getBox}>
          <Pages />
        </App>,
      );
      getBox.mockClear();

      for (let y = 1; y <= 20; y++) {
        scrollBox(shown()!, y);
        await advance(FRAME_MS);
      }

      expect(getBox).not.toHaveBeenCalled();
    });

    it("once for all that happens in a frame", async () => {
      const getBox = vi.fn(shown);
      const draw = (): ReactNode => (
        <App scrollContainer={getBox}>
          <Pages />
        </App>
      );
      const { rerender } = await open("/guide", draw());

      getBox.mockClear();
      rerender(draw());
      rerender(draw());
      await advance(FRAME_MS);

      expect(getBox).toHaveBeenCalledTimes(1);
    });

    it("and observes nothing of a page that has gone under a dialog, or of the dialog", async () => {
      const gone = (): Element[] =>
        [...page.observers]
          .flatMap((observer) => observer.targets())
          .filter((element) => !element.isConnected);

      await open(
        "/guide",
        <App scrollContainer={dialogOrPage}>
          <Pages />
          <Dialog />
        </App>,
      );
      await pick("dialog");
      await read(dialog);
      await navigate("api");

      expect(url()).toBe("/api#dialog-5");
      expect(gone()).toStrictEqual([]);

      await pick("dialog");

      expect(url()).toBe("/api#api-1");
      expect(gone()).toStrictEqual([]);
    });

    it("and not once the provider has gone", async () => {
      const getBox = vi.fn(shown);
      const { unmount } = await open(
        "/guide",
        <App scrollContainer={getBox}>
          <Pages />
        </App>,
      );

      unmount();
      getBox.mockClear();

      const box = document.createElement("main");

      document.body.append(box);
      layBox(box, { top: 0, height: WINDOW });
      scrollBox(box, SECTION);
      await advance(REST_MS);
      box.remove();

      expect(getBox).not.toHaveBeenCalled();
    });

    it("and hears the scrolls for that once the app has given the function", async () => {
      const heard = new Set<unknown>();
      const { addEventListener, removeEventListener } = globalThis;

      vi.spyOn(globalThis, "addEventListener").mockImplementation((...args) => {
        if (args[0] === "scroll") {
          heard.add(args[1]);
        }

        addEventListener(...args);
      });
      vi.spyOn(globalThis, "removeEventListener").mockImplementation(
        (...args) => {
          heard.delete(args[1]);
          removeEventListener(...args);
        },
      );

      function Root(): ReactNode {
        const [scrollContainer, setScrollContainer] = useState<GetBox>();

        return (
          <RouterProvider
            router={router}
            scrollSpy={{ selector: "h2", scrollContainer }}
          >
            <button
              onClick={() => {
                setScrollContainer(() => shown);
              }}
            >
              box
            </button>
            <Pages plain="guide" />
          </RouterProvider>
        );
      }

      const { unmount } = await open("/guide", <></>, { wrapper: Root });

      expect(url()).toBe("/guide#guide-1");
      expect(heard.size).toBe(0);

      await pick("box");

      expect(heard.size).toBe(1);

      unmount();

      expect(heard.size).toBe(0);
    });

    it("and not when its selector is wrong", async () => {
      const getBox = vi.fn(shown);

      vi.spyOn(console, "warn").mockImplementation(() => {});
      await open(
        "/guide",
        <App selector="h2[" scrollContainer={getBox}>
          <Tabs />
        </App>,
      );
      getBox.mockClear();
      await pick("second");
      scrollBox(shown()!, 4 * SECTION);
      await advance(REST_MS);

      expect(getBox).not.toHaveBeenCalled();
      expect(url()).toBe("/guide");
    });
  });

  it("an error of the function stops nothing of the app", async () => {
    function getBox(): HTMLElement {
      const box = shown();

      if (!box) {
        throw new Error("the page has no box");
      }

      return box;
    }

    // Each click gives the provider another function.
    function Counter(): ReactNode {
      const [count, setCount] = useState(0);

      return (
        <App scrollContainer={() => getBox()}>
          <button
            onClick={() => {
              setCount(count + 1);
            }}
          >
            {`clicked ${count}`}
          </button>
          <Pages plain="api" />
        </App>
      );
    }

    await open("/guide", <Counter />);

    await expect(navigate("api")).rejects.toThrow("the page has no box");

    fireEvent.click(screen.getByRole("button"));

    await expect(advance(REST_MS)).rejects.toThrow("the page has no box");

    fireEvent.click(screen.getByRole("button"));

    expect(screen.getByRole("button").textContent).toBe("clicked 2");

    await navigate("guide").catch(() => {});
    await advance(REST_MS);

    await expect(read()).resolves.toStrictEqual([
      "/guide#guide-1",
      "/guide#guide-5",
    ]);
  });

  it("the function fails once, and the spy sees the next change of the page", async () => {
    let isReady = true;

    const getBox = (): HTMLElement | null => {
      if (!isReady) {
        throw new Error("the page is not ready");
      }

      return shown();
    };

    function Filling(): ReactNode {
      const [step, setStep] = useState(0);

      return (
        <>
          <button
            onClick={() => {
              setStep(step + 1);
            }}
          >
            next
          </button>
          <Scroller name="guide">
            {step === 1 && <p />}
            {step === 2 && <Sections of="guide" />}
          </Scroller>
        </>
      );
    }

    await open(
      "/guide",
      <App scrollContainer={getBox}>
        <Filling />
      </App>,
    );
    isReady = false;

    await expect(pick("next")).rejects.toThrow("the page is not ready");

    isReady = true;
    await pick("next");

    expect(url()).toBe("/guide#guide-1");
  });

  it("calls the function with no receiver, so an unbound method fails aloud", async () => {
    class Layout {
      readonly box = document.createElement("main");

      container(): HTMLElement {
        return this.box;
      }
    }

    vi.spyOn(console, "error").mockReturnValue();

    await expect(
      open(
        "/guide",
        <App scrollContainer={new Layout().container}>{null}</App>,
      ),
    ).rejects.toHaveProperty(
      "errors.0.message",
      "Cannot read properties of undefined (reading 'box')",
    );
  });

  it("an IntersectionObserver of a test reports as it is given an element", async () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        unobserve = vi.fn();
        disconnect = vi.fn();
        readonly #report: (entries: object[]) => void;

        constructor(report: (entries: object[]) => void) {
          this.#report = report;
        }

        observe(target: Element): void {
          this.#report([{ target, isIntersecting: true, rootBounds: null }]);
        }
      },
    );

    await open(
      "/guide",
      <App>
        <Pages />
      </App>,
    );

    expect(screen.getAllByRole("heading")).toHaveLength(numbers.length);
  });

  it("a page that no route matches has no address to write to", async () => {
    function Body(): ReactNode {
      return useRoute().route.name === UNKNOWN_ROUTE ? (
        <Sections of="nowhere" />
      ) : (
        <Pages />
      );
    }

    await open(
      "/nowhere",
      <App selector="[id]">
        <RouterErrorBoundary
          fallback={(error) => <output>{labelOf(error)}</output>}
        >
          <Body />
        </RouterErrorBoundary>
      </App>,
    );

    expect(screen.queryByRole("status")?.textContent).toBeUndefined();
    expect(url()).toBe("/nowhere");

    await navigate("api");

    await expect(read()).resolves.toStrictEqual(["/api#api-1", "/api#api-5"]);
  });
});
