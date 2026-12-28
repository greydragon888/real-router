/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test components keep their code in the constructor, and the hosts have none */
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  Injectable,
  inject,
  input,
  type OnDestroy,
  type OnInit,
  signal,
  type Type,
  type WritableSignal,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { createLiveRouteNodeSource } from "@real-router/sources";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RouteView } from "../../src/components/RouteView";
import { RouteMatch } from "../../src/directives/RouteMatch";
import { RouteNotFound } from "../../src/directives/RouteNotFound";
import { injectRoute } from "../../src/functions/injectRoute";
import { injectRouteEnter } from "../../src/functions/injectRouteEnter";
import { injectRouteNode } from "../../src/functions/injectRouteNode";
import { injectRouter } from "../../src/functions/injectRouter";
import { provideRealRouter } from "../../src/providers";

import type { RealRouterOptions } from "../../src/providers";
import type { Router } from "@real-router/core";

// The URL matches a route, and its page finds nothing behind it: the page calls
// `navigateToNotFound()`, which shows the 404 at the same URL (#2946). A page
// that runs its code for the route of the next page finds nothing there either,
// and shows the 404 over it.

const TITLES: Record<string, string | undefined> = {
  "1": "chair",
  "2": "table",
};

// The ids the page asked for: an id of another page is `undefined`.
let asked: unknown[];
let entered: string[];
// The paths the router announced.
let paths: string[];

const signedIn = signal(true);

// What stays on the screen renders inside the announcement of a navigation, and
// so does what the application shows with an `@if` of its own: core refuses
// another navigation there (`REENTRANT_NAVIGATION`), and they make theirs in a
// microtask. A view opens its page behind the announcement.
let navigate: (run: () => void) => void;

const atOnce = (run: () => void): void => {
  run();
};

async function load(
  id: string,
  title: WritableSignal<string>,
  router: Router,
): Promise<void> {
  asked.push(id);

  const loaded = await Promise.resolve(TITLES[id]);

  if (loaded === undefined) {
    router.navigateToNotFound();
  } else {
    title.set(loaded);
  }
}

@Component({ selector: "item-page", template: "item {{ title() }}" })
class LoadingPage {
  protected readonly title = signal("");

  constructor() {
    const router = injectRouter();
    const { routeState } = injectRoute<{ id: string }>();

    effect(() => {
      void load(routeState().route.params.id, this.title, router);
    });
  }
}

@Component({ selector: "item-page", template: "item {{ title() }}" })
class NodeLoadingPage {
  protected readonly title = signal("");

  constructor() {
    const router = injectRouter();
    const { routeState } = injectRouteNode("shop.item");

    effect(() => {
      const id = routeState().route?.params.id as string;

      void load(id, this.title, router);
    });
  }
}

// The page hands its id to a card, which loads the record.
@Component({ selector: "item-card", template: "item {{ title() }}" })
class ItemCard {
  readonly id = input.required<string>();

  protected readonly title = signal("");

  constructor() {
    const router = injectRouter();

    effect(() => {
      void load(this.id(), this.title, router);
    });
  }
}

@Component({
  selector: "item-page",
  imports: [ItemCard],
  template: `<item-card [id]="route.routeState().route.params.id" />`,
})
class CardPage {
  protected readonly route = injectRoute();
}

@Component({
  selector: "item-page",
  imports: [ItemCard],
  template: `<item-card [id]="node.routeState().route?.params?.id" />`,
})
class NodeCardPage {
  protected readonly node = injectRouteNode("shop.item");
}

// The ids of the item, kept by a service that outlives the page.
@Injectable({ providedIn: "root" })
class CurrentItem {
  readonly byRoute = computed(
    () => this.route.routeState().route.params.id as string,
  );

  readonly byNode = computed(
    () => this.node.routeState().route?.params.id as string,
  );

  private readonly route = injectRoute();
  private readonly node = injectRouteNode("shop.item");
}

@Component({ selector: "item-page", template: "item {{ title() }}" })
class StoreLoadingPage {
  protected readonly title = signal("");

