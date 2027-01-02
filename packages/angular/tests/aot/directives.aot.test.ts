/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test host components use empty classes with @Component decorators */
// RealLink / RealLinkActive under REAL AOT compilation (#1512 layer 2).
//
// In the jit project these directives' signal-input bindings are rejected
// (NG0303) and `routeName` stays at its "" default, so the subscription
// callback never sees an active-state flip, `buildHref` yields an href only when
// a URL plugin gives one, and the class-toggle paths are unreachable (CLAUDE.md
// "Coverage Ceiling").
// Here the bindings compile for real: active flips fire the source
// subscription (also covering `subscribeSourceToSignal`'s emission callback),
// href lands on the anchor, and the class add/remove transitions execute.
import { Component, Directive, effect, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter, UNKNOWN_ROUTE, type Params } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import {
  describe,
  beforeEach,
  afterEach,
  it,
  expect,
  onTestFinished,
  vi,
} from "vitest";

import { RealLink } from "../../src/directives/RealLink";
import { RealLinkActive } from "../../src/directives/RealLinkActive";
import { injectRouter } from "../../src/functions/injectRouter";
import { provideRealRouter } from "../../src/providers";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

const signedIn = signal(true);

// Sends a visitor who signs out to another page. The directive hears the
// navigation in the stack of the effect.
@Directive()
abstract class SignedOut {
  constructor() {
    const router = injectRouter();

    effect(() => {
      if (!signedIn()) {
        void router.navigate("users");
      }
    });
  }
}

@Component({
  imports: [RealLink],
  template: `<a realLink [routeName]="'home'">home</a>`,
})
class SignedOutWithLink extends SignedOut {}

@Component({
  imports: [RealLinkActive],
  template: `<li realLinkActive="on" [routeName]="'home'">home</li>`,
})
class SignedOutWithActive extends SignedOut {}

