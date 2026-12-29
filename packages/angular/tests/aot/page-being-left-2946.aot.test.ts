/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test components keep their code in the constructor, and the hosts have none */
import { NgComponentOutlet } from "@angular/common";
import {
  ApplicationRef,
  Component,
  computed,
  createComponent,
  createEnvironmentInjector,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  EnvironmentInjector,
  ErrorHandler,
  inject,
  Input,
  input,
  type OnDestroy,
  type OnInit,
  provideZonelessChangeDetection,
  signal,
  TemplateRef,
  type Type,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouteView } from "../../src/components/RouteView";
import { RouteMatch } from "../../src/directives/RouteMatch";
import { RouteNotFound } from "../../src/directives/RouteNotFound";
import { RouteSelf } from "../../src/directives/RouteSelf";
import { injectRoute } from "../../src/functions/injectRoute";
import { injectRouteEnter } from "../../src/functions/injectRouteEnter";
import { injectRouteNode } from "../../src/functions/injectRouteNode";
import { injectRouter } from "../../src/functions/injectRouter";
import { provideRealRouter } from "../../src/providers";
import { ROUTER } from "../../src/tokens";

import type { Params, Router } from "@real-router/core";

// Between the announcement of a navigation and the change of the page a view
// shows, the page is being left (#2946). These cells hold what becomes of it:
// when it stays, when it goes, and what else is on the screen meanwhile.

const VIEW = [RouteView, RouteMatch, RouteSelf, RouteNotFound];

const clicks = signal(0);

// The pages made and destroyed, and what their effects ran for.
let made: string[];
let gone: string[];
let ran: unknown[];

/** A component that counts itself. */
abstract class Counted implements OnDestroy {
  constructor(private readonly label: string) {
    made.push(label);
  }

  ngOnDestroy(): void {
    gone.push(this.label);
  }
}

type Way = "constructor" | "ngOnInit" | "effect" | "injectRouteEnter";

/** A page that sends the visitor on as it opens. */
abstract class Sender implements OnInit {
  constructor(
    private readonly way: Way,
    private readonly send: () => void,
  ) {
    switch (way) {
      case "constructor": {
        send();

        break;
      }
      case "effect": {
        effect(send);

        break;
      }
      case "injectRouteEnter": {
        injectRouteEnter(send);

        break;
      }
      // No default
    }
  }

  ngOnInit(): void {
    if (this.way === "ngOnInit") {
      this.send();
    }
  }
}

/** What Angular's `ErrorHandler` gets in the cell. */
function handleErrors(): string[] {
  const handled: string[] = [];

  TestBed.configureTestingModule({
    providers: [
      {
        provide: ErrorHandler,
        useValue: {
          handleError: (error: Error) => handled.push(error.message),
        },
      },
    ],
  });

  return handled;
}

/**
 * What is thrown in a microtask of its own in the cell, for the host to hear.
 * The runner would take it for a failure, as that of an application does.
 */
function catchRethrown(): string[] {
  const rethrown: string[] = [];

  vi.spyOn(globalThis, "queueMicrotask").mockImplementation(
    (callback: VoidFunction) => {
      void Promise.resolve().then(() => {
        try {
          callback();
        } catch (error) {
          rethrown.push((error as Error).message);
        }
      });
    },
  );

  return rethrown;
}

