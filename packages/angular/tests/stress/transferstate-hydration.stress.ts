/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test host components use empty classes with @Component decorators */
import {
  APP_ID,
  ApplicationInitStatus,
  Component,
  TransferState,
  makeStateKey,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { bootstrapApplication } from "@angular/platform-browser";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROUTER } from "../../src/providers";
import { provideClientRouter } from "../../src/ssr/functions/provideClientRouter";
import { startServerRouter } from "../../src/ssr/functions/startServerRouter";
import { destroyServerPlatforms, serverPlatform } from "../functional/helpers";
import { MB, takeHeapSnapshot } from "./helpers";

import type { Router } from "@real-router/core";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

const STATE_KEY = makeStateKey<string>("@real-router/angular:ssrState");

@Component({ selector: "app-root", template: "" })
class App {}

/**
 * The state goes from the server's router to the browser's the way Angular
 * carries it: the server render writes it to its `TransferState`, the page
 * holds what `toJson()` prints in `<script id="ng-state">`, and the browser's
 * `TransferState` reads that script. `provideClientRouter` hydrates from it
 * and removes it, render after render.
 */
describe("TransferState from startServerRouter to provideClientRouter", () => {
  let baseRouter: Router;

  /** What a server render of `url` puts in the page's `ng-state` script. */
  async function serverPage(url: string): Promise<string> {
    vi.stubGlobal("ngServerMode", true);

    try {
      const platformRef = serverPlatform(new Request(`http://localhost${url}`));
      const appRef = await bootstrapApplication(
        App,
        await startServerRouter({ platformRef }, { baseRouter }),
        { platformRef },
      );

      return appRef.injector.get(TransferState).toJson();
    } finally {
      destroyServerPlatforms();
      vi.unstubAllGlobals();
    }
  }

  /** The browser's router, bootstrapped on a page whose `ng-state` script holds `page`. */
  async function clientOn(page: string | undefined): Promise<Router> {
    document.querySelector("#ng-state")?.remove();

    if (page !== undefined) {
      const script = document.createElement("script");

      script.id = "ng-state";
      script.type = "application/json";
      script.textContent = page;
      document.body.append(script);
    }

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: APP_ID, useValue: "ng" },
        provideClientRouter({ baseRouter }),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;

    return TestBed.inject(ROUTER);
  }

  beforeEach(() => {
    baseRouter = createRouter(routes);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.querySelector("#ng-state")?.remove();
    baseRouter.dispose();
  });

  it("(a) 100 round trips — the browser's router takes the server's state, and the entry is removed", async () => {
    const heapBefore = takeHeapSnapshot();
    const wrong: unknown[] = [];

    for (let i = 0; i < 100; i++) {
      const router = await clientOn(await serverPage(`/users/${i}`));
      const stored = TestBed.inject(TransferState).get(STATE_KEY, null);

      if (
        router.getState()?.name !== "users.profile" ||
        router.getState()?.params.id !== String(i) ||
        stored !== null
      ) {
        wrong.push({ i, state: router.getState(), stored });
      }
    }

    TestBed.resetTestingModule();

    const heapAfter = takeHeapSnapshot();

    expect(wrong).toStrictEqual([]);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md). A router kept after its render is
    // caught in server-router-dispose-vs-stop (b).
    expect(heapAfter - heapBefore).toBeLessThan(80 * MB);
  }, 120_000);

  it("(b) pages with and without a server state, in turn — each browser router starts where its page says", async () => {
    // The address a page without a server state starts at.
    history.replaceState(null, "", "/");

    const states: unknown[] = [];

    for (let i = 0; i < 50; i++) {
      const page = i % 2 === 1 ? await serverPage(`/users/${i}`) : undefined;
      const router = await clientOn(page);
      const state = router.getState();

      states.push({ name: state?.name, params: state?.params });
    }

    expect(states).toStrictEqual(
      Array.from({ length: 50 }, (_, i) =>
        i % 2 === 1
          ? { name: "users.profile", params: { id: String(i) } }
          : { name: "home", params: {} },
      ),
    );
  }, 90_000);
});