describe("RealLink / RealLinkActive (AOT)", () => {
  let router: ReturnType<typeof createRouter>;

  beforeEach(async () => {
    router = createRouter(routes);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  function mount<T>(host: new () => T) {
    TestBed.configureTestingModule({
      imports: [host],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(host);

    fixture.detectChanges();

    return fixture;
  }

  it("realLink binds routeName → href lands on the anchor", () => {
    @Component({
      template: `<a realLink [routeName]="'users'">Users</a>`,
      imports: [RealLink],
    })
    class TestHost {}

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    // The initial snapshot fires updateHref synchronously inside the first
    // effect flush — no navigation needed.
    expect(anchor.getAttribute("href")).toBe("/users");
  });

  it("realLink binds a `to` descriptor → href decomposes name/params (#1548)", () => {
    // The descriptor form is only reachable under AOT — a signal `[to]` input
    // stays at its `undefined` default under JIT, so the `resolveLinkTarget`
    // descriptor arm never runs there.
    @Component({
      template: `<a
        realLink
        [to]="{ name: 'users.profile', params: { id: '7' } }"
        >Profile</a
      >`,
      imports: [RealLink],
    })
    class TestHost {}

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    // href resolves from the descriptor's { name, params }, not the (absent)
    // channel props.
    expect(anchor.getAttribute("href")).toBe("/users/7");
  });

  // The anchor outlives the target it was built for: the address of the last one
  // would lead to another page than the link names.
  it("a realLink whose href cannot be built any more drops the attribute (#2853)", async () => {
    @Component({
      template: `<a realLink routeName="users.profile" [routeParams]="params()"
        >Profile</a
      >`,
      imports: [RealLink],
    })
    class TestHost {
      readonly params = signal<Params>({ id: "1" });
    }

    const printed = vi.spyOn(console, "error").mockImplementation(() => {});

    onTestFinished(() => {
      printed.mockRestore();
    });

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;
    const hrefWith = async (params: Params): Promise<string | null> => {
      fixture.componentInstance.params.set(params);
      fixture.detectChanges();
      await fixture.whenStable();

      return anchor.getAttribute("href");
    };

    expect(anchor.getAttribute("href")).toBe("/users/1");

    await expect(hrefWith({})).resolves.toBeNull();
    expect(printed).toHaveBeenCalledTimes(1);

    await expect(hrefWith({ id: "1" })).resolves.toBe("/users/1");
  });

  it("realLink `to` click navigates via the decomposed descriptor (#1548)", async () => {
    // Covers `onClick` under AOT (the jit twin exists, but the AOT-emit onClick
    // is only reached by a real click here — the other AOT tests drive
    // navigation through `router.navigate()` directly).
    @Component({
      template: `<a
        realLink
        [to]="{ name: 'users.profile', params: { id: '9' } }"
        >Go</a
      >`,
      imports: [RealLink],
    })
    class TestHost {}

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    anchor.dispatchEvent(new MouseEvent("click", { cancelable: true }));
    await fixture.whenStable();

    // The descriptor's { name, params } drove navigation.
    expect(router.getState()?.name).toBe("users.profile");
    expect(router.getState()?.params).toStrictEqual({ id: "9" });
  });

  // Each of the two hears the click. The inner one has it, whatever comes of its route.
  it.each([
    { inner: "users", shown: "users" },
    { inner: "nowhere", shown: "home" },
  ])(
    "a click on a realLink to $inner inside another one navigates there alone (#3328)",
    async ({ inner, shown }) => {
      @Component({
        template: `<a
          realLink
          routeName="users.profile"
          [routeParams]="{ id: 1 }"
          ><a realLink [routeName]="inner" class="inner"></a
        ></a>`,
        imports: [RealLink],
      })
      class TestHost {
        readonly inner = inner;
      }

      // The link to a route that is not there has no `href` to give, and says so.
      const report = vi.spyOn(console, "error").mockImplementation(() => {});

      onTestFinished(() => {
        report.mockRestore();
      });

      const fixture = mount(TestHost);
      const navigate = vi.spyOn(router, "navigate");

      fixture.nativeElement
        .querySelector(".inner")
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
      await fixture.whenStable();

      expect(navigate.mock.calls.map(([name]) => name)).toStrictEqual([inner]);
      expect(router.getState()?.name).toBe(shown);
    },
  );

  // An index route and its parent print one URL, and so do a 404 and a route
  // added for its address. The link names the page that the router does not show.
  describe("a realLink to the other page of the URL shown (#3320)", () => {
    beforeEach(() => {
      router.stop();
      router = createRouter(
        [
          {
            name: "users",
            path: "/users",
            children: [{ name: "index", path: "/" }],
          },
        ],
        { allowNotFound: true },
      );
    });

    it("opens the parent of the index route, with the hash of the link", async () => {
      @Component({
        template: `<a realLink [routeName]="'users'" [hash]="'team'">Team</a>`,
        imports: [RealLink],
      })
      class TestHost {}

      await router.start("/users");

      expect(router.getState()?.name).toBe("users.index");

      const navigate = vi.spyOn(router, "navigate");
      const fixture = mount(TestHost);

      fixture.nativeElement
        .querySelector("a")
        .dispatchEvent(new MouseEvent("click", { cancelable: true }));
      await fixture.whenStable();

      expect(navigate.mock.lastCall?.[3]).toStrictEqual({ hash: "team" });
      expect(router.getState()?.name).toBe("users");
    });

    it("opens the route of the URL that a 404 stands at", async () => {
      @Component({
        template: `<a
          realLink
          [routeName]="'report'"
          [routeParams]="{ id: 'q3' }"
          >Report</a
        >`,
        imports: [RealLink],
      })
      class TestHost {}

      await router.start("/reports/q3");

      expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);

      getRoutesApi(router).add({ name: "report", path: "/reports/:id" });

      const fixture = mount(TestHost);

      fixture.nativeElement
        .querySelector("a")
        .dispatchEvent(new MouseEvent("click", { cancelable: true }));
      await fixture.whenStable();

      expect(router.getState()?.name).toBe("report");
    });
  });

  it("active-state flip toggles the active class via the source subscription", async () => {
    @Component({
      template: `<a realLink [routeName]="'users'">Users</a>`,
      imports: [RealLink],
    })
    class TestHost {}

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    expect(anchor.classList.contains("active")).toBe(false);

    const setAttribute = vi.spyOn(anchor, "setAttribute");

    // The subscription callback fires synchronously from navigate() — the
    // classList is written directly, no CD pass required.
    await router.navigate("users");

    expect(anchor.classList.contains("active")).toBe(true);

    await router.navigate("home");

    expect(anchor.classList.contains("active")).toBe(false);
    // Both flips leave the href as it was, so the anchor is not rewritten.
    expect(setAttribute).not.toHaveBeenCalled();
  });

  it("pure-href refresh: params change with unchanged active flag skips the classList work", async () => {
    @Component({
      template: `<a realLink [routeName]="'users.profile'" [routeParams]="p()"
        >P</a
      >`,
      imports: [RealLink],
    })
    class TestHost {
      readonly p = signal<Params>({ id: "1" });
    }

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    expect(anchor.getAttribute("href")).toBe("/users/1");

    const toggle = vi.spyOn(anchor.classList, "toggle");

    // Content-different params re-run the source-creation effect; the fresh
    // source's initial snapshot reports the SAME inactive flag → the
    // `snap === prevActive` early-return branch runs (href refresh only).
    fixture.componentInstance.p.set({ id: "2" });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(anchor.getAttribute("href")).toBe("/users/2");
    expect(anchor.classList.contains("active")).toBe(false);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("activeClassName change is applied on the next flip and removes the stale class", async () => {
    @Component({
      template: `<a realLink [routeName]="'users'" [activeClassName]="cls()"
        >U</a
      >`,
      imports: [RealLink],
    })
    class TestHost {
      readonly cls = signal("active");
    }

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    await router.navigate("users");

    expect(anchor.classList.contains("active")).toBe(true);

    // activeClassName is NOT read by the source-creation effect — changing it
    // takes effect on the next active flip, where updateActiveClass sees
    // prevActiveClass !== activeClass and removes the stale one.
    fixture.componentInstance.cls.set("current");
    fixture.detectChanges();
    await fixture.whenStable();

    expect(anchor.classList.contains("active")).toBe(true);

    await router.navigate("home");

    expect(anchor.classList.contains("active")).toBe(false);
    expect(anchor.classList.contains("current")).toBe(false);
  });

  it("a realLink with an empty activeClassName takes no class on the active flip", async () => {
    @Component({
      template: `<a class="tab" realLink routeName="users" activeClassName=""
        >U</a
      >`,
      imports: [RealLink],
    })
    class TestHost {}

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    await router.navigate("users");

    expect(anchor.className).toBe("tab");
  });

  it("realLinkActive toggles its custom class on active flips", async () => {
    @Component({
      template: `<div [realLinkActive]="'hl'" routeName="users">tab</div>`,
      imports: [RealLinkActive],
    })
    class TestHost {}

    const fixture = mount(TestHost);
    const div = fixture.nativeElement.querySelector("div") as HTMLElement;

    expect(div.classList.contains("hl")).toBe(false);

    await router.navigate("users");

    expect(div.classList.contains("hl")).toBe(true);

    await router.navigate("home");

    expect(div.classList.contains("hl")).toBe(false);
  });

  it.each([
    { directive: "realLink", Host: SignedOutWithLink },
    { directive: "realLinkActive", Host: SignedOutWithActive },
  ])(
    "$directive: an effect that navigates runs again for its own signals only",
    async ({ Host }) => {
      signedIn.set(true);

      const fixture = mount(Host);

      signedIn.set(false);
      await fixture.whenStable();

      expect(router.getState()?.name).toBe("users");

      // The visitor goes on without signing in.
      await router.navigate("home");
      await fixture.whenStable();

      expect(router.getState()?.name).toBe("home");
    },
  );

  it("realLinkActive same-snap re-subscription takes the early return", async () => {
    @Component({
      template: `
        <div [realLinkActive]="'hl'" routeName="users" [routeParams]="p()">
          tab
        </div>
      `,
      imports: [RealLinkActive],
    })
    class TestHost {
      readonly p = signal<Params>({ q: "1" });
    }

    const fixture = mount(TestHost);
    const div = fixture.nativeElement.querySelector("div") as HTMLElement;
    const toggle = vi.spyOn(div.classList, "toggle");

    // Inactive before and after: the effect re-run's initial snapshot equals
    // prevActive → the `snap === this.prevActive` early return executes.
    fixture.componentInstance.p.set({ q: "2" });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(div.classList.contains("hl")).toBe(false);
    expect(toggle).not.toHaveBeenCalled();
  });
});
