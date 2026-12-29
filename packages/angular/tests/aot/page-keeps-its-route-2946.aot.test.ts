/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test components keep their code in the constructor, and the hosts have none */
import { NgComponentOutlet, NgTemplateOutlet } from "@angular/common";
import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  type ComponentRef,
  computed,
  createComponent,
  createEnvironmentInjector,
  DestroyRef,
  effect,
  EnvironmentInjector,
  inject,
  Injectable,
  Injector,
  type OnDestroy,
  type OnInit,
  signal,
  type TemplateRef,
  type Type,
  untracked,
  viewChild,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { createRouteNodeSource } from "@real-router/sources";
import { afterEach, describe, expect, it } from "vitest";

import { RouteView } from "../../src/components/RouteView";
import { RouteMatch } from "../../src/directives/RouteMatch";
import { RouteNotFound } from "../../src/directives/RouteNotFound";
import { injectRoute } from "../../src/functions/injectRoute";
import { injectRouteNode } from "../../src/functions/injectRouteNode";
import { injectRouter } from "../../src/functions/injectRouter";
import {
  NAVIGATOR,
  provideRealRouter,
  ROUTE,
  ROUTER,
} from "../../src/providers";

import type { RealRouterOptions } from "../../src/providers";
import type { RouteSignals } from "../../src/types";
import type { Router, State } from "@real-router/core";

// A page the router has left keeps the route it was shown for until its view
// shows the next one (#2946). What the application keeps after that follows the
// router again.

const VIEW = [RouteView, RouteMatch, RouteNotFound];

// What the pages of a cell ran for: an id of another page is `undefined`.
let ran: unknown[];

@Component({ selector: "some-page", template: "" })
class AnyPage {}

const PAGES = `
  <route-view>
    <ng-template routeMatch="home">home</ng-template>
    <ng-template routeMatch="users">users</ng-template>
    <ng-template routeMatch="item"><some-page /></ng-template>
    <ng-template routeNotFound>not found</ng-template>
  </route-view>
`;

@Component({ selector: "nav-bar", template: "" })
class NavBar {
  protected readonly route = injectRoute();
  protected readonly node = injectRouteNode("item");
}

@Component({ imports: [...VIEW, AnyPage], template: PAGES })
class PagesAlone {}

@Component({
  imports: [...VIEW, AnyPage, NavBar],
  template: `<nav-bar />${PAGES}`,
})
class PagesUnderANavBar {}

// Renders ahead of the view in it.
@Component({ imports: [...VIEW, AnyPage], template: PAGES })
class PagesInALayoutThatReads {
  protected readonly route = injectRoute();
}

// As the components of an application that came from Angular 21.
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [...VIEW, AnyPage],
  template: PAGES,
})
class PagesInAnEagerLayoutThatReads {
  protected readonly route = injectRoute();
}

// The menu of a section opens with its route, ahead of the turn of the view.
@Component({
  imports: [...VIEW, AnyPage, NavBar],
  template: `
    @if (users.routeState().route) {
      <nav-bar />
    }
    ${PAGES}
  `,
})
class PagesUnderASectionMenu {
  protected readonly users = injectRouteNode("users");
}

const ITEMS = `
  <route-view>
    <ng-template routeMatch="item"><some-page /></ng-template>
  </route-view>
`;

// The view of the pages has nothing to show for the next route, and hears of it
// behind a view that has.
@Component({
  imports: [...VIEW, AnyPage],
  template: `
    <route-view>
      <ng-template routeMatch="home">home</ng-template>
      <ng-template routeMatch="users">users</ng-template>
      <ng-template routeMatch="item">item</ng-template>
    </route-view>
    ${ITEMS}
  `,
})
class PagesBesideAView {}

// The layout takes the view away ahead of that view's turn.
@Component({
  imports: [...VIEW, AnyPage],
  template: `
    @if (name() === "item") {
      ${ITEMS}
    } @else {
      {{ name() }}
    }
  `,
})
class PagesInABlockOfTheLayout {
  protected readonly name = computed(() => {
    const { name } = this.route.routeState().route;

    return name === UNKNOWN_ROUTE ? "not found" : name;
  });

  private readonly route = injectRoute();
}

// The view in a page has nothing to show anew when the router comes back to it,
// and goes with that page.
@Component({
  imports: [...VIEW, AnyPage, NavBar],
  template: `
    <nav-bar />
    <route-view>
      <ng-template routeMatch="home">home</ng-template>
      <ng-template routeMatch="users">users</ng-template>
      <ng-template routeMatch="item">
        <route-view>
          <ng-template routeMatch="item"><some-page /></ng-template>
        </route-view>
      </ng-template>
      <ng-template routeNotFound>not found</ng-template>
    </route-view>
  `,
})
class PagesInAPage {}

