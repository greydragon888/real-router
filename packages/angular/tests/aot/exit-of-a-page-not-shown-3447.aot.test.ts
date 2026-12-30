import {
  afterNextRender,
  type AfterViewInit,
  ApplicationRef,
  Component,
  createComponent,
  effect,
  ElementRef,
  EnvironmentInjector,
  ErrorHandler,
  inject,
  type OnInit,
  PLATFORM_ID,
  type Type,
  viewChild,
} from "@angular/core";
import { TestBed, type TestModuleMetadata } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouteView } from "../../src/components/RouteView";
import { RouteMatch } from "../../src/directives/RouteMatch";
import { injectRoute } from "../../src/functions/injectRoute";
import { injectRouteExit } from "../../src/functions/injectRouteExit";
import { provideRealRouter } from "../../src/providers";

import type { Router } from "@real-router/core";

// A page may send the visitor on as it opens: to sign in, or back to the list
// when its record is missing. The exit handler of the page reads its element,
// which Angular creates with the view (#3447).

type Box = () => ElementRef<HTMLElement>;

/** Hears each moment of a page as it opens. */
let at: (moment: string) => void;

let exits: string[];

function exitWith(whose: string, box: Box): void {
  injectRouteExit(({ route }) => {
    if (route.name === "account") {
      exits.push(whose);
      box().nativeElement.classList.add("leaving");
    }
  });
}

@Component({ selector: "account-part", template: "" })
class AccountPart implements OnInit {
  constructor() {
    at("constructor of a component in it");
    effect(() => {
      at("effect of a component in it");
    });
  }

  ngOnInit(): void {
    at("ngOnInit of a component in it");
  }
}

abstract class Account implements OnInit, AfterViewInit {
  ngOnInit(): void {
    at("ngOnInit");
  }

  ngAfterViewInit(): void {
    at("ngAfterViewInit");
  }

  protected open(box: Box): void {
    exitWith("page", box);
    at("constructor");
    effect(() => {
      at("effect");
    });
    afterNextRender(() => {
      at("afterNextRender");
    });
    queueMicrotask(() => {
      at("microtask");
    });
  }
}

@Component({
  selector: "account-page",
  imports: [AccountPart],
  template: `<p #box>account<account-part /></p>`,
})
class AccountPage extends Account {
  private readonly box = viewChild.required<ElementRef<HTMLElement>>("box");

  constructor() {
    super();
    this.open(this.box);
  }
}

// Angular creates what is in a block later than the rest of the view.
@Component({
  selector: "account-page",
  imports: [AccountPart],
  template: `
    @if (true) {
      <p #box>account<account-part /></p>
    }
  `,
})
class AccountPageWithBlock extends Account {
  private readonly box = viewChild.required<ElementRef<HTMLElement>>("box");

  constructor() {
    super();
    this.open(this.box);
  }
}

@Component({ selector: "account-menu", template: "" })
class AccountMenu implements OnInit {
  ngOnInit(): void {
    at("ngOnInit of a component beside it");
  }
}

@Component({ selector: "account-terms", template: "terms" })
class Terms implements OnInit {
  ngOnInit(): void {
    at("ngOnInit of the terms");
  }
}

const VIEW = `
  <route-view>
    <ng-template routeMatch="home">home</ng-template>
    <ng-template routeMatch="terms"><account-terms /></ng-template>
    <ng-template routeMatch="account"><account-menu /><account-page /></ng-template>
    <ng-template routeMatch="login">login</ng-template>
  </route-view>
`;

abstract class Layout {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    exitWith("layout", () => this.element);
  }
}

@Component({
  imports: [RouteView, RouteMatch, Terms, AccountMenu, AccountPage],
  template: VIEW,
})
class App extends Layout {}

@Component({
  imports: [RouteView, RouteMatch, Terms, AccountMenu, AccountPageWithBlock],
  template: VIEW,
})
class AppWithBlock extends Layout {}

@Component({
  imports: [AccountPageWithBlock],
  template: `
    @switch (route.routeState().route.name) {
      @case ("home") {
        home
      }
      @case ("account") {
        <account-page />
      }
      @case ("login") {
        login
      }
    }
  `,
})
class AppWithSwitch extends Layout {
  protected readonly route = injectRoute();
}

