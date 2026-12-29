import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { injectRouteNode } from "../../src/functions/injectRouteNode";
import { provideRealRouter } from "../../src/providers";
import {
  countLiveSubscriptions,
  createStressRouter,
  mountInEnvironment,
} from "./helpers";

import type { Router } from "@real-router/core";

describe("destroy during callback (Angular)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(20);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("destroying component mid-navigation does not throw or leak", async () => {
    @Component({ template: "" })
    class Consumer {
      route = injectRouteNode("");
    }

    const live = countLiveSubscriptions(router);

    TestBed.configureTestingModule({
      imports: [Consumer],
      providers: [provideRealRouter(router)],
    });

    const fixture = TestBed.createComponent(Consumer);

    fixture.detectChanges();

    // The provider and the consumer's node source.
    expect(live()).toBe(2);

    const navigationPromise = router.navigate("route1");

    fixture.destroy();

    await navigationPromise;

    expect(router.getState()?.name).toBe("route1");
    // The destroyed consumer released the node subscription; the provider's is
    // the one left.
    expect(live()).toBe(1);
    await expect(router.navigate("route2")).resolves.toBeDefined();
  });

  it("100 mount/destroy cycles interleaved with navigation — every cycle releases its subscription", async () => {
    @Component({ template: "" })
    class Consumer {
      route = injectRouteNode("");
    }

    const live = countLiveSubscriptions(router);

    for (let i = 0; i < 100; i++) {
      const consumer = mountInEnvironment(Consumer, [
        provideRealRouter(router),
      ]);

      // The provider and the consumer's node source.
      expect(live()).toBe(2);

      const targetRoute = `route${i % 20}`;

      if (router.getState()?.name !== targetRoute) {
        await router.navigate(targetRoute);
      }

      consumer.destroy();
    }

    expect(live()).toBe(0);
    expect(router.getState()?.name).toBe("route19");
    await expect(router.navigate("route5")).resolves.toBeDefined();
  });

  it("router still works after component destroyed mid-callback", async () => {
    @Component({ template: "" })
    class Consumer {
      route = injectRouteNode("route0");
    }

    const live = countLiveSubscriptions(router);

    TestBed.configureTestingModule({
      imports: [Consumer],
      providers: [provideRealRouter(router)],
    });

    const fixture = TestBed.createComponent(Consumer);

    fixture.detectChanges();

    // The provider and the consumer's node source.
    expect(live()).toBe(2);

    let unsubscribeCalled = false;

    const unsub = router.subscribe(() => {
      if (!unsubscribeCalled) {
        unsubscribeCalled = true;
        fixture.destroy();
      }
    });

    await router.navigate("route1");

    expect(unsubscribeCalled).toBe(true);
    expect(router.getState()?.name).toBe("route1");
    // The consumer destroyed during the emission released its subscription;
    // the provider's and the test's own are left.
    expect(live()).toBe(2);

    unsub();

    await expect(router.navigate("route2")).resolves.toBeDefined();
  });
});
