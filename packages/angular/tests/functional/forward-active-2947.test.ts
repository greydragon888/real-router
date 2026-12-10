import { Injector, runInInjectionContext } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { describe, expect, it } from "vitest";

import { injectIsActiveRoute } from "../../src/functions/injectIsActiveRoute";
import { provideRealRouter } from "../../src/providers";

import type { Signal } from "@angular/core";

// #2947: the active check behind a link to a route that forwards answers what
// `router.isActiveRoute` answers — on on the page the forward lands on, off
// after leaving it. `RealLink` and `RealLinkActive` take the same
// `createActiveSource` path; their signal inputs bind under AOT only.
describe("injectIsActiveRoute for a forwarding route (#2947)", () => {
  it("is on on the page its forward lands on and off after leaving it", async () => {
    const router = createRouter([
      { name: "home", path: "/", forwardTo: "dashboard" },
      { name: "dashboard", path: "/dashboard" },
      { name: "settings", path: "/settings" },
    ]);

    await router.start("/settings");

    TestBed.configureTestingModule({
      providers: [provideRealRouter(router)],
    });

    const isActive: Signal<boolean> = runInInjectionContext(
      TestBed.inject(Injector),
      () => injectIsActiveRoute("home"),
    );

    const walk: { active: boolean; core: boolean }[] = [];
    const record = (): void => {
      walk.push({ active: isActive(), core: router.isActiveRoute("home") });
    };

    record();

    await router.navigate("dashboard");

    record();

    await router.navigate("settings");

    record();

    expect(walk).toStrictEqual([
      { active: false, core: false },
      { active: true, core: true },
      { active: false, core: false },
    ]);

    router.stop();
  });
});