  constructor() {
    const router = injectRouter();
    const item = inject(CurrentItem);

    effect(() => {
      void load(item.byRoute(), this.title, router);
    });
  }
}

@Component({ selector: "item-page", template: "item {{ title() }}" })
class NodeStoreLoadingPage {
  protected readonly title = signal("");

  constructor() {
    const router = injectRouter();
    const item = inject(CurrentItem);

    effect(() => {
      void load(item.byNode(), this.title, router);
    });
  }
}

// Asks again whenever the router reports a navigation.
@Component({ selector: "item-page", template: "item {{ title() }}" })
class ReloadingPage implements OnInit, OnDestroy {
  protected readonly title = signal("");

  private readonly router = injectRouter();

  private readonly unsubscribe = this.router.subscribe(({ route }) => {
    if (route.name === "shop.item") {
      this.reload();
    }
  });

  private readonly route = injectRoute<{ id: string }>();

  ngOnInit(): void {
    this.reload();
  }

  ngOnDestroy(): void {
    this.unsubscribe();
  }

  private reload(): void {
    void load(this.route.routeState().route.params.id, this.title, this.router);
  }
}

@Component({ selector: "item-page", template: "item {{ title() }}" })
class CheckingPage {
  protected readonly title = signal("");

  constructor() {
    const router = injectRouter();
    const { routeState } = injectRoute<{ id: string }>();

    effect(() => {
      const title = TITLES[routeState().route.params.id];

      if (title) {
        this.title.set(title);
      } else {
        navigate(() => {
          router.navigateToNotFound();
        });
      }
    });
  }
}

// The page reads the route, and a component in it checks the record.
@Component({ selector: "item-check", template: "{{ title() }}" })
class ItemCheck extends CheckingPage {}

@Component({
  selector: "item-page",
  imports: [ItemCheck],
  template: "item <item-check />",
})
class CheckedInsidePage {
  protected readonly route = injectRoute();
}

@Component({ selector: "item-page", template: "item" })
class ConstructorPage {
  constructor() {
    const router = injectRouter();
    const { id } = injectRoute<{ id: string }>().routeState().route.params;

    if (!TITLES[id]) {
      navigate(() => {
        router.navigateToNotFound();
      });
    }
  }
}

@Component({ selector: "item-page", template: "item" })
class InitPage implements OnInit {
  private readonly router = injectRouter();
  private readonly route = injectRoute<{ id: string }>();

  ngOnInit(): void {
    if (!TITLES[this.route.routeState().route.params.id]) {
      navigate(() => {
        this.router.navigateToNotFound();
      });
    }
  }
}

@Component({ selector: "item-page", template: "item" })
class EnteredPage {
  constructor() {
    const router = injectRouter();

    injectRouteEnter(({ route, previousRoute }) => {
      entered.push(`${previousRoute.name} -> ${route.path}`);

      if (!TITLES[route.params.id as string]) {
        navigate(() => {
          router.navigateToNotFound();
        });
      }
    });
  }
}

// Sends a visitor who is not signed in to the login page, and back after it.
@Component({ selector: "item-page", template: "item" })
class GuardedPage {
  constructor() {
    const router = injectRouter();
    const { routeState } = injectRoute();

    effect(() => {
      if (!signedIn()) {
        const returnTo = routeState().route.path;

        navigate(() => {
          void router.navigate("login", {}, { returnTo });
        });
      }
    });
  }
}

@Component({ selector: "item-page", template: "item" })
class NodeGuardedPage {
  constructor() {
    const router = injectRouter();
    const { routeState } = injectRouteNode("shop.item");

    effect(() => {
      if (!signedIn()) {
        const returnTo = String(routeState().route?.path);

        navigate(() => {
          void router.navigate("login", {}, { returnTo });
        });
      }
    });
  }
}

// Saves something as it goes, under the id it was shown for.
@Component({ selector: "item-page", template: "item" })
class SavingPage implements OnDestroy {
  private readonly node = injectRouteNode("shop.item");