describe("a page keeps the route it was shown for (#2946)", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
    Reflect.deleteProperty(document, "startViewTransition");
  });

  async function open(
    Host: Type<unknown>,
    Page: Type<unknown>,
    {
      url = "/",
      listen,
      ...options
    }: RealRouterOptions & {
      url?: string;
      listen?: (router: Router) => void;
    } = {},
  ) {
    ran = [];
    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "users", path: "/users" },
        { name: "item", path: "/items/:id" },
      ],
      { allowNotFound: true },
    );
    await router.start(url);
    // Ahead of any listener of the adapter's.
    listen?.(router);
    TestBed.configureTestingModule({
      providers: [provideRealRouter(router, options)],
    });
    TestBed.overrideComponent(Host, {
      remove: { imports: [AnyPage] },
      add: { imports: [Page] },
    });

    const fixture = TestBed.createComponent(Host);

    const screen = (): string =>
      (fixture.nativeElement as HTMLElement).textContent
        .replaceAll(/\s+/g, " ")
        .trim();

    const settled = async (): Promise<string> => {
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();

      return screen();
    };

    fixture.detectChanges();

    const go = async (name: string, id?: string): Promise<string> => {
      await router.navigate(name, id === undefined ? {} : { id });

      return settled();
    };

    const click = (selector: string): void => {
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLElement>(selector)
        ?.click();
    };

    return { screen, settled, go, click };
  }

  /** Navigates in the constructor of a component: the views wait for Angular's pass. */
  const fromAConstructor = (run: () => void): void => {
    @Component({ selector: "go-now", template: "" })
    class GoNow {
      constructor() {
        run();
      }
    }

    TestBed.createComponent(GoNow);
  };

  describe("as it goes", () => {
    @Component({
      selector: "some-page",
      template: `draft<button (click)="leave()"></button>`,
    })
    class SavesByRoute implements OnDestroy {
      private readonly route = injectRoute();

      ngOnDestroy(): void {
        ran.push(this.route.routeState().route.params.id);
      }

      protected leave(): void {
        void router.navigate("home");
      }
    }

    @Component({ selector: "some-page", template: "draft" })
    class SavesByNode implements OnDestroy {
      private readonly node = injectRouteNode("item");

      ngOnDestroy(): void {
        ran.push(this.node.routeState().route?.params.id);
      }
    }

    @Component({ selector: "some-page", template: "draft" })
    class SavesByDestroyRef {
      constructor() {
        const { routeState } = injectRouteNode("item");

        inject(DestroyRef).onDestroy(() => {
          ran.push(routeState().route?.params.id);
        });
      }
    }

    // The first to read the route is a service that a listener of the
    // application's starts, in the middle of the announcement.
    it("saves under its own id when a service starts as the page opens", async () => {
      const titles: string[] = [];

      @Injectable({ providedIn: "root" })
      class Title {
        readonly name = computed(() => this.signals.routeState().route?.name);

        private readonly signals = inject(ROUTE);
      }

      const { go } = await open(PagesAlone, SavesByRoute, {
        listen: (started) => {
          started.subscribe(({ route }) => {
            if (route.name === "item") {
              titles.push(TestBed.inject(Title).name() ?? "none");
            }
          });
        },
      });

      await go("item", "1");
      await go("home");

      expect(ran).toStrictEqual(["1"]);
      expect(titles).toStrictEqual(["item"]);
    });

    // A service follows the router. Here its signal is the first one of the
    // route, so it hears of the next page behind the view.
    it.each([
      { place: "in a view alone", Host: PagesAlone },
      {
        place: "under the menu of the next section",
        Host: PagesUnderASectionMenu,
      },
      { place: "in a view beside another", Host: PagesBesideAView },
    ])(
      "$place, saves under its own id, read from a service that reads the route",
      async ({ Host }) => {
        @Injectable({ providedIn: "root" })
        class CurrentItem {
          readonly id = computed(() => this.route.routeState().route.params.id);

          private readonly route = injectRoute();
        }

        @Component({ selector: "some-page", template: "draft" })
        class SavesByService implements OnDestroy {
          private readonly item = inject(CurrentItem);

          ngOnDestroy(): void {
            ran.push(this.item.id());
          }
        }

        const { go } = await open(Host, SavesByService);

        await go("item", "1");
        await go("users");
        await go("item", "2");
        await go("home");

        expect(ran).toStrictEqual(["1", "2"]);
      },
    );

    // The page that asked for the service goes in the pass that creates it.
    it("saves under its own id when a service sends the visitor away as it is created", async () => {
      @Injectable({ providedIn: "root" })
      class Session {
        private readonly router = injectRouter();

        constructor() {
          this.signIn();
        }

        private signIn(): void {
          void this.router.navigate("users");
        }
      }

      @Component({ selector: "some-page", template: "draft" })
      class AccountPage extends SavesByRoute {
        protected readonly session = inject(Session);
      }

      const { settled } = await open(PagesAlone, AccountPage, {
        url: "/items/1",
      });

      await expect(settled()).resolves.toBe("users");
      expect(ran).toStrictEqual(["1"]);
    });

    it("finds the route it was opened from as well", async () => {
      @Component({ selector: "some-page", template: "draft" })
      class OpenedFrom implements OnDestroy {
        private readonly readers = [injectRoute(), injectRouteNode("item")];

        ngOnDestroy(): void {
          for (const { routeState } of this.readers) {
            ran.push(routeState().previousRoute?.name);
          }
        }
      }

      const { go } = await open(PagesUnderANavBar, OpenedFrom);

      await go("users");
      await go("item", "1");
      await go("home");

      expect(ran).toStrictEqual(["users", "users"]);
    });

    it("the page of the 404 finds its address on the 404's own node", async () => {
      @Component({ selector: "some-page", template: "not found" })
      class MissingPage implements OnDestroy {
        private readonly node = injectRouteNode(UNKNOWN_ROUTE);

        ngOnDestroy(): void {
          ran.push(this.node.routeState().route?.path);
        }
      }

      @Component({
        imports: [...VIEW, AnyPage],
        template: `
          <route-view>
            <ng-template routeMatch="home">home</ng-template>
            <ng-template routeNotFound><some-page /></ng-template>
          </route-view>
        `,
      })
      class ViewOfThe404 {}

      const { settled, go } = await open(ViewOfThe404, MissingPage);

      router.navigateToNotFound("/missing");

      await expect(settled()).resolves.toBe("not found");
      await expect(go("home")).resolves.toBe("home");
      expect(ran).toStrictEqual(["/missing"]);
    });

    describe.each([
      { place: "in a view alone", Host: PagesAlone },
      {
        place: "under a nav bar that reads the route",
        Host: PagesUnderANavBar,
      },
      {
        place: "in a layout that reads the route",
        Host: PagesInALayoutThatReads,
      },
      {
        place: "in one that every pass checks",
        Host: PagesInAnEagerLayoutThatReads,
      },
      {
        place: "under the menu of the next section",
        Host: PagesUnderASectionMenu,
      },
      { place: "in a view of another page", Host: PagesInAPage },
      { place: "in a block of the layout", Host: PagesInABlockOfTheLayout },
    ])("$place", ({ Host }) => {
      it.each([
        { read: "injectRoute()", Page: SavesByRoute },
        { read: "injectRouteNode()", Page: SavesByNode },
        {
          read: "injectRouteNode() in DestroyRef.onDestroy()",
          Page: SavesByDestroyRef,
        },
      ])("saves under its own id, read from $read", async ({ Page }) => {
        const { go } = await open(Host, Page);

        await go("item", "1");
        await go("users");
        await go("item", "2");
        await go("home");

        expect(ran).toStrictEqual(["1", "2"]);
      });

      // Angular marks the page and all that is around it as views to render, so
      // a layout that reads the route checks this one ahead of its turn.
      it("does so when a button of the page leads away", async () => {
        const { settled, go, click } = await open(Host, SavesByRoute);

        await go("item", "1");
        click("button");

        await expect(settled()).resolves.toBe("home");
        expect(ran).toStrictEqual(["1"]);
      });

      // An interceptor of `HttpClient` runs in one, for example.
      it.each([
        { read: "injectRoute()", Page: SavesByRoute },
        { read: "injectRouteNode()", Page: SavesByNode },
      ])(
        "does so when the navigation is made in an injection context, read from $read",
        async ({ Page }) => {
          const { settled } = await open(Host, Page);

          const leave = async (name: string, id?: string): Promise<string> => {
            await TestBed.runInInjectionContext(() =>
              router.navigate(name, id === undefined ? {} : { id }),
            );

            return settled();
          };

          await leave("item", "1");

          await expect(leave("users")).resolves.toBe("users");

          await leave("item", "2");
          await leave("home");

          expect(ran).toStrictEqual(["1", "2"]);
        },
      );

      it.each([
        { read: "injectRoute()", Page: SavesByRoute },
        { read: "injectRouteNode()", Page: SavesByNode },
      ])(
        "does so when a second navigation comes ahead of the turn of the view, read from $read",
        async ({ Page }) => {
          const { settled, go } = await open(Host, Page);

          await go("item", "1");
          fromAConstructor(() => {
            void router.navigate("users");
          });
          await router.navigate("home");

          await expect(settled()).resolves.toBe("home");
          expect(ran).toStrictEqual(["1"]);
        },
      );
    });
  });

  // A render of the application's own, or the one of the view transitions, comes
  // ahead of the turn of the view.
  describe("rendered on its way out", () => {
    const signedIn = signal(false);

    @Component({ selector: "review-form", template: "" })
    class ReviewForm implements OnDestroy {
      constructor() {
        const { routeState } = injectRoute();
        const nodes = ["", "item", "users"].map((name) =>
          injectRouteNode(name),
        );

        effect(() => {
          ran.push({
            route: routeState().route.path,
            nodes: nodes.map((node) => node.routeState().route?.path),
          });
        });
      }

      ngOnDestroy(): void {
        ran.push("the form goes");
      }
    }

    const FORM = {
      route: "/items/1",
      nodes: ["/items/1", "/items/1", undefined],
    };

    const PAGE_WITH_A_FORM = `
      item
      @if (signedIn()) {
        <review-form />
      }
    `;

    @Component({
      selector: "some-page",
      imports: [ReviewForm],
      template: PAGE_WITH_A_FORM,
    })
    class ReadingPage {
      protected readonly signedIn = signedIn;

      constructor() {
        const { routeState } = injectRoute();

        effect(() => {
          ran.push(routeState().route.path);
        });
      }
    }

    // The form is the first to read the route.
    @Component({
      selector: "some-page",
      imports: [ReviewForm],
      template: PAGE_WITH_A_FORM,
    })
    class PlainPage {
      protected readonly signedIn = signedIn;
    }

    // A route signal of the application's own, and a page that reads it.
    const current = signal<State | undefined>(undefined);

    @Component({ selector: "some-page", template: "item" })
    class ReadsAnotherSignal {
      constructor() {
        effect(() => {
          ran.push(current()?.params.id);
        });
      }
    }

    const withTransitions = (): void => {
      document.startViewTransition = ((update: () => Promise<void>) => {
        const updated = Promise.resolve().then(update);

        return {
          finished: updated,
          ready: updated,
          updateCallbackDone: updated,
          skipTransition: () => {},
        };
      }) as unknown as Document["startViewTransition"];
    };

    // The view transitions render the application behind the listeners of the
    // adapter's, so the page is out of the render by then.
    it.each([
      {
        page: "a page that reads the route",
        Page: ReadingPage,
        render: "the view transitions",
        transitions: true,
        runs: ["/items/1"],
      },
      {
        page: "a page that reads the route",
        Page: ReadingPage,
        render: "a listener of the application's own",
        transitions: false,
        runs: ["/items/1", FORM, "the form goes"],
      },
      {
        page: "a page that reads nothing",
        Page: PlainPage,
        render: "a listener of the application's own",
        transitions: false,
        runs: [FORM, "the form goes"],
      },
    ])(
      "a part that $page opens then is for its own route, rendered by $render",
      async ({ Page, transitions, runs }) => {
        withTransitions();
        signedIn.set(false);

        const { go } = await open(PagesAlone, Page, {
          viewTransitions: transitions,
          listen: (source) => {
            // The page asks the visitor to sign in, and the guard of the users does.
            source.subscribeLeave(({ nextRoute }) => {
              signedIn.set(nextRoute.name === "users");
            });

            if (!transitions) {
              source.subscribe(() => {
                TestBed.inject(ApplicationRef).tick();
              });
            }
          },
        });

        await go("item", "1");

        await expect(go("users")).resolves.toBe("users");
        expect(ran).toStrictEqual(runs);
      },
    );

    it("its effect on a route signal of the application's own does not run for the next page", async () => {
      withTransitions();
      current.set(undefined);

      const { go } = await open(PagesAlone, ReadsAnotherSignal, {
        viewTransitions: true,
        listen: (source) => {
          source.subscribe(({ route }) => {
            current.set(route);
          });
        },
      });

      await go("item", "1");
      await go("users");
      await go("item", "2");
      await go("home");

      expect(ran).toStrictEqual(["1", "2"]);
    });

    // The service is the first to hear of a navigation, and the layout the first
    // to read the route.
    it("its effect on a service that renders the application does not run for the next page", async () => {
      @Injectable({ providedIn: "root" })
      class CurrentItem {
        readonly id = computed(() => this.node.routeState().route?.params.id);

        private readonly node = injectRouteNode("item");

        constructor() {
          const appRef = inject(ApplicationRef);

          inject(DestroyRef).onDestroy(
            router.subscribe(() => {
              appRef.tick();
            }),
          );
        }
      }

      @Component({ selector: "some-page", template: "item" })
      class ReadsTheService {
        constructor() {
          const item = inject(CurrentItem);

          effect(() => {
            ran.push(item.id());
          });
        }
      }

      @Component({ imports: [...VIEW, AnyPage], template: PAGES })
      class LayoutWithTheService {
        protected readonly item = inject(CurrentItem);
        protected readonly route = injectRoute();
      }

      const { go } = await open(LayoutWithTheService, ReadsTheService);

      await go("item", "1");
      await go("users");
      await go("item", "2");
      await go("home");

      expect(ran).toStrictEqual(["1", "2"]);
    });

    const renderAhead = (source: Router): void => {
      source.subscribe(() => {
        TestBed.inject(ApplicationRef).tick();
      });
    };

    it("a page that is due is not opened once the router has gone on", async () => {
      @Component({ selector: "some-page", template: "item" })
      class CountedPage {
        constructor() {
          ran.push(injectRoute().routeState().route.name);
        }
      }

      const { settled } = await open(PagesAlone, CountedPage, {
        listen: renderAhead,
      });

      void router.navigate("item", { id: "1" });
      void router.navigate("users");

      await expect(settled()).resolves.toBe("users");
      expect(ran).toStrictEqual([]);
    });

    it("a page that the application opens then reads its own route", async () => {
      const section = signal("home");

      @Component({ selector: "some-page", template: "item {{ id }}" })
      class ReadsAsItOpens {
        protected readonly id = injectRoute().routeState().route.params.id;
      }

      @Component({
        imports: [AnyPage, NavBar],
        template: `
          <nav-bar />
          @if (section() === "item") {
            <some-page />
          }
        `,
      })
      class LayoutWithASection {
        protected readonly section = section;
      }

      const { go } = await open(LayoutWithASection, ReadsAsItOpens, {
        listen: (source) => {
          source.subscribe(({ route }) => {
            section.set(route.name);
          });
          renderAhead(source);
        },
      });

      await expect(go("item", "1")).resolves.toBe("item 1");
    });
  });

  // The listeners of a source that the application has connected hear of a
  // navigation ahead of the first one of the adapter's.
  it("runs and saves for its own id only on a node the application listens to", async () => {
    @Component({ selector: "some-page", template: "item" })
    class NodePage implements OnDestroy {
      private readonly node = injectRouteNode("item");

      constructor() {
        effect(() => {
          ran.push(this.node.routeState().route?.params.id);
        });
      }

      ngOnDestroy(): void {
        ran.push(["saves", this.node.routeState().route?.params.id]);
      }
    }

    const { go } = await open(PagesAlone, NodePage, {
      listen: (source) => {
        createRouteNodeSource(source, "item").subscribe(() => {});
      },
    });

    await go("item", "1");
    await go("users");
    await go("item", "2");
    await go("home");

    expect(ran).toStrictEqual(["1", ["saves", "1"], "2", ["saves", "2"]]);
  });

  describe("what the application keeps after it", () => {
    let kept: ComponentRef<unknown> | undefined;
    let openPanel: () => void;

    const text = (): string =>
      (kept?.location.nativeElement as HTMLElement).textContent
        .replaceAll(/\s+/g, " ")
        .trim();

    afterEach(() => {
      kept?.destroy();
      kept = undefined;
    });

    // Opens a component over the application, with the injector of the page.
    const opens = (Panel: Type<unknown>): Type<unknown> => {
      @Component({ selector: "some-page", template: "item" })
      class PageWithAPanel {
        constructor() {
          const appRef = inject(ApplicationRef);
          const environmentInjector = inject(EnvironmentInjector);
          const elementInjector = inject(Injector);

          openPanel = () => {
            kept = createComponent(Panel, {
              environmentInjector,
              elementInjector,
            });
            appRef.attachView(kept.hostView);
          };
        }
      }

      return PageWithAPanel;
    };

    @Component({
      selector: "help-panel",
      imports: VIEW,
      template: `
        {{ route.routeState().route.name }}:
        <route-view>
          <ng-template routeMatch="home">help on home</ng-template>
          <ng-template routeMatch="item">help on an item</ng-template>
          <ng-template routeMatch="users">help on users</ng-template>
        </route-view>
      `,
    })
    class HelpPanel {
      protected readonly route = injectRoute();
    }

    it.each([
      { place: "in a view", Host: PagesAlone },
      { place: "in a view of another page", Host: PagesInAPage },
      { place: "in a view beside another", Host: PagesBesideAView },
    ])(
      "a panel that a page $place opened shows the help on each next page",
      async ({ Host }) => {
        const { settled, go } = await open(Host, opens(HelpPanel));

        await go("item", "1");
        openPanel();
        await settled();

        const helps = [text()];

        for (const [name, id] of [
          ["users"],
          ["home"],
          ["item", "2"],
        ] as const) {
          await go(name, id);
          helps.push(text());
        }

        expect(helps).toStrictEqual([
          "item: help on an item",
          "users: help on users",
          "home: help on home",
          "item: help on an item",
        ]);
      },
    );

    it("a panel is rendered in the task of each navigation once the page is gone", async () => {
      const { settled, go } = await open(PagesAlone, opens(HelpPanel));

      await go("item", "1");
      openPanel();
      await settled();
      await go("users");
      await router.navigate("home");

      expect(text()).toBe("home: help on home");
    });

    it("a dialog closes by itself once its item is left", async () => {
      @Component({ selector: "item-dialog", template: "dialog" })
      class ItemDialog {
        constructor() {
          const node = injectRouteNode("item");

          effect(() => {
            if (!node.routeState().route) {
              ran.push("closed");
            }
          });
        }
      }

      const { settled, go } = await open(PagesAlone, opens(ItemDialog));

      await go("item", "1");
      openPanel();
      await settled();

      expect(ran).toStrictEqual([]);

      await go("home");

      expect(ran).toStrictEqual(["closed"]);
    });

    it("a template it gave to the toolbar of the layout is for its own id", async () => {
      const tools = signal<TemplateRef<unknown> | null>(null);

      @Component({ selector: "item-code", template: "{{ code() }}" })
      class ItemCode {
        private readonly route = injectRoute<{ id: string }>();

        protected code(): string {
          const { id } = this.route.routeState().route.params;

          ran.push(id);

          return `00${id}`;
        }
      }

      @Component({
        selector: "some-page",
        imports: [ItemCode],
        template: `
          item
          <ng-template #ownTools>tools of <item-code />,</ng-template>
        `,
      })
      class PageWithTools implements OnInit, OnDestroy {
        private readonly ownTools =
          viewChild.required<TemplateRef<unknown>>("ownTools");

        ngOnInit(): void {
          queueMicrotask(() => {
            tools.set(this.ownTools());
          });
        }

        ngOnDestroy(): void {
          tools.set(null);
        }
      }

      @Component({
        imports: [...VIEW, AnyPage, NavBar, NgTemplateOutlet],
        template: `
          <ng-container [ngTemplateOutlet]="tools()" />
          <nav-bar />
          ${PAGES}
        `,
      })
      class Layout {
        protected readonly tools = tools;
      }

      const { go } = await open(Layout, PageWithTools);

      expect([
        await go("item", "1"),
        await go("users"),
        await go("item", "2"),
      ]).toStrictEqual(["tools of 001, item", "users", "tools of 002, item"]);
      expect(new Set(ran)).toStrictEqual(new Set(["1", "2"]));
    });
  });

  // The request of a page outlives it, and so does the question whether its
  // record is still on the screen.
  describe("an answer that comes after it", () => {
    let answer: () => void;

    const asks = (injectId: () => () => unknown): Type<object> => {
      @Component({ selector: "some-page", template: "item" })
      class AskingPage {
        constructor() {
          const router = injectRouter();
          const readId = injectId();
          const id = readId();

          answer = () => {
            if (readId() === id) {
              router.navigateToNotFound();
            }
          };
        }
      }

      return AskingPage;
    };

    const READS = [
      {
        read: "injectRoute()",
        Page: asks(() => {
          const { routeState } = injectRoute();

          return () => routeState().route.params.id;
        }),
      },
      {
        read: "injectRouteNode()",
        Page: asks(() => {
          const { routeState } = injectRouteNode("item");

          return () => routeState().route?.params.id;
        }),
      },
    ];

    it.each([
      ...READS.map((row) => ({
        ...row,
        place: "in a view",
        Host: PagesUnderANavBar,
      })),
      ...READS.map((row) => ({
        ...row,
        place: "in a view of another page",
        Host: PagesInAPage,
      })),
    ])(
      "$place, finds the route shown now, read from $read",
      async ({ Host, Page }) => {
        const { settled, go } = await open(Host, Page);

        await go("item", "9");
        await go("users");
        answer();

        await expect(settled()).resolves.toBe("users");

        await go("item", "9");
        answer();

        await expect(settled()).resolves.toBe("not found");
      },
    );

    // The view that has shown the page had nothing for the route after it, and is
    // yet to open the page of this one.
    it("finds the route that a link has just opened, read from injectRoute()", async () => {
      const { settled, go } = await open(PagesBesideAView, READS[0].Page);

      await go("item", "9");
      await go("users");

      void router.navigate("item", { id: "9" });
      answer();
      await settled();

      expect(router.getState()?.name).toBe(UNKNOWN_ROUTE);
    });

    // An interceptor of `HttpClient` runs in an injection context: it sends the
    // visitor to sign in, and refuses the request in the same task.
    const sendAway = (): void => {
      TestBed.runInInjectionContext(() => {
        void router.navigate("users");
      });
      answer();
    };

    it.each(READS)(
      "finds it from the one that sends the visitor away, read from $read",
      async ({ Page }) => {
        const { settled, go } = await open(PagesAlone, Page);

        await go("item", "9");
        sendAway();

        await expect(settled()).resolves.toBe("users");
      },
    );

    // The request is made in an effect, which Angular runs in the middle of a
    // pass over the page. The rest of that pass is not for the next route.
    describe.each([
      { place: "in a view", Host: PagesAlone },
      { place: "in a view under a nav bar", Host: PagesUnderANavBar },
      { place: "in a view of another page", Host: PagesInAPage },
    ])("$place, to a request of its own effect", ({ Host }) => {
      const isExpired = signal(false);

      it.each(
        READS.flatMap((row) => [
          { ...row, order: "ahead of", isFirst: true },
          { ...row, order: "behind", isFirst: false },
        ]),
      )(
        "$order its check of the record, read from $read",
        async ({ Page, isFirst }) => {
          @Component({ selector: "some-page", template: "item {{ id() }}" })
          class RequestingPage extends Page {
            protected readonly id = computed(
              () => this.route.routeState().route.params.id,
            );

            private readonly route = injectRoute();
            private readonly router = injectRouter();

            constructor() {
              super();

              const request = (): void => {
                if (isExpired()) {
                  untracked(sendAway);
                }
              };

              const check = (): void => {
                ran.push(this.id());

                if (!this.id()) {
                  this.router.navigateToNotFound();
                }
              };

              for (const run of isFirst ? [request, check] : [check, request]) {
                effect(run);
              }
            }
          }

          isExpired.set(false);

          const { settled, go } = await open(Host, RequestingPage);

          await go("item", "1");
          isExpired.set(true);

          await expect(settled()).resolves.toBe("users");
          expect(new Set(ran)).toStrictEqual(new Set(["1"]));

          // The next page expires as it opens, by a link.
          await expect(go("item", "2")).resolves.toBe("users");
          expect(ran).not.toContain(undefined);
        },
      );
    });

    // The page gives its request up, and the `catch` has its turn right behind
    // the navigation.
    describe.each([
      { place: "in a view", Host: PagesAlone },
      { place: "in a view under a nav bar", Host: PagesUnderANavBar },
      { place: "in a view of another page", Host: PagesInAPage },
      { place: "in a block of the layout", Host: PagesInABlockOfTheLayout },
    ])("$place, finds it for a request it gives up", ({ Host }) => {
      const loads = (AskingPage: Type<object>): Type<unknown> => {
        @Component({
          selector: "some-page",
          template: `item<button (click)="cancel()"></button>`,
        })
        class LoadingPage extends AskingPage implements OnDestroy {
          private readonly request = new AbortController();

          constructor() {
            super();
            this.request.signal.addEventListener("abort", () => {
              queueMicrotask(answer);
            });
          }

          ngOnDestroy(): void {
            this.request.abort();
          }

          protected cancel(): void {
            this.request.abort();
            void router.navigate("home");
          }
        }

        return LoadingPage;
      };

      it.each(READS)("as it goes, read from $read", async ({ Page }) => {
        const { go } = await open(Host, loads(Page));

        await go("item", "9");

        await expect(go("users")).resolves.toBe("users");
      });

      it.each(READS)("at its button, read from $read", async ({ Page }) => {
        const { settled, go, click } = await open(Host, loads(Page));

        await go("item", "9");
        click("button");

        await expect(settled()).resolves.toBe("home");
      });
    });
  });

  it.each([
    { place: "in a view", Host: PagesAlone },
    { place: "in a view of another page", Host: PagesInAPage },
  ])(
    "$place, goes on when the router is back on it ahead of the view's turn",
    async ({ Host }) => {
      const clicks = signal(0);

      @Component({ selector: "some-page", template: "{{ clicks() }} clicks" })
      class ClickedPage {
        protected readonly clicks = clicks;

        constructor() {
          const { routeState } = injectRoute();

          ran.push("made");
          effect(() => {
            ran.push(routeState().route.params.id);
          });
        }
      }

      const { settled, go } = await open(Host, ClickedPage);

      await expect(go("item", "1")).resolves.toBe("0 clicks");

      fromAConstructor(() => {
        void router.navigate("users");
        void router.navigate("item", { id: "2" });
      });
      await settled();
      clicks.set(1);

      await expect(settled()).resolves.toBe("1 clicks");
      await expect(go("users")).resolves.toBe("users");
      expect(ran).toStrictEqual(["made", "1", "2"]);
    },
  );

  // Angular is in the middle of the pass that shows the next pages when one of
  // them sends the visitor back.
  it("goes on when a page beside it sends the visitor back, and runs for its own id only", async () => {
    @Component({ selector: "users-page", template: "users" })
    class UsersPage {
      constructor() {
        effect(() => {
          void router.navigate("item", { id: "1" });
        });
      }
    }

    @Component({ selector: "some-page", template: "item {{ id() }}" })
    class ItemPage implements OnDestroy {
      protected readonly id = computed(
        () => this.route.routeState().route.params.id,
      );

      private readonly route = injectRoute();

      constructor() {
        effect(() => {
          ran.push(this.id());
        });
      }

      ngOnDestroy(): void {
        ran.push("gone");
      }
    }

    @Component({
      imports: [...VIEW, UsersPage, AnyPage],
      template: `
        <route-view>
          <ng-template routeMatch="users"><users-page /></ng-template>
        </route-view>
        <route-view>
          <ng-template routeMatch="item"><some-page /></ng-template>
          <ng-template routeMatch="users">about the users</ng-template>
        </route-view>
      `,
    })
    class UsersAboveTheItem {}

    const { settled, go } = await open(UsersAboveTheItem, ItemPage);

    await go("item", "1");
    fromAConstructor(() => {
      void router.navigate("users");
    });

    await expect(settled()).resolves.toBe("item 1");
    expect(ran).toStrictEqual(["1"]);
  });

  // The page of the main view takes the page beside it away as it opens, and
  // sends the visitor back.
  it("is made again when the router is back on it from a page beside it", async () => {
    const sendBack = (): void => {
      void router.navigate("item", { id: "2" });
    };

    @Component({ selector: "users-page", template: "users" })
    class UsersPage {
      constructor() {
        sendBack();
      }
    }

    @Component({ selector: "some-page", template: "about {{ id() }}" })
    class AboutItem {
      protected readonly id = computed(
        () => this.route.routeState().route.params.id,
      );

      private readonly route = injectRoute();
    }

    @Component({
      imports: [...VIEW, UsersPage, AboutItem],
      template: `
        <route-view>
          <ng-template routeMatch="item">item, </ng-template>
          <ng-template routeMatch="users"><users-page /></ng-template>
        </route-view>
        <route-view>
          <ng-template routeMatch="item"><some-page /></ng-template>
          <ng-template routeMatch="users">about the users</ng-template>
        </route-view>
      `,
    })
    class TwoViews {}

    const { go } = await open(TwoViews, AboutItem);

    await expect(go("item", "1")).resolves.toBe("item, about 1");
    await expect(go("users")).resolves.toBe("item, about 2");
  });

  it("is not the page of a component that the application gives another route", async () => {
    @Component({ selector: "item-card", template: "item {{ id() }}" })
    class ItemCard {
      protected readonly id = computed(
        () => this.route.routeState().route.params.id,
      );

      private readonly route = injectRoute();
    }

    @Component({
      selector: "other-card",
      imports: [ItemCard],
      template: "<item-card />",
      providers: [
        {
          provide: ROUTE,
          useFactory: (): RouteSignals => ({
            navigator: inject(NAVIGATOR),
            routeState: signal({
              route: { ...router.getState()!, params: { id: "7" } },
              previousRoute: undefined,
            }),
          }),
        },
      ],
    })
    class OtherCard {}

    @Component({
      selector: "some-page",
      imports: [ItemCard, OtherCard],
      template: "<item-card /> against <other-card />",
    })
    class ComparePage {}

    const { go } = await open(PagesAlone, ComparePage);

    await expect(go("item", "1")).resolves.toBe("item 1 against item 7");
    await expect(go("item", "2")).resolves.toBe("item 2 against item 7");
  });

  it("is not the page of a widget that has a router of its own", async () => {
    const steps = createRouter([
      { name: "first", path: "/" },
      { name: "second", path: "/second" },
    ]);

    await steps.start("/");

    @Component({
      selector: "step-list",
      imports: VIEW,
      template: `
        {{ route.routeState().route.name }}
        {{ node.routeState().route?.name }}
        <route-view>
          <ng-template routeMatch="first">one</ng-template>
          <ng-template routeMatch="second">two</ng-template>
        </route-view>
      `,
    })
    class StepList {
      protected readonly route = injectRoute();
      protected readonly node = injectRouteNode("second");
    }

    @Component({
      selector: "some-page",
      imports: [NgComponentOutlet],
      template: `
        <ng-container
          [ngComponentOutlet]="StepList"
          [ngComponentOutletEnvironmentInjector]="injector"
        />
      `,
    })
    class WizardPage {
      protected readonly StepList = StepList;

      protected readonly injector = createEnvironmentInjector(
        [provideRealRouter(steps)],
        inject(EnvironmentInjector),
      );
    }

    const { settled, go } = await open(PagesUnderANavBar, WizardPage);

    await expect(go("item", "1")).resolves.toBe("first one");

    await steps.navigate("second");

    await expect(settled()).resolves.toBe("second second two");

    steps.stop();
  });

  // The application gives the component one token, the router itself.
  it("is not the page of a component that has a router of its own", async () => {
    const steps = createRouter([
      { name: "first", path: "/" },
      { name: "second", path: "/second" },
    ]);

    await steps.start("/");

    @Component({
      selector: "some-page",
      template: "{{ node.routeState().route?.name }}",
      providers: [{ provide: ROUTER, useValue: steps }],
    })
    class StepPage implements OnDestroy {
      protected readonly node = injectRouteNode("");

      ngOnDestroy(): void {
        ran.push(this.node.routeState().route?.name);
      }
    }

    const { screen, go } = await open(PagesUnderANavBar, StepPage);

    await expect(go("item", "1")).resolves.toBe("first");

    await steps.navigate("second");

    expect(screen()).toBe("second");

    await go("users");

    expect(ran).toStrictEqual(["second"]);

    steps.stop();
  });
});
