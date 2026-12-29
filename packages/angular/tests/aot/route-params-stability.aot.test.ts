// `RealLink` and `RealLinkActive` read `routeParams` through a content-stable
// signal. A binding that hands a fresh object of the same content — a store
// that emits an equal object, a `@for` refreshed with equal items — neither
// re-creates the link's active-route source nor rebuilds its href (#988), and
// params that are not there stay `undefined`, the shared selector's question
// (#776). Only AOT binds a directive's signal input (CLAUDE.md "JIT mode
// limitations"), so the cells live in this project.
//
// A link with params has a `createActiveRouteSource` of its own: it holds a
// router subscription while the link subscribes, so a re-created source shows
// as a `router.subscribe` call. The href goes through `router.buildUrl`, which
// the URL plugin provides and only the link calls.
import { Component, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { RealLink } from "../../src/directives/RealLink";
import { RealLinkActive } from "../../src/directives/RealLinkActive";
import { provideRealRouter } from "../../src/providers";
import { countLiveSubscriptions } from "../functional/helpers";

import type { WritableSignal } from "@angular/core";
import type { ComponentFixture } from "@angular/core/testing";
import type { Params, Router } from "@real-router/core";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

describe("RealLink / RealLinkActive routeParams (AOT)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter(routes);
    router.usePlugin(browserPluginFactory());
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  function mount<T>(host: new () => T): ComponentFixture<T> {
    TestBed.configureTestingModule({
      imports: [host],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(host);

    fixture.detectChanges();

    return fixture;
  }

  async function pass<T>(fixture: ComponentFixture<T>) {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  // Each step hands the input a fresh object of the same content.
  async function sameContent<T extends { params: WritableSignal<Params> }>(
    fixture: ComponentFixture<T>,
  ) {
    for (let step = 0; step < 3; step++) {
      fixture.componentInstance.params.set({
        ...fixture.componentInstance.params(),
      });
      await pass(fixture);
    }
  }

  it("RealLink: fresh params of the same content keep its source and href; new content replaces both", async () => {
    @Component({
      template: `<a realLink routeName="users.profile" [routeParams]="params()"
        >P</a
      >`,
      imports: [RealLink],
    })
    class TestHost {
      readonly params = signal<Params>({ id: "1" });
    }

    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;
    const subscribe = vi.spyOn(router, "subscribe");
    const buildUrl = vi.spyOn(router, "buildUrl");

    await sameContent(fixture);
    // The active flip runs the link's subscription callback, which reads the
    // href: a computed that saw a changed params reference would rebuild it.
    await router.navigate("users.profile", { id: "1" });

    expect({
      subscribe: subscribe.mock.calls.length,
      buildUrl: buildUrl.mock.calls.length,
      href: anchor.getAttribute("href"),
      active: anchor.classList.contains("active"),
    }).toStrictEqual({
      subscribe: 0,
      buildUrl: 0,
      href: "/users/1",
      active: true,
    });

    fixture.componentInstance.params.set({ id: "2" });
    await pass(fixture);

    expect({
      subscribe: subscribe.mock.calls.length,
      buildUrl: buildUrl.mock.calls.length,
      href: anchor.getAttribute("href"),
      active: anchor.classList.contains("active"),
    }).toStrictEqual({
      subscribe: 1,
      buildUrl: 1,
      href: "/users/2",
      active: false,
    });
  });

  it("RealLinkActive: fresh params of the same content keep its source; new content replaces it", async () => {
    @Component({
      template: `<div
        realLinkActive="hl"
        routeName="users.profile"
        [routeParams]="params()"
      >
        tab
      </div>`,
      imports: [RealLinkActive],
    })
    class TestHost {
      readonly params = signal<Params>({ id: "1" });
    }

    const fixture = mount(TestHost);
    const div = fixture.nativeElement.querySelector("div") as HTMLElement;
    const subscribe = vi.spyOn(router, "subscribe");

    await sameContent(fixture);
    await router.navigate("users.profile", { id: "1" });

    expect({
      subscribe: subscribe.mock.calls.length,
      active: div.classList.contains("hl"),
    }).toStrictEqual({ subscribe: 0, active: true });

    fixture.componentInstance.params.set({ id: "2" });
    await pass(fixture);

    expect({
      subscribe: subscribe.mock.calls.length,
      active: div.classList.contains("hl"),
    }).toStrictEqual({ subscribe: 1, active: false });
  });

  it("RealLink: params taken away leave the link on the shared name selector (#776)", () => {
    // The link's target moves from a profile to the list. With no params the
    // link asks the default question and shares the selector the Home link
    // holds; a `{}` in their place would key a source of its own.
    @Component({
      template: `<a realLink routeName="home">Home</a>
        <a realLink [routeName]="target().name" [routeParams]="target().params"
          >Target</a
        >`,
      imports: [RealLink],
    })
    class TestHost {
      readonly target = signal<{ name: string; params?: Params }>({
        name: "users.profile",
        params: { id: "1" },
      });
    }

    const live = countLiveSubscriptions(router);
    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelectorAll(
      "a",
    )[1] as HTMLAnchorElement;

    // The provider's own, the Home link's and the target's.
    expect(live()).toBe(3);

    fixture.componentInstance.target.set({ name: "users" });
    fixture.detectChanges();

    expect({ live: live(), href: anchor.getAttribute("href") }).toStrictEqual({
      live: 2,
      href: "/users",
    });
  });

  it("RealLink: a destroyed link releases its subscription and no longer follows navigation", async () => {
    @Component({
      template: `<a realLink routeName="users">U</a>`,
      imports: [RealLink],
    })
    // eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a template host has no members
    class TestHost {}

    const live = countLiveSubscriptions(router);
    const fixture = mount(TestHost);
    const anchor = fixture.nativeElement.querySelector(
      "a",
    ) as HTMLAnchorElement;

    // The provider's own, which stays, and the link's.
    expect(live()).toBe(2);

    fixture.destroy();
    await router.navigate("users");

    expect({
      live: live(),
      active: anchor.classList.contains("active"),
    }).toStrictEqual({ live: 1, active: false });
  });
});