  ngOnDestroy(): void {
    asked.push(this.node.routeState().route?.params.id);
  }
}

@Component({
  selector: "item-page",
  template: "item {{ route.routeState().route.params.id }}",
})
class IdPage {
  protected readonly route = injectRoute();
}

@Component({
  selector: "item-page",
  template: "item {{ node.routeState().route?.params?.id }}",
})
class NodeIdPage {
  protected readonly node = injectRouteNode("shop.item");
}

@Component({ selector: "nav-bar", template: "" })
class NavBar {
  protected readonly route = injectRoute();
  protected readonly node = injectRouteNode("shop.item");
}

const count = signal(0);

@Component({ selector: "item-page", template: "item {{ count() }}" })
class CountPage {
  protected readonly count = count;
}

let ItemPage: Type<unknown>;

// The item page of a cell stands in for this one: a template names its
// components when it is compiled.
@Component({ selector: "item-page", template: "" })
class AnyItemPage {}

const OUTLET = [RouteView, RouteMatch, RouteNotFound, AnyItemPage];

const OUTLET_TEMPLATE = `
  <route-view>
    <ng-template routeMatch="home">home</ng-template>
    <ng-template routeMatch="login">login</ng-template>
    <ng-template routeMatch="shop.item"><item-page /></ng-template>
    <ng-template routeNotFound>not found</ng-template>
  </route-view>
`;

@Component({ imports: OUTLET, template: OUTLET_TEMPLATE })
class OutletAlone {}

@Component({
  imports: [...OUTLET, NavBar],
  template: `<nav-bar />${OUTLET_TEMPLATE}`,
})
class OutletUnderNavBar {}

@Component({
  imports: [...OUTLET, NavBar],
  template: `${OUTLET_TEMPLATE}<nav-bar />`,
})
class OutletOverFooter {}

@Component({ imports: OUTLET, template: OUTLET_TEMPLATE })
class RootReadsTheRoute {
  protected readonly route = injectRoute();
}

@Component({
  imports: OUTLET,
  template: `
    <route-view><ng-template routeMatch="shop.item"></ng-template></route-view>
    ${OUTLET_TEMPLATE}
  `,
})
class TwoOutlets {}

// The view that shows the next page is ahead of the one that drops its own.
@Component({
  imports: OUTLET,
  template: `
    <route-view>
      <ng-template routeMatch="home">home</ng-template>
      <ng-template routeMatch="login">login</ng-template>
    </route-view>
    <route-view>
      <ng-template routeMatch="shop.item"><item-page /></ng-template>
    </route-view>
  `,
})
class PageInAViewOfItsOwn {}

@Component({
  imports: OUTLET,
  template: `
    <route-view>
      <ng-template routeMatch="home">home</ng-template>
      <ng-template routeMatch="login">login</ng-template>
      <ng-template routeMatch="shop">
        <route-view routeNode="shop">
          <ng-template routeMatch="item"><item-page /></ng-template>
        </route-view>
      </ng-template>
      <ng-template routeNotFound>not found</ng-template>
    </route-view>
  `,
})
class NestedOutlet {}

@Component({
  imports: OUTLET,
  template: `
    <route-view routeNode="shop">
      <ng-template routeMatch="item.photos"><item-page /></ng-template>
    </route-view>
  `,
})
class PhotosOutlet {}

// The first view follows the section the router is in: on a 404 its node is the
// 404's own, and no segment is under that one.
@Component({
  imports: OUTLET,
  template: `
    <route-view [routeNode]="section()">
      <ng-template routeMatch="item"><item-page /></ng-template>
    </route-view>
    <route-view>
      <ng-template routeMatch="home">home</ng-template>
      <ng-template routeMatch="login">login</ng-template>
      <ng-template routeNotFound>not found</ng-template>
    </route-view>
  `,
})
class SectionOutlet {
  protected readonly section = computed(
    () => this.route.routeState().route.name.split(".", 1)[0],
  );

