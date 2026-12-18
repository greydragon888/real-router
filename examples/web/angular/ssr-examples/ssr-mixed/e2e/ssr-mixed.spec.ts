import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  holdStats,
  httpGet,
  sendAndClose,
  startClosedRequestServer,
  type ClosedRequestServer,
} from "../../e2e/closed-request";
import {
  collectErrors,
  readMarkup,
  recordServerMarkup,
} from "../../e2e/hydration";

interface SsrPayload {
  name: string;
  context: {
    data?: { id?: string; name?: string; greeting?: string };
    ssrDataMode?: string;
  };
}

function getSsrState(body: string): SsrPayload {
  const match = body.match(
    /<script>window\.__SSR_STATE__=(?<json>.+?)<\/script>/,
  );

  if (!match?.groups) throw new Error("__SSR_STATE__ not found in response");

  return JSON.parse(match.groups.json) as SsrPayload;
}

test.describe("ssr-mixed: per-route SSR mode (Angular)", () => {
  test("home — full SSR (mode=full, Angular renders the page)", async ({
    request,
  }) => {
    const response = await request.get("/");

    expect(response.status()).toBe(200);

    const body = await response.text();

    // Angular SSR doesn't serialize router state into a __SSR_STATE__ tag
    // (it uses its own TransferState). For the "full" mode we instead assert
    // that Angular's renderer ran and produced the home page markup.
    expect(body).toContain("ng-version=");
    expect(body).toContain("Home (full SSR)");
    expect(body).toContain("Hello from full SSR");
    expect(body).not.toContain("data-ssr-shell");
  });

  test("hydration keeps the server-rendered DOM: the nav the parser built is the one on the page after bootstrap", async ({
    page,
  }) => {
    // Without hydration data from the server, Angular removes the
    // server-rendered DOM and renders the page again, and every node the
    // parser built leaves the document. The init script holds the parser's
    // nav before any script of the page runs.
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        const nav = document.querySelector("app-root nav");

        if (nav) {
          (globalThis as { serverNav?: Element }).serverNav = nav;
          observer.disconnect();
        }
      });

      observer.observe(document, { childList: true, subtree: true });
    });

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const kept = await page.evaluate(() => {
      const { serverNav } = globalThis as { serverNav?: Element };

      return (
        serverNav?.isConnected === true &&
        serverNav === document.querySelector("app-root nav")
      );
    });

    expect(kept).toBe(true);
  });

  test("the first load logs no error", async ({ page }) => {
    // Every error counts, not only those whose text names hydration: a
    // production build reports a hydration failure by its code alone.
    const errors = collectErrors(page);

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    expect(errors).toEqual([]);
  });

  test("hydration leaves the markup the parser built", async ({ page }) => {
    // A production build checks no node while it hydrates: it claims the
    // server's nodes and writes the browser's render into them, so a
    // browser render that differs from the server's shows only here.
    await recordServerMarkup(page);
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const { server, now } = await readMarkup(page);

    expect(server).toBeDefined();
    expect(now).toEqual(server);
  });

  test("admin.dashboard — client-only (mode=client-only, no data, shell HTML)", async ({
    request,
  }) => {
    const response = await request.get("/admin/dashboard");

    expect(response.status()).toBe(200);

    const body = await response.text();
    const state = getSsrState(body);

    expect(state.name).toBe("admin.dashboard");
    expect(state.context.ssrDataMode).toBe("client-only");
    expect(state.context.data).toBeUndefined();
    expect(body).toContain('data-ssr-mode="client-only"');
    // Shell does not boot Angular, so no Angular markup is present.
    expect(body).not.toContain("ng-version=");
  });

  test("users.profile — data-only (mode=data-only, data present, shell HTML)", async ({
    request,
  }) => {
    const response = await request.get("/users/42");

    expect(response.status()).toBe(200);

    const body = await response.text();
    const state = getSsrState(body);

    expect(state.name).toBe("users.profile");
    expect(state.context.ssrDataMode).toBe("data-only");
    expect(state.context.data).toEqual({ id: "42", name: "User-42" });
    expect(body).toContain('data-ssr-mode="data-only"');
  });

  test("docs.detail — function form: ?format=html → full, ?format=pdf → client-only", async ({
    request,
  }) => {
    const htmlBody = await (await request.get("/docs/guide?format=html")).text();
    expect(htmlBody).toContain("ng-version=");
    expect(htmlBody).toContain("Doc body for guide");

    const pdfResponse = await request.get("/docs/guide?format=pdf");
    const pdfBody = await pdfResponse.text();
    const pdfState = getSsrState(pdfBody);

    expect(pdfState.name).toBe("docs.detail");
    expect(pdfState.context.ssrDataMode).toBe("client-only");
    expect(pdfState.context.data).toBeUndefined();
    expect(pdfBody).toContain('data-ssr-mode="client-only"');
  });

  test("post-hydration loader skip (#599): home (full mode) — TransferState bridge skips client-side loader", async ({
    page,
  }) => {
    // Home is the only route in this example with a short-form loader factory
    // routed through the full Angular SSR pipeline (other routes use object-form
    // entries with explicit ssr modes; "client-only"/"data-only" shells bypass
    // Angular bootstrap on the server entirely). startServerRouter writes the
    // SSR-resolved state to TransferState on the server pass;
    // provideClientRouter consumes it via hydrateRouter(...) — counter stays
    // empty.
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const counts = await page.evaluate(
      () =>
        (
          globalThis as unknown as Window & {
            __LOADER_CALLS__?: Record<string, number>;
          }
        ).__LOADER_CALLS__,
    );

    expect(counts).toEqual({});
  });
});

