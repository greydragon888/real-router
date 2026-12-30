import { EnvironmentInjector } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

import { provideRealRouter } from "@real-router/angular";

import type { Plugin, PluginFactory } from "@real-router/core";

const routes = [
  { name: "home", path: "/" },
  { name: "docs", path: "/docs" },
];

const urlContextPluginFactory: PluginFactory = (router) => {
  const api = getPluginApi(router);
  const claim = api.claimContextNamespace("url");

  return {
    onTransitionSuccess: (toState, _fromState, opts) => {
      const ctx = toState.context as { url?: { hash?: string } };
      const previousHash = ctx.url?.hash ?? "";
      const optsRecord = opts as { hash?: string; hashChange?: boolean };

      claim.write(toState, {
        hash: optsRecord.hash ?? previousHash,
        hashChanged: optsRecord.hashChange ?? false,
      });
    },
  } satisfies Plugin;
};

const ioInstances: {
  observe: Mock;
  unobserve: Mock;
  disconnect: Mock;
  rootMargin: string | undefined;
}[] = [];

function installFakeIntersectionObserver(): void {
  ioInstances.length = 0;

  const FakeIO = class implements IntersectionObserver {
    public readonly root: Element | Document | null = null;
    public readonly rootMargin: string = "";
    public readonly scrollMargin: string = "";
    public readonly thresholds: readonly number[] = [];

    public observe: Mock = vi.fn();
    public unobserve: Mock = vi.fn();
    public disconnect: Mock = vi.fn();

    constructor(
      _cb: IntersectionObserverCallback,
      { rootMargin }: IntersectionObserverInit,
    ) {
      ioInstances.push({
        observe: this.observe,
        unobserve: this.unobserve,
        disconnect: this.disconnect,
        rootMargin,
      });
    }

    public takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  };

  vi.stubGlobal("IntersectionObserver", FakeIO);
}

interface Section {
  element: HTMLElement;
  inZone: boolean;
}

// What a browser reports: every section once, soon after `observe()`, and again
// when it is observed anew, enters the zone or leaves it — a cell tells of the
// last two by `report`.
function installReportingObserver(sections: Section[]): {
  report: (section: Section) => void;
} {
  const reporter = {
    report: (_section: Section): void => {
      throw new Error("no IntersectionObserver was created");
    },
  };

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      readonly #observed = new Set<Element>();

      constructor(callback: (entries: object[]) => void) {
        reporter.report = ({ element, inZone }) => {
          callback([
            {
              target: element,
              isIntersecting: inZone,
              boundingClientRect: { top: 130 },
              rootBounds: { top: 120, bottom: 240, left: 0, right: 100 },
            },
          ]);
        };
      }

      public observe(target: Element): void {
        const section = sections.find(({ element }) => element === target) ?? {
          element: target as HTMLElement,
          inZone: false,
        };

        if (!this.#observed.has(target)) {
          this.#observed.add(target);
          setTimeout(() => {
            reporter.report(section);
          }, 0);
        }
      }

      public unobserve(target: Element): void {
        this.#observed.delete(target);
      }

      public disconnect(): void {
        this.#observed.clear();
      }
    },
  );

  return reporter;
}