  private readonly route = injectRoute();
}

@Component({ selector: "no-access", template: "" })
class NoAccess {
  constructor() {
    injectRouter().navigateToNotFound();
  }
}

@Component({
  selector: "side-menu",
  imports: [NoAccess],
  template: "<no-access />",
})
class SideMenu {}

@Component({
  imports: [...OUTLET, SideMenu],
  template: `${OUTLET_TEMPLATE}<side-menu />`,
})
class OutletOverMenu {}

@Component({ selector: "sign-in", template: "" })
class SignIn {
  constructor() {
    const router = injectRouter();

    effect(() => {
      if (!signedIn()) {
        sent += 1;
        void router.navigate("login");
      }
    });
  }
}

const extraPage = signal(false);

// How many times the visitor was sent to sign in.
let sent: number;

@Component({
  imports: [...OUTLET, SignIn],
  template: `
    <sign-in />
    <route-view>
      <ng-template routeMatch="home">home</ng-template>
      <ng-template routeMatch="login">login</ng-template>
      <ng-template routeMatch="shop.item"><item-page /></ng-template>
      @if (extraPage()) {
        <ng-template routeMatch="extra">extra</ng-template>
      }
    </route-view>
  `,
})
class OutletUnderSignIn {
  protected readonly extraPage = extraPage;
}

const picked = signal<string | undefined>(undefined);

@Component({ selector: "quick-search", template: "" })
class QuickSearch {
  constructor() {
    const router = injectRouter();

    effect(() => {
      const id = picked();

      if (id !== undefined) {
        void router.navigate("shop.item", { id });
      }
    });
  }
}

@Component({
  imports: [...OUTLET, QuickSearch],
  template: `<quick-search />${OUTLET_TEMPLATE}`,
})
class OutletUnderSearch {}

const OWN_BLOCK_TEMPLATE = `
  @if (onItem()) {
    <item-page />
  } @else {
    {{ name() }}
  }
`;

@Component({ imports: [AnyItemPage], template: OWN_BLOCK_TEMPLATE })
class BlockByRoute {
  protected readonly route = injectRoute();

  protected onItem(): boolean {
    return this.name() === "shop.item";
  }

  protected name(): string {
    return this.route.routeState().route.name;
  }
}

@Component({ imports: [AnyItemPage], template: OWN_BLOCK_TEMPLATE })
class BlockByNode {
  protected readonly node = injectRouteNode("shop.item");
  protected readonly route = injectRoute();

  protected onItem(): boolean {
    return this.node.routeState().route !== undefined;
  }

  protected name(): string {
    return this.route.routeState().route.name;
  }
}