describe("a page being left (#2946)", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
    vi.restoreAllMocks();
  });

  async function start(url: string): Promise<void> {
    made = [];
    gone = [];
    ran = [];
    router = createRouter([
      { name: "home", path: "/" },
      { name: "login", path: "/login" },
      {
        name: "users",
        path: "/users",
        children: [
          { name: "item", path: "/:id" },
          {
            name: "orders",
            path: "/:id/orders",
            children: [{ name: "item", path: "/:order" }],
          },
        ],
      },
      {
        name: "orders",
        path: "/orders",
        children: [{ name: "item", path: "/:id" }],
      },
    ]);

    let announced = 0;

    // Pages that send the visitor to each other without end would hang the
    // cell: on a stopped router the next call is refused.
    router.subscribe(() => {
      announced += 1;

      if (announced === 3000) {
        router.stop();
      }
    });
    await router.start(url);
  }

  // Core throws its refusal of a navigation made inside an announcement, and
  // rejects the promise of any other: the cells look at the screen.
  const attempt = async (name: string, params: Params): Promise<void> => {
    try {
      await router.navigate(name, params);
    } catch {
      // The page stays.
    }
  };

  const navigate = (name: string, params: Params = {}): void => {
    void attempt(name, params);
  };

  async function open(Host: Type<unknown>, url: string) {
    await start(url);
    TestBed.configureTestingModule({ providers: [provideRealRouter(router)] });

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

    return { screen, settled, go };
  }

  it("finds its route on the nodes above its own as it goes, and none on a node of a like name", async () => {
    @Component({ selector: "draft-page", template: "draft" })
    class DraftPage implements OnDestroy {
      private readonly nodes = ["users", "user"].map((name) =>
        injectRouteNode(name),
      );

      ngOnDestroy(): void {
        ran = this.nodes.map(({ routeState }) => routeState().route?.params.id);
      }
    }

    @Component({
      imports: [...VIEW, DraftPage],
      template: `
        <route-view>
          <ng-template routeMatch="home">home</ng-template>
          <ng-template routeMatch="users"><draft-page /></ng-template>
        </route-view>
      `,
    })
    class OneView {}

    const { go } = await open(OneView, "/users/1");

    await expect(go("home")).resolves.toBe("home");
    expect(ran).toStrictEqual(["1", undefined]);
  });

  // One page for the items of every section: the view follows the section, and
  // the marker it shows is the same.
  describe("in a view whose [routeNode] follows the route", () => {
    @Component({
      selector: "item-page",
      imports: VIEW,
      template: `
        {{ root.routeState().route?.name }}
        {{ route.routeState().route.params.id }}, {{ clicks() }} clicks
        <route-view>
          <ng-template routeMatch="users">by a user</ng-template>
          <ng-template routeMatch="orders">in an order</ng-template>
        </route-view>
      `,
    })
    class ItemPage extends Counted {
      protected readonly route = injectRoute();
      protected readonly root = injectRouteNode("");
      protected readonly clicks = clicks;

      constructor() {
        super("item");
      }
    }

    const SECTION = `
      <route-view [routeNode]="section()">
        <ng-template routeMatch="item"><item-page /></ng-template>
      </route-view>
    `;

    const HELP = `
      <route-view>
        <ng-template routeMatch="users">| help on users |</ng-template>
        <ng-template routeMatch="orders">| help on orders |</ng-template>
      </route-view>
    `;

    abstract class Sections {
      protected readonly section = computed(
        () => this.route.routeState().route.name.split(".", 1)[0],
      );

      private readonly route = injectRoute();
    }

    @Component({ imports: [...VIEW, ItemPage], template: SECTION })
    class SectionView extends Sections {}

    @Component({ imports: [...VIEW, ItemPage], template: SECTION + HELP })
    class SectionViewAboveAnother extends Sections {}

    @Component({ imports: [...VIEW, ItemPage], template: HELP + SECTION })
    class SectionViewBelowAnother extends Sections {}

    @Component({
      selector: "section-panel",
      imports: [...VIEW, ItemPage],
      template: SECTION,
    })
    class SectionPanel extends Sections {}

    @Component({
      selector: "section-panel",
      imports: [...VIEW, ItemPage],
      template: `
        <route-view [routeNode]="section()">
          <ng-template routeSelf><item-page /></ng-template>
        </route-view>
      `,
    })
    class IndexPanel extends Sections {}

    @Component({ selector: "section-panel", template: "" })
    class AnyPanel {}

    const isOpen = signal(false);

    @Component({
      imports: [...VIEW, AnyPanel],
      template: `
        ${HELP}
        @if (isOpen()) {
          <section-panel />
        }
      `,
    })
    class HelpAndAPanel {
      protected readonly isOpen = isOpen;
    }

    it("stays, with its state, and shows the route it is kept for", async () => {
      clicks.set(0);

      const { settled, go } = await open(SectionView, "/users/1");

      await expect(settled()).resolves.toBe("users.item 1, 0 clicks by a user");
      await expect(go("orders.item", "2")).resolves.toBe(
        "orders.item 2, 0 clicks in an order",
      );

      clicks.set(1);

      await expect(settled()).resolves.toBe(
        "orders.item 2, 1 clicks in an order",
      );
      expect(made).toStrictEqual(["item"]);
      expect(gone).toStrictEqual([]);
    });

    // The layout reads the root node first, so the page hears of it ahead of the
    // change of the section.
    it("stays, and a node it has heard of as a page being left follows as well", async () => {
      @Component({
        selector: "item-page",
        template: "on {{ root.routeState().route?.name }}",
      })
      class RootPage {
        protected readonly root = injectRouteNode("");
      }

      @Component({ imports: [...VIEW, RootPage], template: SECTION })
      class SectionViewUnderTheRoot {
        protected readonly root = injectRouteNode("");

        protected readonly section = computed(
          () => this.route.routeState().route.name.split(".", 1)[0],
        );

        private readonly route = injectRoute();
      }

      const { settled, go } = await open(SectionViewUnderTheRoot, "/users/1");

      await expect(settled()).resolves.toBe("on users.item");
      await expect(go("orders.item", "2")).resolves.toBe("on orders.item");
    });

    it.each([
      {
        place: "above another",
        Host: SectionViewAboveAnother,
        screens: [
          "users.item 1, 0 clicks by a user| help on users |",
          "orders.item 2, 0 clicks in an order| help on orders |",
        ],
      },
      {
        place: "below another",
        Host: SectionViewBelowAnother,
        screens: [
          "| help on users | users.item 1, 0 clicks by a user",
          "| help on orders | orders.item 2, 0 clicks in an order",
        ],
      },
    ])("is on the screen in a view $place", async ({ Host, screens }) => {
      clicks.set(0);

      const { settled, go } = await open(Host, "/users/1");

      expect([await settled(), await go("orders.item", "2")]).toStrictEqual(
        screens,
      );
    });

    // The panel opens after the view of the help, and hears a navigation behind
    // it: that view shows its next page before the section is known.
    it.each([
      {
        of: "both sections have a page of its name",
        Panel: SectionPanel,
        at: "/users/1",
        to: "orders.item",
        id: "2",
        screens: [
          "| help on users | users.item 1, 0 clicks by a user",
          "| help on orders | orders.item 2, 0 clicks in an order",
        ],
      },
      {
        of: "it is the page of the section itself",
        Panel: IndexPanel,
        at: "/users",
        to: "orders",
        id: undefined,
        screens: [
          "| help on users | users , 0 clicks by a user",
          "| help on orders | orders , 0 clicks in an order",
        ],
      },
    ])(
      "stays when another view shows its next page first: $of",
      async ({ Panel, at, to, id, screens }) => {
        clicks.set(0);
        isOpen.set(false);
        TestBed.overrideComponent(HelpAndAPanel, {
          remove: { imports: [AnyPanel] },
          add: { imports: [Panel] },
        });

        const { settled, go } = await open(HelpAndAPanel, at);

        await expect(settled()).resolves.toBe("| help on users |");

        isOpen.set(true);

        expect([await settled(), await go(to, id)]).toStrictEqual(screens);
        expect([made, gone]).toStrictEqual([["item"], []]);
      },
    );

    // The node it was shown on has another page for the next route.
    it("stays when its former node has a marker for the route as well", async () => {
      @Component({
        imports: [...VIEW, ItemPage],
        template: `
          ${HELP}
          <route-view [routeNode]="parent()">
            <ng-template routeMatch="item"><item-page /></ng-template>
            <ng-template routeMatch="orders">the orders of a user</ng-template>
          </route-view>
        `,
      })
      class ParentView {
        protected readonly parent = computed(() =>
          this.route.routeState().route.name.split(".").slice(0, -1).join("."),
        );

        private readonly route = injectRoute();
      }

      const { settled } = await open(ParentView, "/users/1");

      await settled();
      await router.navigate("users.orders.item", { id: "1", order: "5" });

      await expect(settled()).resolves.toContain("users.orders.item 1");
      expect([made, gone]).toStrictEqual([["item"], []]);
    });

    // A site in two languages: the page sends the visitor on to the same page
    // in the language they speak.
    describe.each<{ way: Way }>([
      { way: "constructor" },
      { way: "ngOnInit" },
      { way: "effect" },
    ])("sends the visitor from its $way to another section", ({ way }) => {
      @Component({
        selector: "item-page",
        template: "{{ route.routeState().route.name }}",
      })
      class TranslatedPage extends Sender {
        protected readonly route = injectRoute();

        constructor() {
          super(way, () => {
            if (router.getState()?.name === "users.item") {
              navigate("orders.item", { id: "2" });
            }
          });
        }
      }

      @Component({ imports: [...VIEW, TranslatedPage], template: SECTION })
      class TranslatedSite extends Sections {}

      it("the page of that section is shown at the URL the application opens at", async () => {
        const { settled } = await open(TranslatedSite, "/users/1");

        await expect(settled()).resolves.toBe("orders.item");
      });

      it("the page of that section is shown to a link", async () => {
        const { go } = await open(TranslatedSite, "/login");

        await expect(go("users.item", "1")).resolves.toBe("orders.item");
        await expect(go("login")).resolves.toBe("");
      });
    });
  });

  // Core refuses a navigation while it announces another. The page of a link
  // opens behind the announcement, whatever is above it.
  describe("opened by a link", () => {
    describe.each<{ way: Way }>([
      { way: "constructor" },
      { way: "ngOnInit" },
      { way: "effect" },
      { way: "injectRouteEnter" },
    ])("sends the visitor on from its $way", ({ way }) => {
      const sendsTo = (name: string): Type<object> => {
        @Component({ selector: `${name}-sender`, template: "left behind" })
        class SendingPage extends Sender {
          constructor() {
            super(way, () => {
              navigate(name);
            });
          }
        }

        return SendingPage;
      };

      const ToOrders = sendsTo("orders");
      const ToLogin = sendsTo("login");

      @Component({
        imports: [...VIEW, NgComponentOutlet],
        template: `
          at {{ route.routeState().route.name }}:
          <route-view>
            <ng-template routeMatch="home">home</ng-template>
            <ng-template routeMatch="users">
              <ng-container [ngComponentOutlet]="ToOrders" />
            </ng-template>
            <ng-template routeMatch="orders">
              <ng-container [ngComponentOutlet]="ToLogin" />
            </ng-template>
            <ng-template routeMatch="login">login</ng-template>
          </route-view>
        `,
      })
      class OneView {
        protected readonly route = injectRoute();
        protected readonly ToOrders = ToOrders;
        protected readonly ToLogin = ToLogin;
      }

      @Component({
        imports: [...VIEW, NgComponentOutlet],
        template: `
          <route-view>
            <ng-template routeMatch="orders">
              <ng-container [ngComponentOutlet]="ToLogin" />
            </ng-template>
          </route-view>
          <route-view>
            <ng-template routeMatch="users">
              <ng-container [ngComponentOutlet]="ToOrders" />
            </ng-template>
            <ng-template routeMatch="login">login</ng-template>
          </route-view>
        `,
      })
      class TwoViews {
        protected readonly ToOrders = ToOrders;
        protected readonly ToLogin = ToLogin;
      }

      it.each([
        { views: "one view", Host: OneView, text: "at login: login" },
        { views: "two views", Host: TwoViews, text: "login" },
      ])(
        "in $views, and the page it opens sends them on again",
        async ({ Host, text }) => {
          const { screen, settled, go } = await open(Host, "/");

          // In the task of the click, so ahead of a view transition's picture.
          await router.navigate("users");

          expect(screen()).toMatch(/login$/);
          await expect(go("orders")).resolves.toBe(text);
          expect(router.getState()?.name).toBe("login");

          await go("home");

          await expect(settled()).resolves.not.toContain("left behind");
        },
      );

      it("to a page that sends them back: they come to rest, and the next link works", async () => {
        const ToUsers = sendsTo("users");

        clicks.set(0);

        @Component({
          imports: [...VIEW, NgComponentOutlet],
          template: `
            {{ clicks() }}
            <route-view>
              <ng-template routeMatch="home">home</ng-template>
              <ng-template routeMatch="users">
                <ng-container [ngComponentOutlet]="ToOrders" />
              </ng-template>
              <ng-template routeMatch="orders">
                <ng-container [ngComponentOutlet]="ToUsers" />
              </ng-template>
            </route-view>
          `,
        })
        class ThereAndBack {
          protected readonly clicks = clicks;
          protected readonly ToOrders = ToOrders;
          protected readonly ToUsers = ToUsers;
        }

        const rethrown = catchRethrown();
        const { settled, go } = await open(ThereAndBack, "/");
        const visited: string[] = [];

        router.subscribe(({ route }) => {
          visited.push(route.name);
        });

        await expect(go("users")).resolves.toBe("0");

        const { length } = visited;

        expect(length).toBeLessThan(40);
        expect(rethrown).toStrictEqual([
          expect.stringMatching(/sent the visitor on.*"(?:users|orders)"/),
        ]);

        // A change of the application's own does not start them again.
        clicks.set(1);

        await expect(settled()).resolves.toBe("1");
        expect(visited).toHaveLength(length);

        await expect(go("home")).resolves.toBe("1 home");

        await go("users");

        expect(visited).toHaveLength(2 * length + 1);
        await expect(go("home")).resolves.toBe("1 home");
      });
    });

    // Each step that is done sends the visitor to the next one: as many as may.
    it("sends the visitor through thirty pages in a row", async () => {
      @Component({ selector: "step-page", template: "step {{ step }}" })
      class StepPage {
        protected readonly step: number;

        constructor() {
          const { name, params } = injectRoute().routeState().route;

          this.step = Number(params.id);

          if (this.step <= 30) {
            navigate(name === "users.item" ? "orders.item" : "users.item", {
              id: String(this.step + 1),
            });
          }
        }
      }

      @Component({
        imports: [...VIEW, StepPage],
        template: `
          <route-view>
            <ng-template routeMatch="users"><step-page /></ng-template>
            <ng-template routeMatch="orders"><step-page /></ng-template>
          </route-view>
        `,
      })
      class Steps {}

      const { go } = await open(Steps, "/");

      await expect(go("users.item", "1")).resolves.toBe("step 31");
    });

    // The layout subscribes as it is created, ahead of the view in it.
    it("is there for a listener of the application that waits for a microtask", async () => {
      const found: string[] = [];

      @Component({
        imports: VIEW,
        template: `
          <route-view>
            <ng-template routeMatch="home">home</ng-template>
            <ng-template routeMatch="users">users</ng-template>
          </route-view>
        `,
      })
      class LayoutThatListens {
        constructor() {
          const { nativeElement } = inject<ElementRef<HTMLElement>>(ElementRef);

          inject(DestroyRef).onDestroy(
            injectRouter().subscribe(() => {
              queueMicrotask(() => {
                found.push(nativeElement.textContent.trim());
              });
            }),
          );
        }
      }

      const { go } = await open(LayoutThatListens, "/");

      await go("users");
      await go("home");

      expect(found).toStrictEqual(["users", "home"]);
    });
  });

  // `@if` creates the page in the change detection of the template around it,
  // a view creates it itself.
  describe("from its own constructor", () => {
    const isReady = signal(true);

    @Component({ selector: "sign-in-banner", template: "please sign in" })
    class SignInBanner extends Counted {
      constructor() {
        super("banner");
      }
    }

    @Component({ selector: "order-list", template: "" })
    class OrderList {
      constructor() {
        const { routeState } = injectRoute();
        const node = injectRouteNode("users.item");

        effect(() => {
          ran.push(
            `orders on ${node.routeState().route?.name} of ${routeState().route.name}`,
          );
        });
      }
    }

    // A page for the signed in, with a view of its own for the whole site.
    @Component({
      selector: "account-page",
      imports: [...VIEW, OrderList, SignInBanner],
      template: `
        account
        <order-list />
        <route-view>
          <ng-template routeMatch="login"><sign-in-banner /></ng-template>
        </route-view>
      `,
    })
    class AccountPage extends Counted {
      constructor() {
        super("account");

        const node = injectRouteNode("users.item");

        navigate("login");

        const { routeState } = injectRoute();

        effect(() => {
          ran.push(
            `${node.routeState().route?.name} of ${routeState().route.name}`,
          );
        });
      }
    }

    // The canonical address of `/users/007` is `/users/7`.
    @Component({
      selector: "account-page",
      template: "user {{ route.routeState().route.params.id }}",
    })
    class UserPage extends Counted {
      protected readonly route = injectRoute<{ id: string }>();

      constructor() {
        super("user");

        const { routeState } = this.route;
        const id = String(Number(routeState().route.params.id));

        if (id !== routeState().route.params.id) {
          navigate("users.item", { id });
        }

        effect(() => {
          ran.push(routeState().route.params.id);
        });
      }
    }

    @Component({ selector: "account-page", template: "" })
    class AnyPage {}

    const pages = (page: string): string => `
      <route-view>
        <ng-template routeMatch="users">${page}</ng-template>
        <ng-template routeMatch="login">login</ng-template>
        <ng-template routeMatch="home">home</ng-template>
      </route-view>
    `;

    @Component({
      imports: [...VIEW, AnyPage],
      template: pages("<account-page />"),
    })
    class DirectPage {}

    @Component({
      imports: [...VIEW, AnyPage],
      template: pages("@if (isReady()) { <account-page /> }"),
    })
    class PageInABlock {
      protected readonly isReady = isReady;
    }

    @Component({
      imports: [...VIEW, AnyPage],
      template: `
        ${pages("@if (isReady()) { <account-page /> }")}
        <route-view>
          <ng-template routeMatch="orders">orders</ng-template>
        </route-view>
      `,
    })
    class PageInABlockAboveAView {
      protected readonly isReady = isReady;
    }

    const use = (Host: Type<unknown>, Page: Type<unknown>): void => {
      TestBed.overrideComponent(Host, {
        remove: { imports: [AnyPage] },
        add: { imports: [Page] },
      });
    };

    // What Angular creates in change detection it runs there as well: the page
    // in the block runs for its own route.
    describe.each([
      { place: "in the template of the route", Host: DirectPage, runsFor: [] },
      {
        place: "in an @if of that template",
        Host: PageInABlock,
        runsFor: [
          "users.item of users.item",
          "orders on users.item of users.item",
        ],
      },
      {
        place: "in an @if above a view with nothing to show",
        Host: PageInABlockAboveAView,
        runsFor: [
          "users.item of users.item",
          "orders on users.item of users.item",
        ],
      },
    ])("$place", ({ Host, runsFor }) => {
      it("goes at once and leaves nothing behind", async () => {
        isReady.set(true);
        use(Host, AccountPage);

        const { settled, go } = await open(Host, "/users/1");

        await expect(settled()).resolves.toBe("login");
        await expect(go("home")).resolves.toBe("home");
        expect([made, gone, ran]).toStrictEqual([
          ["account"],
          ["account"],
          runsFor,
        ]);
      });

      it("stays when the view shows it for the new route too", async () => {
        isReady.set(true);
        use(Host, UserPage);

        const { settled } = await open(Host, "/users/007");

        await expect(settled()).resolves.toBe("user 7");
        expect([made, gone, ran]).toStrictEqual([["user"], [], ["7"]]);
      });
    });

    it("goes when the block that creates it opens later", async () => {
      isReady.set(false);
      use(PageInABlock, AccountPage);

      const { settled, go } = await open(PageInABlock, "/users/1");

      await expect(settled()).resolves.toBe("");

      // Each time, however many there have been.
      for (let visit = 1; visit <= 12; visit += 1) {
        isReady.set(true);

        await expect(settled()).resolves.toBe("login");
        expect([made.length, gone.length]).toStrictEqual([visit, visit]);

        isReady.set(false);

        await expect(go("users.item", "1")).resolves.toBe("");
      }
    });

    it("a reader outside the view follows, though the view has nothing to show", async () => {
      @Component({ selector: "nav-bar", template: "at {{ name() }}" })
      class NavBar {
        protected readonly name = computed(
          () => this.route.routeState().route.name,
        );

        private readonly route = injectRoute();
      }

      @Component({
        imports: [...VIEW, NavBar, AccountPage],
        template: `
          <nav-bar />
          <route-view>
            <ng-template routeMatch="users"><account-page /></ng-template>
          </route-view>
        `,
      })
      class ViewOfUsersOnly {}

      const { settled } = await open(ViewOfUsersOnly, "/users/1");

      await expect(settled()).resolves.toBe("at login");
    });

    // The hook has it rendered on each navigation, signals or not.
    it("a component that reads the router itself shows the page it sent the visitor to", async () => {
      @Component({ selector: "nav-bar", template: "{{ section() }}: " })
      class NavBar {
        constructor() {
          injectRoute();
        }

        protected section(): string | undefined {
          return ["users", "login"].find((name) => router.isActiveRoute(name));
        }
      }

      @Component({
        imports: [...VIEW, NavBar, AccountPage],
        template: `<nav-bar />${pages("<account-page />")}`,
      })
      class PageUnderTheNavBar {}

      const { settled, go } = await open(PageUnderTheNavBar, "/users/1");

      await expect(settled()).resolves.toBe("login: login");

      await go("home");

      await expect(go("users.item", "1")).resolves.toBe("login: login");
    });

    // A click handler may run in an injection context as well, and so may a
    // service it asks for.
    it("any other injection context: the page is on the screen as after any navigation", async () => {
      // Reads the router itself: the hook has it rendered.
      @Component({ selector: "path-bar", template: "{{ path() }}: " })
      class PathBar {
        constructor() {
          injectRoute();
        }

        protected path(): string | undefined {
          return router.getState()?.path;
        }
      }

      @Component({
        imports: [...VIEW, PathBar, UserPage],
        template: `<path-bar />${pages("<account-page />")}`,
      })
      class PageUnderItsPath {}

      const { screen } = await open(PageUnderItsPath, "/");
      const from = <T>(run: () => T): T => TestBed.runInInjectionContext(run);

      await from(() => router.navigate("users.item", { id: "1" }));

      expect(screen()).toBe("/users/1: user 1");

      await from(() => {
        void router.navigate("login");

        return router.navigate("users.item", { id: "2" });
      });

      expect(screen()).toBe("/users/2: user 2");

      await from(() => router.navigate("home"));

      expect(screen()).toBe("/: home");
      expect(gone).toHaveLength(made.length);
    });

    describe("by an input, which Angular sets while it creates the page", () => {
      // What a request of the page reads once it is answered.
      let answer: () => string;

      @Component({ selector: "send-to", template: "" })
      class SendTo {
        @Input({ required: true })
        set name(name: string) {
          navigate(name);
        }
      }

      abstract class SendingPage extends Counted {
        constructor() {
          super("account");

          const { routeState } = injectRoute();

          answer = () => routeState().route.name;
        }
      }

      @Component({
        selector: "account-page",
        imports: [SendTo],
        template: `account <send-to name="login" />`,
      })
      class SendsToAPage extends SendingPage {}

      // The view has no page for the orders.
      @Component({
        selector: "account-page",
        imports: [SendTo],
        template: `account <send-to name="orders" />`,
      })
      class SendsToNoPage extends SendingPage {}

      it.each([
        { Page: SendsToAPage, name: "login", screen: "login" },
        { Page: SendsToNoPage, name: "orders", screen: "" },
      ])("goes at once, to $name", async ({ Page, name, screen }) => {
        use(DirectPage, Page);

        const { settled, go } = await open(DirectPage, "/users/1");

        await expect(settled()).resolves.toBe(screen);
        expect(answer()).toBe(name);
        await expect(go("home")).resolves.toBe("home");
        expect([made, gone]).toStrictEqual([["account"], ["account"]]);
      });
    });

    it("by such an input, away and back: the view shows one page", async () => {
      let isFirst = true;

      @Component({ selector: "there-and-back", template: "" })
      class ThereAndBack {
        @Input({ required: true })
        set by(name: string) {
          if (isFirst) {
            isFirst = false;
            navigate(name);
            navigate("users");
          }
        }
      }

      @Component({
        selector: "account-page",
        imports: [ThereAndBack],
        template: `account <there-and-back by="login" />`,
      })
      class ReturningPage extends Counted {
        constructor() {
          super("account");
        }
      }

      use(DirectPage, ReturningPage);

      const { settled } = await open(DirectPage, "/users/1");

      await expect(settled()).resolves.toBe("account");
      expect(made.length - gone.length).toBe(1);
    });

    // Neither page is right for this visitor, by its own reckoning.
    @Component({ selector: "home-page", template: "home" })
    class SendsToLogin {
      constructor() {
        navigate("login");
      }
    }

    @Component({ selector: "login-page", template: "login" })
    class SendsHome {
      constructor() {
        navigate("home");
      }
    }

    @Component({
      imports: [...VIEW, SendsToLogin, SendsHome],
      template: `
        <route-view>
          <ng-template routeMatch="home"><home-page /></ng-template>
          <ng-template routeMatch="login"><login-page /></ng-template>
          <ng-template routeMatch="users">users</ng-template>
        </route-view>
      `,
    })
    class InAView {}

    @Component({
      imports: [SendsToLogin, SendsHome],
      template: `
        @switch (route.routeState().route.name) {
          @case ("home") {
            <home-page />
          }
          @case ("login") {
            <login-page />
          }
          @default {
            users
          }
        }
      `,
    })
    class InASwitch {
      protected readonly route = injectRoute();
    }

    // Angular ends the pass that they turn round in. The view comes to rest
    // behind it, and the block of the application in the next one, which an
    // application gets by itself.
    it.each([
      { place: "a view", Host: InAView, inTheNext: [] },
      {
        place: "an @switch of the application's own",
        Host: InASwitch,
        inTheNext: [expect.stringContaining("NG0103")],
      },
    ])(
      "two pages that send the visitor to each other in $place: the next link works",
      async ({ Host, inTheNext }) => {
        catchRethrown();

        await expect(open(Host, "/")).rejects.toThrow("NG0103");

        const thrown: string[] = [];

        try {
          TestBed.inject(ApplicationRef).tick();
        } catch (error) {
          thrown.push((error as Error).message);
        }

        expect(thrown).toStrictEqual(inTheNext);

        // They have come to rest by then: the router is not stopped.
        await new Promise((resolve) => setTimeout(resolve));
        await router.navigate("users.item", { id: "1" });
        await TestBed.inject(ApplicationRef).whenStable();

        expect(document.body.textContent.trim()).toBe("users");
      },
    );
  });

  describe("with a view inside it", () => {
    // Saves something as it goes, under the id it was shown for.
    @Component({ selector: "draft-page", template: "draft" })
    class DraftPage extends Counted {
      private readonly node = injectRouteNode("users.item");

      constructor() {
        super("draft");
      }

      override ngOnDestroy(): void {
        super.ngOnDestroy();
        ran.push(this.node.routeState().route?.params.id);
      }
    }

    @Component({ selector: "side-note", template: "note" })
    class SideNote extends Counted {
      constructor() {
        super("note");
      }
    }

    // The first view connects the source of the root node, so the view inside
    // hears a navigation ahead of the one around it.
    @Component({
      imports: [...VIEW, DraftPage, SideNote],
      template: `
        <route-view
          ><ng-template routeMatch="login">login</ng-template></route-view
        >
        <route-view routeNode="users">
          <ng-template routeMatch="item">
            <route-view>
              <ng-template routeMatch="users"><draft-page /></ng-template>
              <ng-template routeMatch="home"><side-note /></ng-template>
            </route-view>
          </ng-template>
        </route-view>
      `,
    })
    class ViewInAPage {}

    it("that view drops its page, for the id it was shown for, and shows no other", async () => {
      const { settled, go } = await open(ViewInAPage, "/users/1");

      await expect(settled()).resolves.toBe("draft");
      await expect(go("home")).resolves.toBe("");
      expect([made, gone, ran]).toStrictEqual([["draft"], ["draft"], ["1"]]);
    });

    // The page of the view inside is one for the whole section, and stays its
    // page: it is the page around it that is left.
    it("a page of that view runs for no other route either", async () => {
      @Component({ selector: "user-card", template: "" })
      class UserCard {
        readonly id = input<string>();

        constructor() {
          effect(() => {
            ran.push(this.id());
          });
        }
      }

      @Component({
        selector: "side-panel",
        imports: [UserCard],
        template: `<user-card [id]="node.routeState().route?.params?.id" />`,
      })
      class SidePanel implements OnDestroy {
        protected readonly node = injectRouteNode("users.item");

        private readonly route = injectRoute();

        ngOnDestroy(): void {
          ran.push(`leaves ${this.route.routeState().route.name}`);
        }
      }

      @Component({ selector: "nav-bar", template: "" })
      class NavBar {
        protected readonly route = injectRoute();
      }

      @Component({
        imports: [...VIEW, NavBar, SidePanel],
        template: `
          <nav-bar />
          <route-view routeNode="users">
            <ng-template routeMatch="item">
              <route-view>
                <ng-template routeMatch="users"><side-panel /></ng-template>
              </route-view>
            </ng-template>
            <ng-template routeMatch="orders">orders</ng-template>
          </route-view>
        `,
      })
      class PanelInAPage {
        // Connects the source of the node ahead of the views.
        protected readonly node = injectRouteNode("users.item");
      }

      const { go } = await open(PanelInAPage, "/users/1");

      await expect(go("users.orders", "1")).resolves.toBe("orders");
      expect(ran).toStrictEqual(["1", "leaves users.item"]);
    });

    // A route signal of the application's own, set ahead of the views' turns.
    const current = signal("");

    abstract class FollowsTheRouter {
      constructor() {
        current.set(router.getState()?.name ?? "");
        router.subscribe(({ route }) => {
          current.set(route.name);
        });
      }
    }

    @Component({ selector: "side-panel", template: "" })
    class SidePanel {
      constructor() {
        effect(() => {
          ran.push(current());
        });
      }
    }

    // The view around keeps its page, and renders it as the route changes.
    @Component({
      imports: [...VIEW, SidePanel],
      template: `
        <route-view>
          <ng-template routeMatch="users">
            <route-view routeNode="users">
              <ng-template routeMatch="item"><side-panel /></ng-template>
              <ng-template routeMatch="orders">orders</ng-template>
            </route-view>
          </ng-template>
        </route-view>
      `,
    })
    class PanelOfASection extends FollowsTheRouter {}

    // The view inside has the same page for the next route, and hears of the
    // navigation ahead of the one around it.
    @Component({
      imports: [...VIEW, SidePanel],
      template: `
        <route-view
          ><ng-template routeMatch="login">login</ng-template></route-view
        >
        <route-view routeNode="users">
          <ng-template routeMatch="item">
            <route-view>
              <ng-template routeMatch="users"><side-panel /></ng-template>
            </route-view>
          </ng-template>
          <ng-template routeMatch="orders">orders</ng-template>
        </route-view>
      `,
    })
    class PanelOfAUser extends FollowsTheRouter {}

    it.each([
      { of: "that view leaves", Host: PanelOfASection },
      { of: "goes with the page around", Host: PanelOfAUser },
    ])(
      "a page that $of runs on a route signal of the application's own for its own route",
      async ({ Host }) => {
        const { settled, go } = await open(Host, "/users/1");

        await settled();

        await expect(go("users.orders", "1")).resolves.toBe("orders");
        expect(ran).toStrictEqual(["users.item"]);
      },
    );

    // The queries of a view reach the markers of a view in its own template.
    @Component({
      imports: [...VIEW, SideNote],
      template: `
        <route-view>
          <ng-template routeMatch="users">
            <route-view routeNode="users">
              <ng-template routeMatch="orders"><side-note /></ng-template>
              <ng-template routeNotFound><side-note /></ng-template>
            </route-view>
          </ng-template>
          <ng-template routeMatch="orders">all orders</ng-template>
          <ng-template routeNotFound>not found</ng-template>
        </route-view>
      `,
    })
    class SameSegments {}

    @Component({
      imports: [...VIEW, SideNote],
      template: `
        <route-view routeNode="users">
          <ng-template routeMatch="orders">
            <route-view routeNode="users.orders">
              <ng-template routeSelf><side-note /></ng-template>
            </route-view>
          </ng-template>
          <ng-template routeSelf>all users</ng-template>
        </route-view>
      `,
    })
    class SameNodes {}

    it.each([
      {
        marker: "routeMatch",
        Host: SameSegments,
        leave: () => router.navigate("orders"),
        next: "all orders",
      },
      {
        marker: "routeSelf",
        Host: SameNodes,
        leave: () => router.navigate("users"),
        next: "all users",
      },
      {
        marker: "routeNotFound",
        Host: SameSegments,
        leave: () => router.navigateToNotFound(),
        next: "not found",
      },
    ])(
      "a $marker of that view is not taken for one of the view around it",
      async ({ Host, leave, next }) => {
        const { settled } = await open(Host, "/users/1/orders");

        await expect(settled()).resolves.toBe("note");

        await leave();

        await expect(settled()).resolves.toBe(next);
        expect([made, gone]).toStrictEqual([["note"], ["note"]]);
      },
    );
  });

  describe("in a view whose markers change", () => {
    const signedIn = signal(true);

    @Component({ selector: "some-page", template: "home" })
    class HomePage extends Counted {
      constructor() {
        super("home");
      }
    }

    @Component({ selector: "draft-page", template: "draft" })
    class DraftPage extends Counted {
      private readonly route = injectRoute();

      constructor() {
        super("draft");
      }

      override ngOnDestroy(): void {
        super.ngOnDestroy();
        ran.push(this.route.routeState().route.path);
      }
    }

    @Component({ selector: "draft-preview", template: "preview" })
    class DraftPreview extends Counted {
      constructor() {
        super("preview");
      }
    }

    @Component({ selector: "trial-page", template: "trial" })
    class TrialPage implements OnDestroy {
      ngOnDestroy(): void {
        navigate("home");
      }
    }

    // The component around reads the route, so it renders ahead of the view, and
    // changes its markers.
    abstract class Session {
      protected readonly signedIn = signedIn;

      constructor() {
        injectRoute();
      }
    }

    @Component({
      imports: [...VIEW, DraftPage, DraftPreview],
      template: `
        <route-view>
          @if (signedIn()) {
            <ng-template routeMatch="users"><draft-page /></ng-template>
          } @else {
            <ng-template routeMatch="users"><draft-preview /></ng-template>
          }
          <ng-template routeMatch="login">login</ng-template>
        </route-view>
      `,
    })
    class PageOfASession extends Session {}

    @Component({
      imports: [...VIEW, DraftPage],
      template: `
        <route-view>
          <ng-template routeMatch="users"><draft-page /></ng-template>
          <ng-template routeMatch="home">home</ng-template>
          @if (signedIn()) {
            <ng-template routeMatch="orders">orders</ng-template>
          }
        </route-view>
      `,
    })
    class PageBesideThoseOfASession extends Session {}

    @Component({
      imports: [...VIEW, HomePage, TrialPage],
      template: `
        <route-view>
          @if (signedIn()) {
            <ng-template routeMatch="users"><trial-page /></ng-template>
          }
          <ng-template routeMatch="home"><some-page /></ng-template>
        </route-view>
      `,
    })
    class TrialOfASession extends Session {}

    it("the page that would take its place is not opened for a route the router has left", async () => {
      signedIn.set(true);

      const { settled, go } = await open(PageOfASession, "/users/1");

      await expect(settled()).resolves.toBe("draft");

      signedIn.set(false);

      await expect(go("login")).resolves.toBe("login");
      expect([made, gone]).toStrictEqual([["draft"], ["draft"]]);
    });

    it("a marker more does not take its route away", async () => {
      signedIn.set(false);

      const { settled, go } = await open(PageBesideThoseOfASession, "/users/1");

      await expect(settled()).resolves.toBe("draft");

      signedIn.set(true);

      await expect(go("home")).resolves.toBe("home");
      expect([made, gone, ran]).toStrictEqual([
        ["draft"],
        ["draft"],
        ["/users/1"],
      ]);
    });

    it("a page that sends the visitor on as its marker goes opens one page", async () => {
      signedIn.set(true);

      const { settled } = await open(TrialOfASession, "/users/1");

      await expect(settled()).resolves.toBe("trial");

      signedIn.set(false);

      await expect(settled()).resolves.toBe("home");
      expect([made, gone]).toStrictEqual([["home"], []]);
    });
  });

  it("a marker of the application's own, provided as a RouteMatch, is one of its view", async () => {
    @Directive({
      selector: "ng-template[pageOf]",
      providers: [{ provide: RouteMatch, useExisting: PageOf }],
    })
    class PageOf {
      readonly routeMatch = input.required<string>({ alias: "pageOf" });
      readonly templateRef = inject<TemplateRef<unknown>>(TemplateRef);
    }

    @Component({
      imports: [RouteView, PageOf],
      template: `
        <route-view>
          <ng-template pageOf="home">home</ng-template>
          <ng-template pageOf="users">users</ng-template>
        </route-view>
      `,
    })
    class OwnMarkers {}

    const { settled, go } = await open(OwnMarkers, "/");

    await expect(settled()).resolves.toBe("home");
    await expect(go("users.item", "1")).resolves.toBe("users");
  });

  describe("next to an error", () => {
    @Component({ selector: "chart-page", template: "chart" })
    class ChartPage implements OnDestroy {
      ngOnDestroy(): void {
        throw new Error("no chart to destroy");
      }
    }

    const MAIN = `
      <route-view>
        <ng-template routeMatch="home">home</ng-template>
        <ng-template routeMatch="users">users</ng-template>
      </route-view>
    `;

    const SIDE = `
      <route-view>
        <ng-template routeMatch="home">, news</ng-template>
        <ng-template routeMatch="users">, <chart-page /></ng-template>
      </route-view>
    `;

    @Component({ imports: [...VIEW, ChartPage], template: MAIN + SIDE })
    class ViewBesideIt {}

    // These read the route in a page that never comes to be. What each of them
    // reads once it is asked:
    let names: (() => string | undefined)[];

    @Component({
      selector: "route-name",
      template: "{{ route.routeState().route.name }}",
    })
    class RouteName {
      protected readonly route = injectRoute();

      constructor() {
        names.push(() => this.route.routeState().route.name);
      }
    }

    @Component({
      selector: "node-name",
      template: "{{ node.routeState().route?.name }}",
    })
    class NodeName {
      protected readonly node = injectRouteNode("");

      constructor() {
        names.push(() => this.node.routeState().route?.name);
      }
    }

    @Component({ selector: "broken-page", template: "" })
    class BrokenPage {
      constructor() {
        made.push("broken");

        throw new Error("no page to create");
      }
    }

    @Component({
      imports: [...VIEW, RouteName, NodeName, BrokenPage],
      template: `
        {{ clicks() }}
        <route-view>
          <ng-template routeMatch="home">home</ng-template>
          <ng-template routeMatch="users"
            ><route-name /><node-name /><broken-page
          /></ng-template>
        </route-view>
      `,
    })
    class ViewOfABrokenPage {
      protected readonly clicks = clicks;
    }

    // "Not signed in, go to login", with no `return` behind it.
    @Component({ selector: "broken-page", template: "" })
    class BrokenPageThatSendsAway {
      constructor() {
        navigate("login");

        throw new Error("no page to create");
      }
    }

    const isShown = signal(false);

    @Component({
      imports: [...VIEW, RouteName, BrokenPageThatSendsAway],
      template: `
        @if (isShown()) {
          <route-view>
            <ng-template routeMatch="home">home</ng-template>
            <ng-template routeMatch="login">login</ng-template>
            <ng-template routeMatch="users"
              ><route-name /><broken-page
            /></ng-template>
          </route-view>
        }
      `,
    })
    class ViewOfABrokenPageThatSendsAway {
      protected readonly isShown = isShown;
    }

    const isOpen = signal(true);

    @Component({
      imports: [...VIEW, RouteName, NodeName, BrokenPage],
      template: `
        @if (isOpen()) {
          <route-view>
            <ng-template routeMatch="users"
              ><route-name /><node-name /><broken-page
            /></ng-template>
          </route-view>
        } @else {
          closed
        }
      `,
    })
    class ViewInABlock {
      protected readonly isOpen = isOpen;
    }

    // `routeMatch` takes the name of a segment: a view with a path there throws
    // whenever it looks for its page.
    @Component({
      imports: VIEW,
      template: `
        user {{ route.routeState().route.params.id }}
        <route-view>
          <ng-template routeMatch="home">home</ng-template>
          <ng-template routeMatch="users">
            <route-view routeNode="users">
              <ng-template routeMatch="item/:id">item</ng-template>
            </route-view>
          </ng-template>
        </route-view>
      `,
    })
    class ViewOverAMistypedMarker {
      protected readonly route = injectRoute();
    }

    let handled: string[];
    let rethrown: string[];

    beforeEach(() => {
      names = [];
      handled = handleErrors();
      rethrown = catchRethrown();
    });

    it("of its constructor: the view does not create it again before it shows another", async () => {
      clicks.set(0);

      const { screen, settled, go } = await open(ViewOfABrokenPage, "/");

      await expect(go("users.item", "1")).resolves.toBe("0");

      clicks.set(1);

      await expect(settled()).resolves.toBe("1");
      await expect(go("users.item", "2")).resolves.toBe("1");
      expect(made).toStrictEqual(["broken"]);
      expect([handled, rethrown]).toStrictEqual([[], ["no page to create"]]);

      await router.navigate("home");

      expect(screen()).toBe("1 home");
    });

    it("of its constructor: a late answer to what it had created by then finds the route shown now", async () => {
      clicks.set(0);

      const { go } = await open(ViewOfABrokenPage, "/");

      await go("users.item", "1");

      // At once: the view is yet to open its next page.
      const opened = go("home");

      expect(names.map((read) => read())).toStrictEqual(["home", "home"]);
      await expect(opened).resolves.toBe("0 home");
      expect(names.map((read) => read())).toStrictEqual(["home", "home"]);
    });

    describe("of its constructor, which has sent the visitor to sign in", () => {
      beforeEach(() => {
        isShown.set(false);
      });

      // Angular's own pass creates the page, and the error ends that pass.
      it("at the URL the application opens at: they are there, and so is the next page", async () => {
        const { settled, go } = await open(
          ViewOfABrokenPageThatSendsAway,
          "/users/1",
        );

        isShown.set(true);

        expect(() => {
          TestBed.inject(ApplicationRef).tick();
        }).toThrow("no page to create");
        await expect(settled()).resolves.toBe("login");
        expect(names.map((read) => read())).toStrictEqual(["login"]);
        await expect(go("home")).resolves.toBe("home");
      });

      it("by a link: they are there, and so is the next page", async () => {
        const { settled, go } = await open(ViewOfABrokenPageThatSendsAway, "/");

        isShown.set(true);
        await settled();

        await expect(go("users.item", "1")).resolves.toBe("login");
        expect(names.map((read) => read())).toStrictEqual(["login"]);
        expect([handled, rethrown]).toStrictEqual([[], ["no page to create"]]);
        await expect(go("home")).resolves.toBe("home");
      });
    });

    it("of its constructor: what it had created by then renders no more once the view is gone", async () => {
      isOpen.set(true);

      const { settled, go } = await open(ViewInABlock, "/");

      await go("users.item", "1");
      isOpen.set(false);

      await expect(settled()).resolves.toBe("closed");
      await expect(go("home")).resolves.toBe("closed");
      expect([handled, rethrown]).toStrictEqual([[], ["no page to create"]]);
    });

    // The application gives the component one token, the router itself.
    it("of its constructor, in a view on a router of its own: the host hears of it, and the next page is shown", async () => {
      const steps = createRouter([
        { name: "first", path: "/" },
        { name: "second", path: "/second" },
        { name: "third", path: "/third" },
      ]);

      await steps.start("/");

      @Component({
        imports: [...VIEW, BrokenPage],
        template: `
          <route-view>
            <ng-template routeMatch="first">one</ng-template>
            <ng-template routeMatch="second"><broken-page /></ng-template>
            <ng-template routeMatch="third">three</ng-template>
          </route-view>
        `,
        providers: [{ provide: ROUTER, useValue: steps }],
      })
      class StepList {}

      const { settled } = await open(StepList, "/");

      await expect(settled()).resolves.toBe("one");

      await steps.navigate("second");

      await expect(settled()).resolves.toBe("");
      expect(made).toStrictEqual(["broken"]);
      expect([handled, rethrown]).toStrictEqual([[], ["no page to create"]]);

      await steps.navigate("third");

      await expect(settled()).resolves.toBe("three");

      steps.stop();
    });

    it("of its ngOnDestroy: both views show their next pages, and the host hears of it", async () => {
      const { settled, go } = await open(ViewBesideIt, "/users/1");

      await expect(settled()).resolves.toBe("users, chart");
      await expect(go("home")).resolves.toBe("home, news");
      await expect(go("users.item", "2")).resolves.toBe("users, chart");
      await expect(go("home")).resolves.toBe("home, news");
      expect([handled, rethrown]).toStrictEqual([
        [],
        ["no chart to destroy", "no chart to destroy"],
      ]);
    });

    // A navigation from a constructor is rendered by Angular's own pass, which
    // an error in the first view would end ahead of the second.
    it("of its ngOnDestroy, in a pass of Angular's own: both views show their next pages", async () => {
      const isPanelOpen = signal(false);

      @Component({ selector: "go-home", template: "" })
      class GoHome {
        constructor() {
          navigate("home");
        }
      }

      @Component({
        imports: [...VIEW, ChartPage, GoHome],
        template: `
          @if (isPanelOpen()) {
            <go-home />
          }
          ${SIDE} / ${MAIN}
        `,
      })
      class ViewBehindIt {
        protected readonly isPanelOpen = isPanelOpen;
      }

      const { settled } = await open(ViewBehindIt, "/users/1");

      await expect(settled()).resolves.toBe(", chart / users");

      isPanelOpen.set(true);

      await expect(settled()).resolves.toBe(", news / home");
      expect([handled, rethrown]).toStrictEqual([[], ["no chart to destroy"]]);
    });

    it("of a view in the page, which cannot tell its own: the layout goes on with the route", async () => {
      const { go } = await open(ViewOverAMistypedMarker, "/");

      await expect(go("users.item", "1")).resolves.toBe("user 1");
      await expect(go("users.item", "2")).resolves.toBe("user 2");
    });

    // The panel opens after the view, and hears of a navigation behind it.
    it("of a component that renders behind the view: the page is shown", async () => {
      const isPanelOpen = signal(false);
      let throws = true;

      @Component({ selector: "broken-panel", template: "{{ title() }}" })
      class BrokenPanel {
        private readonly route = injectRoute();

        protected title(): string {
          if (this.route.routeState().route.name === "home" && throws) {
            throws = false;

            throw new Error("no title for home");
          }

          return "";
        }
      }

      @Component({
        imports: [...VIEW, BrokenPanel],
        template: `
          <route-view>
            <ng-template routeMatch="home">home</ng-template>
            <ng-template routeMatch="users">users</ng-template>
          </route-view>
          @if (isPanelOpen()) {
            <broken-panel />
          }
        `,
      })
      class ViewAboveAPanel {
        protected readonly isPanelOpen = isPanelOpen;
      }

      const { settled, go } = await open(ViewAboveAPanel, "/users/1");

      isPanelOpen.set(true);
      await settled();

      await expect(go("home")).resolves.toBe("home");
      expect([handled, rethrown]).toStrictEqual([[], ["no title for home"]]);
    });
  });

  describe("in one of two applications on one router", () => {
    @Component({
      selector: "item-page",
      template: "item {{ route.routeState().route.params.id }}",
    })
    class ItemPage implements OnDestroy {
      protected readonly route = injectRoute<{ id: string }>();

      constructor() {
        effect(() => {
          ran.push(`loads ${this.route.routeState().route.params.id}`);
        });
      }

      ngOnDestroy(): void {
        ran.push(`saves ${this.route.routeState().route.params.id}`);
      }
    }

    @Component({
      selector: "feature-root",
      imports: [...VIEW, ItemPage],
      template: `
        <route-view>
          <ng-template routeMatch="home">home</ng-template>
        </route-view>
        <route-view>
          <ng-template routeMatch="users.item"><item-page /></ng-template>
        </route-view>
      `,
    })
    class FeatureRoot {}

    // The first of them has connected the source of the node both views read, so
    // the second hears a navigation from it, ahead of its own first listener.
    it("each shows its own page, for the ids of its own page only", async () => {
      await start("/");
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });

      const appRef = TestBed.inject(ApplicationRef);

      const roots = [1, 2].map(() => {
        const root = createComponent(FeatureRoot, {
          environmentInjector: createEnvironmentInjector(
            [provideRealRouter(router)],
            TestBed.inject(EnvironmentInjector),
          ),
        });

        appRef.attachView(root.hostView);
        appRef.tick();

        return root;
      });

      const go = async (name: string, id?: string): Promise<string[]> => {
        await router.navigate(name, id === undefined ? {} : { id });
        await appRef.whenStable();

        return roots.map((root) =>
          (root.location.nativeElement as HTMLElement).textContent.trim(),
        );
      };

      expect([
        await go("users.item", "1"),
        await go("home"),
        await go("users.item", "2"),
      ]).toStrictEqual([
        ["item 1", "item 1"],
        ["home", "home"],
        ["item 2", "item 2"],
      ]);
      expect(ran).toStrictEqual([
        "loads 1",
        "loads 1",
        "saves 1",
        "saves 1",
        "loads 2",
        "loads 2",
      ]);

      for (const root of roots) {
        root.destroy();
      }
    });
  });
});
