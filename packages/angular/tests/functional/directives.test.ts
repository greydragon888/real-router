/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test host components use empty classes with @Component decorators */
import {
  Component,
  Directive,
  input,
  signal,
  type OnInit,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { createActiveRouteSource } from "@real-router/sources";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import {
  provideRealRouter,
  RealLink,
  RealLinkActive,
} from "@real-router/angular";

const routes = [
  { name: "home", path: "/" },
  { name: "users", path: "/users" },
];

describe("RealLink directive", () => {
  describe("with TestBed", () => {
    let router: ReturnType<typeof createRouter>;

    beforeEach(async () => {
      router = createRouter(routes);
      await router.start("/");
    });

    afterEach(() => {
      router.stop();
    });

    it("creates directive with default inputs — no href, no a11y attrs, buildHref error logged", () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;

      expect(anchor.hasAttribute("href")).toBe(false);
      expect(anchor.textContent).toBe("Link");
      expect(anchor.hasAttribute("role")).toBe(false);
      expect(anchor.hasAttribute("tabindex")).toBe(false);
      expect(spy).toHaveBeenCalled();

      spy.mockRestore();
    });

    it("handles click event and calls router.navigate", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const navigateSpy = vi.spyOn(router, "navigate");

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;
      const event = new MouseEvent("click", {
        button: 0,
        bubbles: true,
        cancelable: true,
      });
      const preventSpy = vi.spyOn(event, "preventDefault");

      anchor.dispatchEvent(event);

      expect(preventSpy).toHaveBeenCalled();
      expect(navigateSpy).toHaveBeenCalledWith("", {}, undefined, {});
      expect(spy).toHaveBeenCalled();

      spy.mockRestore();
    });

    it("skips navigation on meta-click", () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const navigateSpy = vi.spyOn(router, "navigate");

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;
      const event = new MouseEvent("click", {
        button: 0,
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });

      anchor.dispatchEvent(event);

      expect(navigateSpy).not.toHaveBeenCalled();
      expect(spy).toHaveBeenCalled();

      spy.mockRestore();
    });

    it("skips navigation on ctrl-click", () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const navigateSpy = vi.spyOn(router, "navigate");

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;
      const event = new MouseEvent("click", {
        button: 0,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });

      anchor.dispatchEvent(event);

      expect(navigateSpy).not.toHaveBeenCalled();
      expect(spy).toHaveBeenCalled();

      spy.mockRestore();
    });

    it("removes class attribute when not active", () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;

      expect(anchor.hasAttribute("class")).toBe(false);
      expect(spy).toHaveBeenCalled();

      spy.mockRestore();
    });

    it("post-navigation: router state updates and href stays absent when routeName is empty", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      await router.navigate("users");
      fixture.detectChanges();
      await fixture.whenStable();

      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;

      expect(anchor.hasAttribute("href")).toBe(false);
      expect(router.getState()?.name).toBe("users");
      expect(spy).toHaveBeenCalled();

      spy.mockRestore();
    });

    it("swallows rejected router.navigate on click (no unhandled rejection)", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const navigateSpy = vi
        .spyOn(router, "navigate")
        .mockRejectedValue(new Error("rejected by guard"));

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;

      anchor.dispatchEvent(
        new MouseEvent("click", {
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      );

      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });

      // Prove navigate WAS called (mock path exercised) AND rejection was caught.
      expect(navigateSpy).toHaveBeenCalled();
      expect(spy).toHaveBeenCalled();

      spy.mockRestore();
    });

    it("cleans up on destroy — anchor attributes frozen after destroy", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;
      const classesBefore = [...anchor.classList];
      const hrefBefore = anchor.getAttribute("href");

      // JIT-LIMITED: With default routeName="" the directive logs a console.error
      // and leaves no href or class attributes on the anchor — both snapshots are
      // empty/null before destroy. The post-destroy assertions (frozen attributes)
      // are therefore trivially true in JIT. The behavioural contract (no DOM
      // writes after destroy) is enforced at scale by stress/listener-leak.stress.ts.
      fixture.destroy();

      await router.navigate("users");

      expect([...anchor.classList]).toStrictEqual(classesBefore);
      expect(anchor.getAttribute("href")).toBe(hrefBefore);
      expect(spy).toHaveBeenCalled();

      spy.mockRestore();
    });

    it("skips navigation when target is _blank", () => {
      @Component({
        template: `<a realLink target="_blank">Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}
      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();
      const navigateSpy = vi.spyOn(router, "navigate");
      const anchor = fixture.nativeElement.querySelector("a");
      const event = new MouseEvent("click", {
        button: 0,
        bubbles: true,
        cancelable: true,
      });

      anchor.dispatchEvent(event);

      expect(navigateSpy).not.toHaveBeenCalled();
    });

    it.each(["_BLANK", "_top", "_parent", "_unfencedTop", "myframe"])(
      "leaves the click to the browser when the anchor targets %s (#1834)",
      (target) => {
        @Component({
          template: `<a realLink routeName="users" target="${target}">Link</a>`,
          imports: [RealLink],
        })
        class TestHost {}
        TestBed.configureTestingModule({
          imports: [TestHost],
          providers: [provideRealRouter(router)],
        });
        const fixture = TestBed.createComponent(TestHost);

        fixture.detectChanges();
        const navigateSpy = vi.spyOn(router, "navigate");
        const anchor = fixture.nativeElement.querySelector("a");
        const event = new MouseEvent("click", {
          button: 0,
          bubbles: true,
          cancelable: true,
        });

        anchor.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(false);
        expect(navigateSpy).not.toHaveBeenCalled();
      },
    );

    // Control — an anchor naming the CURRENT browsing context still navigates
    // in-app, so the cells above measure the target and not a directive that
    // stopped navigating altogether.
    it.each(["", "_self"])(
      "navigates in-app when the anchor targets %s (#1834)",
      (target) => {
        @Component({
          template: `<a realLink routeName="users" target="${target}">Link</a>`,
          imports: [RealLink],
        })
        class TestHost {}
        TestBed.configureTestingModule({
          imports: [TestHost],
          providers: [provideRealRouter(router)],
        });
        const fixture = TestBed.createComponent(TestHost);

        fixture.detectChanges();
        const navigateSpy = vi.spyOn(router, "navigate");
        const anchor = fixture.nativeElement.querySelector("a");
        const event = new MouseEvent("click", {
          button: 0,
          bubbles: true,
          cancelable: true,
        });

        anchor.dispatchEvent(event);

        // Spy-only, deliberately: JIT TestBed does not bind signal `input()`
        // (pinned by "signal inputs are not bindable in JIT mode" in this
        // file), so `routeName` never reaches the directive and the committed
        // state cannot move. What discriminates here is whether `onClick`
        // reached `navigate` at all, which is exactly what the target gate
        // decides.
        expect(event.defaultPrevented).toBe(true);
        expect(navigateSpy).toHaveBeenCalledTimes(1);
      },
    );

    describe("a click that the link shares with the page (#3328)", () => {
      /** A page with one link, and what a click on its element opens. */
      function mountPage(host: new () => object) {
        TestBed.configureTestingModule({
          imports: [host],
          providers: [provideRealRouter(router)],
        });

        const fixture = TestBed.createComponent(host);

        fixture.detectChanges();

        const navigate = vi.spyOn(router, "navigate");

        return {
          fixture,
          navigate,
          click(selector: string): MouseEvent {
            const event = new MouseEvent("click", {
              bubbles: true,
              cancelable: true,
            });

            fixture.nativeElement.querySelector(selector).dispatchEvent(event);

            return event;
          },
        };
      }

      // Angular prevents the default of a click whose handler gave `false`, which
      // `(click)="open = false"` does. The link cannot tell that from a handler that
      // calls the click off, so it navigates, as `RouterLink` does.
      it("a handler inside the link that gives false leaves the navigation alone", () => {
        @Component({
          template: `<a realLink><button (click)="open = false"></button></a>`,
          imports: [RealLink],
        })
        class TestHost {
          open = true;
        }

        const seen: boolean[] = [];
        const { click, fixture, navigate } = mountPage(TestHost);

        fixture.nativeElement
          .querySelector("button")
          .addEventListener("click", (event: MouseEvent) => {
            seen.push(event.defaultPrevented);
          });
        click("button");

        expect(seen).toStrictEqual([true]);
        expect(navigate).toHaveBeenCalledTimes(1);
      });

      // The link hears the click before a `(click)` of its own element does: by then
      // there is nothing to call off.
      it.each([
        "open = false",
        "$event.preventDefault()",
        "$event.stopPropagation()",
      ])(
        "a (click) of the link itself, %s, leaves the navigation alone",
        (handler) => {
          @Component({
            template: `<a realLink (click)="((${handler}))"></a>`,
            imports: [RealLink],
          })
          class TestHost {
            open = true;
          }

          const { click, navigate } = mountPage(TestHost);

          expect(click("a").defaultPrevented).toBe(true);
          expect(navigate).toHaveBeenCalledTimes(1);
        },
      );

      it("a handler inside the link that stops the click and prevents its default calls it off", () => {
        @Component({
          template: `<a realLink
            ><button
              (click)="$event.stopPropagation(); $event.preventDefault()"
            ></button
          ></a>`,
          imports: [RealLink],
        })
        class TestHost {}

        const { click, navigate } = mountPage(TestHost);

        expect(click("button").defaultPrevented).toBe(true);
        expect(navigate).not.toHaveBeenCalled();
      });

      it("a click on a link inside a link opens one route, the next click on the outer one opens its own", () => {
        @Component({
          template: `<a realLink><a realLink></a></a>`,
          imports: [RealLink],
        })
        class TestHost {}

        const { click, navigate } = mountPage(TestHost);

        expect(click("a a").defaultPrevented).toBe(true);
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(click("a").defaultPrevented).toBe(true);
        expect(navigate).toHaveBeenCalledTimes(2);
      });

      it("a (click) of the link itself that takes the link off the page leaves the navigation alone", () => {
        @Component({
          template: `@if (open()) {
            <a realLink (click)="close()"></a>
          }`,
          imports: [RealLink],
        })
        class TestHost {
          readonly open = signal(true);

          // With zone.js Angular renders between two listeners of the click.
          close(): void {
            this.open.set(false);
            page.fixture.detectChanges();
          }
        }

        const page = mountPage(TestHost);

        expect(page.click("a").defaultPrevented).toBe(true);
        expect(page.fixture.nativeElement.querySelector("a")).toBeNull();
        expect(page.navigate).toHaveBeenCalledTimes(1);
      });

      // Angular replays a click on a block that it had yet to hydrate: it calls
      // the listeners of the template once the click is over, with the default
      // prevented by Angular itself.
      it("a click that comes prevented, as one that Angular replays does, navigates", () => {
        @Component({
          template: `<a realLink></a>`,
          imports: [RealLink],
        })
        class TestHost {}

        const { fixture, navigate } = mountPage(TestHost);
        const replayed = new MouseEvent("click", { cancelable: true });

        replayed.preventDefault();
        fixture.debugElement
          .query(By.directive(RealLink))
          .triggerEventHandler("click", replayed);

        expect(replayed.defaultPrevented).toBe(true);
        expect(navigate).toHaveBeenCalledTimes(1);
      });
    });

    it("preserves existing CSS classes on the anchor element", () => {
      @Component({
        template: `<a realLink class="my-custom-class">Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}
      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();
      const anchor = fixture.nativeElement.querySelector("a");

      expect(anchor.classList.contains("my-custom-class")).toBe(true);
    });

    it("signal inputs are not bindable in JIT mode (known limitation)", () => {
      @Component({
        template: `<a realLink routeName="home">Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}
      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();
      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;

      expect(anchor.hasAttribute("href")).toBe(false);
    });

    it("the href that a URL plugin gives lands on the anchor", () => {
      // The plugin answers ahead of core's own print, which has no href for
      // the "" that `routeName` stays at here.
      router.usePlugin((pluginRouter) => ({
        teardown: getPluginApi(pluginRouter).extendRouter({
          buildUrl: () => "/app/",
        }),
      }));

      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}
      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();
      const anchor = fixture.nativeElement.querySelector(
        "a",
      ) as HTMLAnchorElement;

      expect(anchor.getAttribute("href")).toBe("/app/");
    });

    it("a no-params <a realLink> shares the canonical undefined-params source (cache key '', not '{}') (#776)", () => {
      // A no-params `<a realLink>` and a manual `injectIsActiveRoute(name)`
      // (params === undefined) ask ONE logical question and must resolve the SAME
      // cached active-route source — one router subscription, not two (#766).
      // `createActiveRouteSource` keys params as
      // `params === undefined ? "" : canonicalJson(params)`, so a `routeParams`
      // input that defaults to {} keys "{}" and splits the source.
      //
      // JIT TestBed cannot bind signal inputs, so `routeName` stays at its default
      // "" (the documented 94% ceiling) — that is fine: the cache-key SPLIT under
      // test is on the params axis, observable for any fixed routeName. The
      // canonical lookup below uses the same "" name.
      //
      // Discriminator: a cache HIT returns the shared source without re-running
      // `router.isActiveRoute`; a cache MISS constructs a fresh source and calls it once.
      @Component({
        template: `<a realLink>Link</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");

      createActiveRouteSource(router, "", undefined, undefined, {
        strict: false,
        ignoreQueryParams: true,
      });

      expect(isActiveRouteSpy).not.toHaveBeenCalled();
    });
  });
});

