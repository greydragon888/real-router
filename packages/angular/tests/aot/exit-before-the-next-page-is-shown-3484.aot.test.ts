/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test components keep their code in the constructor, and the hosts have none */
import { Component, effect, input, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouteView } from "../../src/components/RouteView";
import { RouteMatch } from "../../src/directives/RouteMatch";
import { injectRoute } from "../../src/functions/injectRoute";
import { injectRouteExit } from "../../src/functions/injectRouteExit";
import { provideRealRouter } from "../../src/providers";

import type { RouteExitContext } from "../../src/functions/injectRouteExit";
import type { Type } from "@angular/core";
import type { Router } from "@real-router/core";

// The router may leave a page before the framework has shown it. In the other
// adapters the page on the screen is the one before then, which has had its exit
// (#3484). `<route-view>` opens the next page in the task of the navigation, so here
// the page before is gone by then.

let router: Router;
/** Whose handler has run, and for which navigations. */
let heard: Record<string, string[]>;

const hear = (id: string, { route, nextRoute }: RouteExitContext): void => {
  const from = route.name.replace(UNKNOWN_ROUTE, "404");

  heard[id] = [...(heard[id] ?? []), `${from} to ${nextRoute.name}`];
};

const go = (name: string): void => {
  void router.navigate(name).catch(() => {});
};

/** What a listener of the app does, one that has registered before it renders. */
const sendOn = (from: string, to: string): void => {
  router.subscribe(({ route }) => {
    if (route.name === from) {
      queueMicrotask(() => {
        go(to);
      });
    }
  });
};

/** Its handler waits for nothing. */
@Component({ selector: "app-part", template: "<ng-content />" })
class Part {
  readonly name = input.required<string>();

  constructor() {
    injectRouteExit((exit) => {
      hear(this.name(), exit);
    });
  }
}

/** Plays its exit in its own markup, and says when it is over. */
@Component({
  selector: "app-animated",
  template: `<p [class.leaving]="isLeaving()">a</p>`,
})
class Animated {
  protected readonly isLeaving = signal(false);
  private over: (() => void) | undefined;

  constructor() {
    injectRouteExit((exit) => {
      hear("a", exit);
      this.isLeaving.set(true);

      return new Promise<void>((resolve) => {
        this.over = resolve;
      });
    });
    effect(() => {
      if (this.isLeaving()) {
        this.over?.();
      }
    });
  }
}

@Component({
  selector: "app-views",
  imports: [RouteView, RouteMatch, Part, Animated],
  template: `
    <app-part name="header" />
    <route-view>
      <ng-template routeMatch="a"><app-animated /></ng-template>
      <ng-template routeMatch="b">b</ng-template>
      <ng-template routeMatch="users">
        <app-part name="section">
          <route-view routeNode="users">
            <ng-template routeMatch="list"
              ><app-part name="list"
            /></ng-template>
            <ng-template routeMatch="view">view</ng-template>
          </route-view>
        </app-part>
      </ng-template>
    </route-view>
  `,
})
class Views {}

/** Shows page A by a condition of the application's own. */
@Component({
  selector: "app-condition",
  imports: [Animated],
  template: `@if (route.routeState().route.name === "a") {
    <app-animated />
  }`,
})
class Condition {
  protected readonly route = injectRoute();
}

const open = async (app: Type<unknown>): Promise<void> => {
  TestBed.configureTestingModule({ providers: [provideRealRouter(router)] });

  const fixture = TestBed.createComponent(app);

  fixture.autoDetectChanges();
  document.body.append(fixture.nativeElement as Node);
  await fixture.whenStable();
};

const on = () => router.getState()?.name;

const comesTo = (name: string) =>
  vi.waitFor(() => {
    expect(on()).toBe(name);
  });

describe("the exit of a page before the next one is shown (#3484)", () => {
  beforeEach(async () => {
    heard = {};
    router = createRouter([
      { name: "a", path: "/a" },
      { name: "b", path: "/b" },
      { name: "c", path: "/c" },
      {
        name: "users",
        path: "/users",
        children: [
          { name: "list", path: "/list" },
          { name: "view", path: "/view" },
        ],
      },
    ]);
    await router.start("/a");
  });

  afterEach(() => {
    router.dispose();
  });

  it("a page hears its own alone, and what is around the view hears each one", async () => {
    sendOn("b", "c");
    await open(Views);
    go("b");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to b"],
      header: ["a to b", "b to c"],
    });
  });

  it("a page whose route replace() has taken away does not hold the visitor", async () => {
    await open(Views);
    getRoutesApi(router).replace([{ name: "c", path: "/c" }]);

    expect(on()).toBe(UNKNOWN_ROUTE);

    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({ header: ["404 to c"] });
  });

  it("a page that a condition of the app removes does not hold the visitor", async () => {
    sendOn("b", "c");
    await open(Condition);
    go("b");

    await comesTo("c");

    expect(heard).toStrictEqual({ a: ["a to b"] });
  });

  it("a section hears what happens in it and its own", async () => {
    await router.navigate("users.list");
    await open(Views);
    go("users.view");
    go("c");
    go("b");

    await comesTo("b");

    expect(heard).toStrictEqual({
      list: ["users.list to users.view"],
      section: ["users.list to users.view", "users.view to c"],
      header: ["users.list to users.view", "users.view to c", "c to b"],
    });
  });
});