describe("a page that finds its own record missing (#2946)", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
    Reflect.deleteProperty(document, "startViewTransition");
  });

  async function open(
    Host: Type<unknown>,
    url: string,
    {
      pageNavigates = queueMicrotask,
      ...options
    }: RealRouterOptions & { pageNavigates?: typeof navigate } = {},
  ) {
    asked = [];
    entered = [];
    paths = [];
    navigate = pageNavigates;
    signedIn.set(true);
    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "login", path: "/login?returnTo" },
        {
          name: "shop",
          path: "/shop",
          children: [
            {
              name: "item",
              path: "/:id",
              children: [
                { name: "photos", path: "/photos" },
                { name: "reviews", path: "/reviews" },
              ],
            },
          ],
        },
      ],
      { allowNotFound: true },
    );
    // A page that navigates again for each route it hears of would hang the
    // cell: on a stopped router its next call is refused.
    router.subscribe(({ route }) => {
      paths.push(route.path);

      if (paths.length === 40) {
        router.stop();
      }
    });
    await router.start(url);

    TestBed.configureTestingModule({
      providers: [provideRealRouter(router, options)],
    });
    TestBed.overrideComponent(Host, {
      remove: { imports: [AnyItemPage] },
      add: { imports: [ItemPage] },
    });

    const fixture = TestBed.createComponent(Host);

    const screen = (): string =>
      (fixture.nativeElement as HTMLElement).textContent.trim();

    // The text on the screen once the page's own requests are answered.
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

    const detect = (): void => {
      fixture.detectChanges();
    };

    return { screen, settled, go, detect };
  }

  describe.each([
    { host: "nothing else reads the route", Host: OutletAlone },
    { host: "a component above reads the route", Host: OutletUnderNavBar },
    { host: "a component below reads the route", Host: OutletOverFooter },
    { host: "the root reads the route", Host: RootReadsTheRoute },
    { host: "another view is beside", Host: TwoOutlets },
    { host: "the view is in a page of another", Host: NestedOutlet },
    { host: "the view follows the section", Host: SectionOutlet },
  ])("$host", ({ Host }) => {
    it.each([
      { check: "an effect that loads the record", Page: LoadingPage },
      { check: "an effect that loads by the node", Page: NodeLoadingPage },
      { check: "a card that loads by its input", Page: CardPage },
      {
        check: "a card that loads by an input of the node",
        Page: NodeCardPage,
      },
      { check: "an effect that loads by a service", Page: StoreLoadingPage },
      {
        check: "an effect that loads by a service of the node",
        Page: NodeStoreLoadingPage,
      },
      { check: "a listener that loads the record", Page: ReloadingPage },
      { check: "an effect that looks the record up", Page: CheckingPage },
      {
        check: "an effect of a component in the page",
        Page: CheckedInsidePage,
      },
    ])("$check: each address shows its own page", async ({ Page }) => {
      ItemPage = Page;

      const { settled, go } = await open(Host, "/");

      expect([
        await settled(),
        await go("shop.item", "1"),
        await go("home"),
        await go("shop.item", "2"),
        await go("shop.item", "9"),
        await go("home"),
        await go("shop.item", "1"),
      ]).toStrictEqual([
        "home",
        "item chair",
        "home",
        "item table",
        "not found",
        "home",
        "item chair",
      ]);
    });

    it.each([
      { reads: "injectRoute", Page: LoadingPage },
      { reads: "injectRouteNode", Page: NodeLoadingPage },
      { reads: "an input bound to injectRoute", Page: CardPage },
      { reads: "an input bound to injectRouteNode", Page: NodeCardPage },
      { reads: "a service with injectRoute", Page: StoreLoadingPage },
      { reads: "a service with injectRouteNode", Page: NodeStoreLoadingPage },
    ])(
      "an effect on $reads asks for the ids of its own page only",
      async ({ Page }) => {
        ItemPage = Page;

        const { go } = await open(Host, "/");

        await go("shop.item", "1");
        await go("home");
        await go("shop.item", "2");
        await go("shop.item", "9");
        await go("home");

        expect(asked).toStrictEqual(["1", "2", "9"]);
      },
    );

    it.each([
      { check: "the constructor", Page: ConstructorPage },
      { check: "ngOnInit", Page: InitPage },
      { check: "an effect", Page: CheckingPage },
      { check: "injectRouteEnter", Page: EnteredPage },
    ])("a check in $check of a page opened by a link", async ({ Page }) => {
      ItemPage = Page;

      const { go } = await open(Host, "/", { pageNavigates: atOnce });

      await expect(go("shop.item", "1")).resolves.toMatch(/^item/);
      await expect(go("home")).resolves.toBe("home");
      await expect(go("shop.item", "9")).resolves.toBe("not found");
      await expect(go("home")).resolves.toBe("home");
    });

    it.each([
      { check: "the constructor", Page: ConstructorPage },
      { check: "ngOnInit", Page: InitPage },
      { check: "an effect", Page: CheckingPage },
    ])(
      "a check in $check at the URL the application opens at",
      async ({ Page }) => {
        ItemPage = Page;

        const { settled, go } = await open(Host, "/shop/9", {
          pageNavigates: atOnce,
        });

        await expect(settled()).resolves.toBe("not found");
        await expect(go("home")).resolves.toBe("home");
        await expect(go("shop.item", "1")).resolves.toMatch(/^item/);
      },
    );

    // The view transitions render the application on each navigation too, and
    // the effect that navigates runs in a render: Angular refuses one inside
    // another (NG0101), and the router logs what a listener throws.
    it("a page's effect may navigate with view transitions as well", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});

      ItemPage = CheckingPage;
      document.startViewTransition = vi.fn((update: () => Promise<void>) => {
        void update();

        return { skipTransition: vi.fn() };
      }) as unknown as Document["startViewTransition"];

      const { go } = await open(Host, "/", { viewTransitions: true });

      expect([
        await go("shop.item", "1"),
        await go("shop.item", "9"),
        await go("home"),
        await go("shop.item", "9"),
      ]).toStrictEqual(["item chair", "not found", "home", "not found"]);
      expect(document.startViewTransition).toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();

      error.mockRestore();
    });

    // In the task of the navigation, not in the change detection that Angular
    // schedules for a later one (#1466).
    describe.each([
      { reads: "injectRoute", Page: IdPage },
      { reads: "injectRouteNode", Page: NodeIdPage },
    ])("a page that reads $reads", ({ Page }) => {
      it("is on the screen once the navigation is awaited", async () => {
        ItemPage = Page;

        const { screen } = await open(Host, "/");
        const screens: string[] = [];

        for (const [name, params] of [
          ["shop.item", { id: "1" }],
          ["shop.item", { id: "2" }],
          ["home", {}],
          ["shop.item", { id: "3" }],
        ] as const) {
          await router.navigate(name, params);
          screens.push(screen());
        }

        expect(screens).toStrictEqual(["item 1", "item 2", "home", "item 3"]);
      });

      it("shows its next record before navigate() returns, if it stays", async () => {
        ItemPage = Page;

        const { screen, go } = await open(Host, "/");

        await go("shop.item", "1");
        void router.navigate("shop.item", { id: "2" });

        expect(screen()).toBe("item 2");
      });

      it("opens in a change detection that comes right behind navigate()", async () => {
        ItemPage = Page;

        const { screen, detect } = await open(Host, "/");

        void router.navigate("shop.item", { id: "1" });
        detect();

        expect(screen()).toBe("item 1");
      });
    });

    // Signed out on the page: the effect runs in change detection, and the
    // announcement of its navigation renders inside it.
    it.each([
      { reads: "injectRoute", Page: GuardedPage },
      { reads: "injectRouteNode", Page: NodeGuardedPage },
    ])(
      "a page whose effect reads $reads sends its visitor away once",
      async ({ Page }) => {
        ItemPage = Page;

        const { settled, go } = await open(Host, "/", {
          pageNavigates: atOnce,
        });

        await go("shop.item", "2");
        signedIn.set(false);

        await expect(settled()).resolves.toBe("login");
        expect(paths).toStrictEqual([
          "/",
          "/shop/2",
          "/login?returnTo=%2Fshop%2F2",
        ]);
      },
    );

    it("a page left and opened again in one task is a new page", async () => {
      ItemPage = LoadingPage;

      const { settled, go } = await open(Host, "/");

      await go("shop.item", "1");
      void router.navigate("home");
      void router.navigate("shop.item", { id: "1" });

      await expect(settled()).resolves.toBe("item chair");
      expect(asked).toStrictEqual(["1", "1"]);
    });

    it("injectRouteEnter fires for each entry of the page, the first included", async () => {
      ItemPage = EnteredPage;

      const { go } = await open(Host, "/");

      await go("shop.item", "1");
      await go("home");
      await go("shop.item", "2");
      await go("home");

      expect(entered).toStrictEqual(["home -> /shop/1", "home -> /shop/2"]);
    });
  });

  it.each([
    { place: "beside another view", Host: TwoOutlets },
    { place: "in a view of its own", Host: PageInAViewOfItsOwn },
  ])(
    "a page $place reads its own id from its node as it goes",
    async ({ Host }) => {
      ItemPage = SavingPage;

      const { go } = await open(Host, "/");

      await go("shop.item", "1");
      await go("shop.item", "2");
      await go("home");
      await go("shop.item", "1");
      await go("login");

      expect(asked).toStrictEqual(["2", "1"]);
    },
  );

  // The source of a node is one for all its readers: the reads that a later
  // navigation makes for the page and for the view it was in show on it.
  it("a page that is gone reads its nodes no more", async () => {
    ItemPage = NodeIdPage;

    const { go } = await open(NestedOutlet, "/");

    await go("shop.item", "1");
    await go("home");

    const reads = ["shop", "shop.item"].map((node) =>
      vi.spyOn(createLiveRouteNodeSource(router, node), "getSnapshot"),
    );

    // The view has no page for the first, and opens one for the second.
    await go("login");
    await go("home");

    expect(reads.map((read) => read.mock.calls.length)).toStrictEqual([0, 0]);
  });

  // A page of many readers: each of them stops the pages that are left and
  // brings the signals of the route to the router, if the first has not.
  it("a navigation asks for the page of the view as often for forty readers as for one", async () => {
    const readers = signal(1);

    @Component({
      selector: "item-page",
      imports: [NavBar],
      template: "@for (reader of list(); track reader) {<nav-bar />}",
    })
    class PageOfReaders {
      protected readonly list = computed(() =>
        Array.from({ length: readers() }, (_, index) => index),
      );
    }

    ItemPage = PageOfReaders;

    const { go } = await open(OutletUnderNavBar, "/");
    const read = vi.spyOn(createLiveRouteNodeSource(router, ""), "getSnapshot");
    const reads: number[] = [];

    for (const count of [1, 40]) {
      readers.set(count);
      read.mockClear();
      await go("shop.item", "1");
      await go("home");
      reads.push(read.mock.calls.length);
    }

    expect(reads[1]).toBe(reads[0]);
  });

  // The view hears its own node: between two routes deeper in the tree it keeps
  // the page it has.
  it("a page the view keeps goes on rendering", async () => {
    ItemPage = CountPage;
    count.set(0);

    const { screen, settled, go } = await open(PhotosOutlet, "/shop/1/photos");

    await expect(settled()).resolves.toBe("item 0");

    await router.navigate("shop.item.reviews", { id: "1" });

    expect(screen()).toBe("item 0");

    count.set(1);

    await expect(settled()).resolves.toBe("item 1");
    await expect(go("home")).resolves.toBe("");
  });

  // The view of the item hears nothing of its tabs.
  it("a page that opens renders no page of another view", async () => {
    let renders = 0;

    @Component({
      selector: "item-page",
      changeDetection: ChangeDetectionStrategy.Eager,
      template: "{{ render() }}",
    })
    class RenderedPage {
      protected render(): string {
        renders += 1;

        return "news";
      }
    }

    ItemPage = RenderedPage;

    @Component({
      imports: OUTLET,
      template: `
        <route-view routeNode="shop">
          <ng-template routeMatch="item"><item-page /></ng-template>
        </route-view>
        <route-view routeNode="shop.item">
          <ng-template routeMatch="photos">, photos</ng-template>
          <ng-template routeMatch="reviews">, reviews</ng-template>
        </route-view>
      `,
    })
    class PageAboveItsTabs {}

    const { settled } = await open(PageAboveItsTabs, "/shop/1/photos");

    await settled();
    renders = 0;
    await router.navigate("shop.item.reviews", { id: "1" });

    expect(renders).toBe(0);
  });

  it("a page opens with the fake timers of a test as well", async () => {
    ItemPage = IdPage;

    const { screen } = await open(OutletAlone, "/");

    vi.useFakeTimers({ toFake: ["queueMicrotask", "setTimeout"] });

    await router.navigate("shop.item", { id: "1" });

    const shown = screen();

    vi.useRealTimers();

    expect(shown).toBe("item 1");
  });

  // The markers of the view have no segments yet: Angular binds them after it
  // has created every component of the template.
  it("a navigation made while the application is created shows its page", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    ItemPage = IdPage;

    const { settled, go } = await open(OutletOverMenu, "/");

    await expect(settled()).resolves.toBe("not found");
    await expect(go("shop.item", "1")).resolves.toBe("item 1");
    expect(error).not.toHaveBeenCalled();

    error.mockRestore();
  });

  // The view and its page hear a navigation in the stack of the effect that
  // starts it. What they read there is not what the effect depends on.
  it("an effect that navigates runs again for its own signals only", async () => {
    ItemPage = NodeIdPage;
    extraPage.set(false);
    sent = 0;

    const { settled, go } = await open(OutletUnderSignIn, "/shop/1");

    await expect(settled()).resolves.toBe("item 1");

    signedIn.set(false);

    await expect(settled()).resolves.toBe("login");
    // The visitor goes on without signing in.
    await expect(go("home")).resolves.toBe("home");

    extraPage.set(true);

    await expect(settled()).resolves.toBe("home");
    expect(sent).toBe(1);
  });

  it.each([
    { reads: "injectRoute", Page: IdPage },
    { reads: "injectRouteNode", Page: NodeIdPage },
  ])(
    "an effect that opens another record in a page on $reads runs once",
    async ({ Page }) => {
      ItemPage = Page;
      picked.set(undefined);

      const { settled, go } = await open(OutletUnderSearch, "/shop/1");

      await expect(settled()).resolves.toBe("item 1");

      picked.set("2");

      await expect(settled()).resolves.toBe("item 2");
      await expect(go("home")).resolves.toBe("home");
    },
  );

  // The application chooses the page itself, without a route view.
  describe.each([
    { block: "injectRoute", Host: BlockByRoute },
    { block: "injectRouteNode", Host: BlockByNode },
  ])("in an @if on $block", ({ Host }) => {
    it("an effect that loads the record: each address shows its own page", async () => {
      ItemPage = LoadingPage;

      const { go } = await open(Host, "/");

      expect([
        await go("shop.item", "1"),
        await go("home"),
        await go("shop.item", "2"),
        await go("login"),
        await go("shop.item", "1"),
      ]).toStrictEqual([
        "item chair",
        "home",
        "item table",
        "login",
        "item chair",
      ]);
      expect(asked).toStrictEqual(["1", "2", "1"]);
    });

    it("a page whose effect reads the route sends its visitor away once", async () => {
      ItemPage = GuardedPage;

      const { settled, go } = await open(Host, "/");

      await go("shop.item", "1");
      signedIn.set(false);

      await expect(settled()).resolves.toBe("login");
      expect(paths).toStrictEqual([
        "/",
        "/shop/1",
        "/login?returnTo=%2Fshop%2F1",
      ]);
    });

    it("a check in the constructor leaves nothing of the page behind", async () => {
      ItemPage = ConstructorPage;

      const { settled, go } = await open(Host, "/shop/9", {
        pageNavigates: atOnce,
      });

      await expect(settled()).resolves.toBe("@@router/UNKNOWN_ROUTE");
      await expect(go("home")).resolves.toBe("home");
    });

    it("injectRouteEnter fires for the first entry of the page", async () => {
      ItemPage = EnteredPage;

      const { go } = await open(Host, "/");

      await expect(go("shop.item", "1")).resolves.toBe("item");
      expect(entered).toStrictEqual(["home -> /shop/1"]);
    });

    it("a page reads its own id from its node to the end of its cleanup", async () => {
      @Component({ selector: "item-page", template: "item" })
      class CleaningPage {
        constructor() {
          const { routeState } = injectRouteNode("shop.item");

          inject(DestroyRef).onDestroy(() => {
            asked.push(routeState().route?.params.id);
          });
        }
      }

      ItemPage = CleaningPage;

      const { go } = await open(Host, "/");

      await go("shop.item", "1");
      await go("home");
      await go("shop.item", "2");
      await go("login");

      expect(asked).toStrictEqual(["1", "2"]);
    });
  });
});