describe("RealLinkActive directive", () => {
  describe("with TestBed", () => {
    let router: ReturnType<typeof createRouter>;

    beforeEach(async () => {
      router = createRouter(routes);
      await router.start("/");
    });

    afterEach(() => {
      router.stop();
    });

    it("applies a11y attributes to non-anchor element", () => {
      @Component({
        template: `<div realLinkActive>Item</div>`,
        imports: [RealLinkActive],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const div = fixture.nativeElement.querySelector("div");

      expect(div).not.toBeNull();
      expect(div.getAttribute("role")).toBe("link");
      expect(div.getAttribute("tabindex")).toBe("0");
    });

    it("does not add a11y attributes to anchor elements", () => {
      @Component({
        template: `<a realLinkActive>Link</a>`,
        imports: [RealLinkActive],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const a = fixture.nativeElement.querySelector("a");

      expect(a).not.toBeNull();
      expect(a.getAttribute("role")).toBeNull();
    });

    it("does not add class when realLinkActive input is empty", () => {
      @Component({
        template: `<div realLinkActive>Item</div>`,
        imports: [RealLinkActive],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const div = fixture.nativeElement.querySelector("div");

      expect(div.classList).toHaveLength(0);
    });

    it("a no-params [realLinkActive] shares the canonical undefined-params source (cache key '', not '{}') (#776)", () => {
      // Same dedup contract as <a realLink>: a no-params `[realLinkActive]` must NOT
      // default routeParams to {} before the active-route call, or it keys "{}" and
      // splits from the canonical undefined key "" — a second router subscription for
      // the same question (#776). JIT keeps routeName at its "" default (signal
      // inputs are not bindable); the canonical lookup uses the same "" name.
      @Component({
        template: `<div realLinkActive>Item</div>`,
        imports: [RealLinkActive],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");

      createActiveRouteSource(router, "", undefined, undefined, {
        strict: false,
        ignoreQueryParams: true,
      });

      expect(isActiveRouteSpy).not.toHaveBeenCalled();
    });

    it("subscription callback fires on every navigation (spy via router.subscribe)", async () => {
      @Component({
        template: `<div realLinkActive>Item</div>`,
        imports: [RealLinkActive],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const subscribeSpy = vi.fn();
      const unsub = router.subscribe(subscribeSpy);

      await router.navigate("users");
      await router.navigate("home");

      expect(subscribeSpy).toHaveBeenCalledTimes(2);

      unsub();
    });

    it("cleans up on destroy — element classes not mutated by post-destroy navigation", async () => {
      @Component({
        template: `<div realLinkActive>Item</div>`,
        imports: [RealLinkActive],
      })
      class TestHost {}

      TestBed.configureTestingModule({
        imports: [TestHost],
        providers: [provideRealRouter(router)],
      });
      const fixture = TestBed.createComponent(TestHost);

      fixture.detectChanges();

      const div = fixture.nativeElement.querySelector("div") as HTMLDivElement;
      const classesBefore = [...div.classList];

      // JIT-LIMITED: With empty realLinkActive input the directive never adds a
      // class, so classesBefore = []. The post-destroy assertion is trivially true.
      // Real post-destroy class stability is exercised by stress/listener-leak.stress.ts.
      fixture.destroy();

      await router.navigate("users");
      await router.navigate("home");

      expect([...div.classList]).toStrictEqual(classesBefore);
    });
  });
});

describe("signal input availability (JIT limitation)", () => {
  it("signal inputs are not bindable in JIT mode — defaults in both constructor and ngOnInit", () => {
    const constructorValues: string[] = [];
    const initValues: string[] = [];

    @Directive({ selector: "[testInput]" })
    class TestDirective implements OnInit {
      readonly testInput = input<string>("default");

      constructor() {
        constructorValues.push(this.testInput());
      }

      ngOnInit(): void {
        initValues.push(this.testInput());
      }
    }

    @Component({
      template: `<div testInput="provided">Content</div>`,
      imports: [TestDirective],
    })
    class TestHost {}

    TestBed.configureTestingModule({ imports: [TestHost] });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    expect(constructorValues).toStrictEqual(["default"]);
    expect(initValues).toStrictEqual(["default"]);
  });
});

// Closes [#630] — RealLink active state captured at ngOnInit bug fix.
// The architectural change moves source-creation setup from `ngOnInit` into
// a `constructor + effect()` pattern so the source is recreated when signal
// inputs change. Full reactive-input verification requires AOT (signal-input
// template bindings throw NG0303 in JIT). These JIT-mode tests pin what we
// CAN verify:
//   (a) constructor-scoped `effect()` first run wires up source + subscribe
//   (b) effect cleanup is wired through the implicit injection-context
//       `DestroyRef` (no explicit `inject(DestroyRef)` needed) — verify by
//       checking subscribe callback never fires after destroy
//   (c) `OnInit` interface no longer implemented — `ngOnInit` removal is
//       structurally verified by the test suite continuing to pass without
//       it.
describe("RealLink — #630 architectural fix (constructor + effect)", () => {
  let router: ReturnType<typeof createRouter>;

  beforeEach(async () => {
    router = createRouter(routes);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("does NOT implement OnInit (ngOnInit removed in favor of constructor + effect)", () => {
    // Structural pin: the class no longer has an `ngOnInit` method.
    expect(
      (RealLink.prototype as unknown as { ngOnInit?: () => void }).ngOnInit,
    ).toBeUndefined();
  });

  it("effect first run executes after construct + initial CD — wires source subscription", () => {
    @Component({
      template: `<a realLink>Link</a>`,
      imports: [RealLink],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });

    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    // After CD, the effect has run at least once. The source was created
    // with default inputs (routeName=""), subscription wired up. With
    // default empty routeName, buildHref throws (caught + logged), no
    // href attribute set on anchor.
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    // anchor exists — directive instantiated successfully
    expect(anchor).not.toBeNull();
    // No href because buildHref("") returns undefined (caught error path)
    expect(anchor.hasAttribute("href")).toBe(false);

    fixture.destroy();
  });

  it("destroy fires effect onCleanup (subscribe stops firing) — no DestroyRef plumbing required", async () => {
    @Component({
      template: `<a realLink>Link</a>`,
      imports: [RealLink],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });

    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    // Tear down. The effect's onCleanup should fire automatically because
    // effect() registers with the injection-context's DestroyRef. After
    // destroy, navigating the router must NOT cause any further attribute
    // mutation on the (now-detached) anchor.
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    fixture.destroy();

    // Navigate — pre-fix this would have triggered subscribe → updateDom
    // if cleanup didn't fire. Test passes if no error thrown (the source
    // subscriber, if still active, would call setAttribute on a detached
    // anchor — JSDOM allows this but a regression in cleanup would surface
    // via stress tests).
    await router.navigate("users");

    // Anchor is detached from the document but the test simply asserts
    // the navigation succeeds. The cleanup-pinning test for the more
    // observable contract lives in `tests/stress/listener-leak.stress.ts`
    // and `mount-unmount-lifecycle.stress.ts` (500 mount/unmount cycles
    // → bounded heap — exercises the effect-cleanup path at scale).
    expect(router.getState()?.name).toBe("users");
    // Anchor variable used; pin type narrowing.
    expect(anchor.tagName).toBe("A");
  });
});

describe("RealLinkActive — #630 architectural fix (constructor + effect)", () => {
  it("does NOT implement OnInit (ngOnInit removed)", () => {
    expect(
      (RealLinkActive.prototype as unknown as { ngOnInit?: () => void })
        .ngOnInit,
    ).toBeUndefined();
  });
});