@Component({
  selector: "account-dialog",
  template: `
    @if (true) {
      <p #box>a dialog</p>
    }
  `,
})
class Dialog {
  private readonly box = viewChild.required<ElementRef<HTMLElement>>("box");

  constructor() {
    exitWith("dialog", this.box);
    effect(() => {
      at("effect of the dialog");
    });
  }
}

/** Opens a view of the application, which Angular renders in its own pass. */
function openDialog(): void {
  const { hostView, location } = createComponent(Dialog, {
    environmentInjector: TestBed.inject(EnvironmentInjector),
  });

  TestBed.inject(ApplicationRef).attachView(hostView);
  document.body.append(location.nativeElement as HTMLElement);
}

describe("the exit of a page that sends the visitor on (#3447)", () => {
  let router: Router;
  let outcome: string;

  beforeEach(() => {
    exits = [];
    outcome = "the visitor stays";
    router = createRouter([
      { name: "home", path: "/" },
      { name: "terms", path: "/terms" },
      { name: "account", path: "/account" },
      { name: "login", path: "/login" },
    ]);
  });

  afterEach(() => {
    router.stop();
    document.body.replaceChildren();
  });

  async function sendOn(): Promise<void> {
    try {
      const { name } = await router.navigate("login");

      outcome = `opens ${name}`;
    } catch (error) {
      outcome = String(error);
    }
  }

  const sentOn = (...heard: string[]) => ({
    outcome: "opens login",
    shows: "login",
    exits: heard,
  });

  /** Opens the application at `url`, and from "/" the page that a link leads to. */
  async function open(
    Host: Type<unknown>,
    url: string,
    moments: Partial<Record<string, () => unknown>> = {},
    {
      link = "account",
      testing,
    }: { link?: string; testing?: TestModuleMetadata } = {},
  ) {
    at = (moment) => {
      void moments[moment]?.();
    };

    await router.start(url);
    TestBed.configureTestingModule({
      ...testing,
      providers: [provideRealRouter(router), testing?.providers ?? []],
    });

    const fixture = TestBed.createComponent(Host);

    const settled = async () => {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));

      return {
        outcome,
        shows: (fixture.nativeElement as HTMLElement).textContent.trim(),
        exits: exits.toSorted((a, b) => a.localeCompare(b)),
      };
    };

    await settled();

    if (url === "/") {
      await router.navigate(link);
      at("the end of the navigation");
    }

    return settled;
  }

  const OPENS = [
    { opens: "that a link opens", url: "/" },
    { opens: "the application opens at", url: "/account" },
  ];

  describe.each<{ element: string; Host: Type<unknown> }>([
    { element: "in its template", Host: App },
    { element: "in a block", Host: AppWithBlock },
  ])("a page with its element $element", ({ Host }) => {
    describe.each(OPENS)("$opens", ({ url }) => {
      it.each([
        "constructor",
        "effect",
        "ngOnInit",
        "ngAfterViewInit",
        "constructor of a component in it",
        "effect of a component in it",
        "ngOnInit of a component in it",
      ])(
        "sends the visitor on from its %s, and has no exit",
        async (moment) => {
          const settled = await open(Host, url, { [moment]: sendOn });

          // An application that opens at the page creates the layout with it.
          await expect(settled()).resolves.toStrictEqual(
            url === "/" ? sentOn("layout") : sentOn(),
          );
        },
      );

      it.each(["afterNextRender", "microtask"])(
        "sends the visitor on from its %s, and has its exit with the layout",
        async (moment) => {
          const settled = await open(Host, url, { [moment]: sendOn });

          await expect(settled()).resolves.toStrictEqual(
            sentOn("layout", "page"),
          );
        },
      );
    });
  });

  it.each<{ through: string; Host: Type<unknown> }>([
    { through: "RouteView", Host: AppWithBlock },
    { through: "a switch of the application's own", Host: AppWithSwitch },
  ])(
    "a page through $through has its exit as soon as the navigation that opens it is over",
    async ({ Host }) => {
      const settled = await open(Host, "/", {
        "the end of the navigation": sendOn,
      });

      await expect(settled()).resolves.toStrictEqual(sentOn("layout", "page"));
    },
  );

  // The layout renders such a page itself, inside the announcement.
  it("a page through a switch of the application's own has its exit from its microtask on", async () => {
    const settled = await open(AppWithSwitch, "/", { microtask: sendOn });

    await expect(settled()).resolves.toStrictEqual(sentOn("layout", "page"));
  });

  // The render of the first page goes on to the next one.
  it("a page that another one sends the visitor to has its exit from its microtask on", async () => {
    const settled = await open(
      App,
      "/",
      {
        "ngOnInit of the terms": () => router.navigate("account"),
        microtask: sendOn,
      },
      { link: "terms" },
    );

    await expect(settled()).resolves.toStrictEqual(sentOn("layout", "page"));
  });

  it("no component has an exit on the server", async () => {
    const settled = await open(AppWithBlock, "/account", undefined, {
      testing: { providers: [{ provide: PLATFORM_ID, useValue: "server" }] },
    });

    void sendOn();

    await expect(settled()).resolves.toStrictEqual(sentOn());
  });

  describe("a dialog of a page", () => {
    it("has no exit before Angular renders it", async () => {
      const settled = await open(AppWithBlock, "/", {
        ngOnInit: openDialog,
        "the end of the navigation": sendOn,
      });

      await expect(settled()).resolves.toStrictEqual(sentOn("layout", "page"));
    });

    it("sends the visitor on from its effect, and has no exit", async () => {
      const settled = await open(AppWithBlock, "/", {
        "effect of the dialog": sendOn,
      });

      await settled();
      openDialog();

      await expect(settled()).resolves.toStrictEqual(sentOn("layout", "page"));
    });

    it("has its exit once Angular has rendered it, off the page as well", async () => {
      const settled = await open(AppWithBlock, "/", { ngOnInit: openDialog });

      document.querySelector("account-dialog")?.remove();
      await settled();
      void sendOn();

      await expect(settled()).resolves.toStrictEqual(
        sentOn("dialog", "layout", "page"),
      );
    });
  });

  describe("an error as the page opens", () => {
    const errors = new Set<string>();
    const handleError = (error: unknown): void => {
      errors.add((error as Error).message);
    };
    const testing = {
      rethrowApplicationErrors: false,
      providers: [{ provide: ErrorHandler, useValue: { handleError } }],
    };

    const fail = (): never => {
      throw new Error("a broken component");
    };

    beforeEach(() => {
      errors.clear();
      // `RouteView` throws what a page throws in a microtask of its own, for the
      // host to hear. The runner would take it for a failure of the cell.
      vi.spyOn(globalThis, "queueMicrotask").mockImplementation(
        (callback: VoidFunction) => {
          void Promise.resolve().then(callback).catch(handleError);
        },
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    describe.each(OPENS)("a page $opens", ({ url }) => {
      it.each(["constructor", "constructor of a component in it"])(
        "has no exit after an error in the %s, and lets the visitor go",
        async (moment) => {
          const settled = await open(App, url, { [moment]: fail }, { testing });

          await settled();
          void sendOn();

          await expect(settled()).resolves.toStrictEqual(sentOn("layout"));
          expect([...errors]).toStrictEqual(["a broken component"]);
        },
      );

      it.each([
        "ngOnInit",
        "ngOnInit of a component in it",
        "ngOnInit of a component beside it",
      ])(
        "has its exit after an error in the %s, which leaves it on the screen",
        async (moment) => {
          const settled = await open(App, url, { [moment]: fail }, { testing });

          await settled();
          void sendOn();

          await expect(settled()).resolves.toStrictEqual(
            sentOn("layout", "page"),
          );
          expect([...errors]).toStrictEqual(["a broken component"]);
        },
      );
    });

    it("a page that a link opens has its exit from its microtask on after an error in a component in it", async () => {
      const settled = await open(
        App,
        "/",
        { "ngOnInit of a component in it": fail, microtask: sendOn },
        { testing },
      );

      await expect(settled()).resolves.toStrictEqual(sentOn("layout", "page"));
      expect([...errors]).toStrictEqual(["a broken component"]);
    });

    it("a dialog that opens after an error in the page has no exit before Angular renders it", async () => {
      const settled = await open(
        App,
        "/",
        {
          "ngOnInit of a component in it": fail,
          "effect of the dialog": sendOn,
        },
        { testing },
      );

      openDialog();

      await expect(settled()).resolves.toStrictEqual(sentOn("layout", "page"));
      expect([...errors]).toStrictEqual(["a broken component"]);
    });
  });
});