describe("provideRealRouter — scrollSpy", () => {
  let router: ReturnType<typeof createRouter>;

  beforeEach(async () => {
    document.body.innerHTML = "<section id='a'></section>";
    installFakeIntersectionObserver();
    router = createRouter(routes);
    router.usePlugin(urlContextPluginFactory);
    await router.start("/docs");
  });

  afterEach(() => {
    router.stop();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it("no options — IntersectionObserver not instantiated", () => {
    TestBed.configureTestingModule({
      providers: [provideRealRouter(router)],
    });
    TestBed.inject(EnvironmentInjector);

    expect(ioInstances).toHaveLength(0);
  });

  it("scrollSpy with empty selector — no observer created", () => {
    TestBed.configureTestingModule({
      providers: [provideRealRouter(router, { scrollSpy: { selector: "" } })],
    });
    TestBed.inject(EnvironmentInjector);

    expect(ioInstances).toHaveLength(0);
  });

  it("scrollSpy provided with selector — IntersectionObserver instantiated", () => {
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, { scrollSpy: { selector: "[id]" } }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    expect(ioInstances).toHaveLength(1);
    expect(ioInstances[0]?.observe).toHaveBeenCalled();
  });

  it("scrollSpy with a rootMargin — IntersectionObserver takes it", () => {
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, {
          scrollSpy: { selector: "[id]", rootMargin: "-10% 0px -50% 0px" },
        }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    expect(ioInstances[0]?.rootMargin).toBe("-10% 0px -50% 0px");
  });

  it("TestBed.resetTestingModule tears down the spy", () => {
    TestBed.configureTestingModule({
      providers: [
        provideRealRouter(router, { scrollSpy: { selector: "[id]" } }),
      ],
    });
    TestBed.inject(EnvironmentInjector);

    const disconnect = ioInstances[0]?.disconnect;

    TestBed.resetTestingModule();

    expect(disconnect).toHaveBeenCalled();
  });

  describe("until the reader scrolls", () => {
    const hashOf = (): string | undefined =>
      (router.getState()?.context as { url?: { hash: string } } | undefined)
        ?.url?.hash;

    async function pickHash(hash: string): Promise<void> {
      await router.navigate("docs", {}, undefined, {
        hash,
        force: true,
        hashChange: true,
      } as object);
    }

    function installSpy(): void {
      TestBed.configureTestingModule({
        providers: [
          provideRealRouter(router, { scrollSpy: { selector: "section" } }),
        ],
      });
      TestBed.inject(EnvironmentInjector);
    }

    function section(id: string, inZone: boolean): Section {
      const element = document.createElement("section");

      element.id = id;
      document.body.append(element);

      return { element, inZone };
    }

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("names the section in the zone after a link that leaves none in the address (#3369)", async () => {
      installReportingObserver([
        section("section-1", true),
        section("section-2", false),
      ]);
      installSpy();
      await vi.runAllTimersAsync();

      expect(hashOf()).toBe("section-1");

      await pickHash("");
      await vi.runAllTimersAsync();

      expect(hashOf()).toBe("section-1");
    });

    it("names a section that comes to a page which never stops changing (#3428)", async () => {
      const late = section("section-1", true);
      const time = document.createElement("p");

      installReportingObserver([late]);
      late.element.remove();
      document.body.append(time);
      installSpy();

      const clock = setInterval(() => {
        time.textContent = String(Date.now());
      }, 100);

      document.body.append(late.element);
      await vi.advanceTimersByTimeAsync(1000);
      clearInterval(clock);

      expect(hashOf()).toBe("section-1");
    });

    it("keeps the section of a link until the reader scrolls (#3370)", async () => {
      const picked = section("section-1", false);
      const next = section("section-2", false);
      const reporter = installReportingObserver([picked, next]);
      let scrolled = 0;

      for (const [{ element }, y] of [
        [picked, 0],
        [next, 180],
      ] as const) {
        element.getBoundingClientRect = () =>
          ({
            top: y - scrolled,
            bottom: y + 40 - scrolled,
            left: 0,
            right: 100,
          }) as DOMRect;
      }

      vi.spyOn(document.documentElement, "scrollTop", "get").mockImplementation(
        () => scrolled,
      );
      installSpy();
      await pickHash("section-1");
      // The page comes to the section, and the next one comes into the zone.
      document.dispatchEvent(new Event("scroll"));
      next.inZone = true;
      reporter.report(next);
      document.dispatchEvent(new Event("scrollend", { bubbles: true }));
      await vi.runAllTimersAsync();

      expect(hashOf()).toBe("section-1");

      scrolled = 10;
      document.dispatchEvent(new Event("scroll"));
      await vi.runAllTimersAsync();

      expect(hashOf()).toBe("section-2");
    });
  });
});