test.describe("ssr-mixed: invalidate(router, 'data') CSR revalidation", () => {
  test("happy path — Refresh button re-runs the loader, fresh fetchedAt lands on context", async ({
    page,
  }) => {
    await page.goto("/");

    const initialText = await page.getByTestId("fetched-at").textContent();
    const initial = Number(initialText);

    expect(initial).toBeGreaterThan(0);

    await page.getByTestId("refresh-btn").click();

    // Wait for a different timestamp to land — the loader has a 25 ms delay,
    // so the new value arrives shortly after the click resolves.
    await expect
      .poll(
        async () =>
          Number(await page.getByTestId("fetched-at").textContent()),
        { timeout: 2000 },
      )
      .toBeGreaterThan(initial);
  });

  test("in-flight defer — rapid double-click cancels the first nav; flag preserved, second nav refreshes", async ({
    page,
  }) => {
    await page.goto("/");

    const initialText = await page.getByTestId("fetched-at").textContent();
    const initial = Number(initialText);

    expect(initial).toBeGreaterThan(0);

    // Two synchronous clicks in the same task: the second navigate() aborts
    // the first via Router's #abortPreviousNavigation. With cancel-safety
    // (peek-then-clear-after-write), the first nav's late-resolving loader
    // sees `signal.aborted` and skips the write — flag stays set; the second
    // nav's leave handler consumes it, runs the loader, writes fresh data.
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        "[data-testid='refresh-btn']",
      );

      if (btn === null) throw new Error("refresh-btn not found");

      btn.click();
      btn.click();
    });

    await expect
      .poll(
        async () =>
          Number(await page.getByTestId("fetched-at").textContent()),
        { timeout: 2000 },
      )
      .toBeGreaterThan(initial);
  });

  test("loader receives navigation AbortSignal — rapid double-click increments abort counter", async ({
    page,
  }) => {
    await page.goto("/");

    // Initial SSR: loader runs once with no abort signal — aborts === 0.
    const initialAborts = await page.getByTestId("aborts").textContent();

    expect(Number(initialAborts)).toBe(0);

    // Single click: nav completes successfully, no race → aborts unchanged.
    await page.getByTestId("refresh-btn").click();

    await expect
      .poll(
        async () =>
          Number(await page.getByTestId("fetched-at").textContent()),
        { timeout: 2000 },
      )
      .toBeGreaterThan(0);

    expect(Number(await page.getByTestId("aborts").textContent())).toBe(0);

    // Rapid double-click: first nav's controller aborts, the loader's
    // `addEventListener("abort", …)` reject fires synchronously and bumps
    // the closure-captured `aborts` counter. Second nav's loader returns
    // the new counter value in its data — proves the loader received and
    // observed the navigation's AbortSignal.
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        "[data-testid='refresh-btn']",
      );

      if (btn === null) throw new Error("refresh-btn not found");

      btn.click();
      btn.click();
    });

    await expect
      .poll(
        async () => Number(await page.getByTestId("aborts").textContent()),
        { timeout: 2000 },
      )
      .toBeGreaterThan(0);
  });
});

test.describe("a closed request prints nothing", () => {
  let running: ClosedRequestServer | undefined;

  // A test that fails or times out still stops the server's process.
  test.afterEach(async () => {
    await running?.stop();
    running = undefined;
  });

  test("requests the client closed — before the server took them, and right after sending them — print nothing, and the server answers the next one", async () => {
    const server = await startClosedRequestServer(
      path.resolve(__dirname, ".."),
      "dist/ssr-mixed-angular-example/server/server.mjs",
    );

    running = server;

    // A "full"-mode page, a "data-only" and a "client-only" shell, and an
    // unknown route.
    for (const urlPath of [
      "/",
      "/users/1",
      "/admin/dashboard",
      "/nonexistent",
    ]) {
      for (let index = 0; index < 5; index += 1) {
        await sendAndClose(server.port, urlPath, { hold: true });
        await sendAndClose(server.port, urlPath);
      }
    }

    // server.ts starts a router of its own for each request, to pick the
    // page's mode, and passes only a "full"-mode page or an unknown route on
    // to Angular. A held request stops at that start: it is closed, so the
    // start rejects with CANCELLED, server.ts's `.catch` stays silent, and
    // Angular never sees it. Of the requests closed at once, the unknown
    // route's are the ones that get past that start to Angular: `/` closes
    // during its loader's 25 ms wait, and the two shells are answered without
    // Angular. The `closedInsideAngular` check below rests on them.
    const stats = await holdStats(server.port);

    // Every held request reached the app closed already. Every request closed
    // at once reached it too, and some of them closed while Angular served
    // them.
    expect(stats).toMatchObject({
      held: 20,
      abortedAtHandoff: 20,
      closedAtOnce: 20,
    });
    expect(stats.closedInsideAngular).toBeGreaterThan(0);
    expect((await httpGet(server.port, "/")).status).toBe(200);
    // Room for a line printed late.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(server.alive()).toBe(true);

    await server.stop();
    expect(server.output()).toBe("");
  });
});
