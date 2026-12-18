import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import {
  holdStats,
  httpGet,
  sendAndClose,
  startClosedRequestServer,
  type ClosedRequestServer,
} from "../../e2e/closed-request";
import { readMarkup, recordServerMarkup } from "../../e2e/hydration";

/**
 * Records the URL of every `/chunk-*` script whose body contains `marker`.
 * A body read waits for the load to finish and then costs one more round
 * trip, so `toBeVisible` can resolve first: a list read straight after it
 * can be `[]` for a chunk that has already run (#2937). The returned reader
 * awaits every read begun so far before it answers.
 */
function trackChunkLoads(page: Page, marker: string): () => Promise<string[]> {
  const urls: string[] = [];
  const reads: Promise<void>[] = [];

  page.on("response", (resp) => {
    if (
      resp.request().resourceType() !== "script" ||
      !/\/chunk-/.test(resp.url())
    ) {
      return;
    }

    const read = resp.text().then((body) => {
      if (body.includes(marker)) {
        urls.push(resp.url());
      }
    });

    // Handled here, so a read still pending when the page closes is not an
    // unhandled rejection; a reader that awaits it still rejects.
    read.catch(() => undefined);
    reads.push(read);
  });

  return async () => {
    await Promise.all(reads);

    return [...urls];
  };
}

test.describe("Streaming SSR Example (Angular)", () => {
  // A `page.route` handler still running when a test ends rejects once the
  // context closes, and fails whichever test the worker is running by then.
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("critical content visible immediately on commit", async ({ page }) => {
    const startedAt = Date.now();

    await page.goto("/products/1", { waitUntil: "commit" });

    await expect(page.getByTestId("product-detail")).toBeVisible();
    await expect(page.getByTestId("product-name")).toHaveText(
      "Mechanical Keyboard",
    );
    await expect(page.getByTestId("product-price")).toHaveText("$159.99");

    const criticalVisibleAt = Date.now() - startedAt;

    expect(criticalVisibleAt).toBeLessThan(1500);
  });

  test("the server renders the blocks that have a hydrate trigger, and the placeholders of the rest", async ({
    request,
  }) => {
    // A @defer block with a hydrate trigger is rendered on the server and
    // hydrated in the browser when that trigger fires. A block without one
    // ships its @placeholder, and the browser renders the block on its
    // regular trigger.
    const response = await request.get("/products/1");
    const html = await response.text();

    for (const rendered of [
      "reviews-section",
      "spec-sheet",
      "analytics-pixel",
      "related-section",
      "qa-trigger",
      "tech-fallback",
      "news-fallback",
    ]) {
      expect(html).toContain(`data-testid="${rendered}"`);
    }

    for (const absent of [
      "reviews-fallback",
      "spec-fallback",
      "related-fallback",
      "qa-section",
      "tech-details",
      "news-banner",
    ]) {
      expect(html).not.toContain(`data-testid="${absent}"`);
    }
  });

  test("hydrate on interaction: the Reviews chunk loads on the first click inside the server-rendered section", async ({
    page,
  }) => {
    const reviewsChunkLoads = trackChunkLoads(page, "reviews-section");

    await page.goto("/products/1");
    await page.waitForLoadState("networkidle");

    // The section is on the page, and its code is not.
    await expect(page.locator('[data-review-id="r1"]')).toBeVisible();
    await expect(page.locator('[data-review-id="r2"]')).toBeVisible();
    expect(await reviewsChunkLoads()).toEqual([]);

    await page.getByTestId("reviews-section").getByRole("heading").click();

    await expect
      .poll(async () => (await reviewsChunkLoads()).length, { timeout: 5000 })
      .toBeGreaterThan(0);
  });

  test("hydrate on hover: the RelatedItems chunk loads when the pointer moves over the server-rendered section", async ({
    page,
  }) => {
    const relatedChunkLoads = trackChunkLoads(page, "related-section");

    await page.goto("/products/1");
    await page.waitForLoadState("networkidle");

    await expect(page.locator('[data-related-id="k1"]')).toBeVisible();
    expect(await relatedChunkLoads()).toEqual([]);

    await page.getByTestId("related-section").hover();

    await expect
      .poll(async () => (await relatedChunkLoads()).length, { timeout: 5000 })
      .toBeGreaterThan(0);
  });

  test("hydration and the hydrate triggers log no errors", async ({ page }) => {
    const errors: string[] = [];

    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => {
      errors.push(String(error));
    });

    const relatedChunkLoads = trackChunkLoads(page, "related-section");

    await page.goto("/products/1");
    await page.waitForLoadState("networkidle");

    // The click hydrates Reviews and reaches the component; the hover
    // hydrates RelatedItems. The spec sheet and the analytics pixel have
    // hydrated by now.
    await page.getByTestId("reviews-mark-read").click();
    await expect(page.getByTestId("reviews-mark-read")).toHaveAttribute(
      "data-marked",
      "true",
    );
    await page.getByTestId("related-section").hover();
    await expect
      .poll(async () => (await relatedChunkLoads()).length, { timeout: 5000 })
      .toBeGreaterThan(0);
    // Room for the RelatedItems block to hydrate once its chunk has run.
    await page.waitForTimeout(300);

    expect(errors).toEqual([]);
  });

  test("every page is server-rendered (full-reload navigation)", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("home-page")).toBeVisible();

    await page.goto("/products");
    await expect(page.getByTestId("products-list")).toBeVisible();
    await expect(page.locator('[data-product-id="2"]')).toBeVisible();

    // The Reviews section of /products/3 comes with the server's HTML.
    await page.goto("/products/3");
    await expect(page.getByTestId("product-name")).toHaveText("4K Monitor");
    await expect(page.getByTestId("reviews-section")).toBeVisible();
  });

  test("critical loader data lands in the SSR HTML response", async ({
    request,
  }) => {
    // The ssr-data-plugin loader runs server-side before Angular creates the
    // application, and the resolved product data is rendered into the HTML
    // response (no __SSR_STATE__: the state reaches the client through
    // TransferState — see the post-hydration loader skip test).
    const response = await request.get("/products/1");
    const html = await response.text();

    expect(html).toContain("Mechanical Keyboard");
    expect(html).toContain("$159.99");
    expect(html).toContain('data-product-id="1"');
  });

  test("per-request isolation under 9 concurrent /products/:id loads", async ({
    request,
  }) => {
    const ids = ["1", "2", "3", "1", "2", "3", "1", "2", "3"];
    const expectedNames: Record<string, string> = {
      "1": "Mechanical Keyboard",
      "2": "Ergonomic Mouse",
      "3": "4K Monitor",
    };

    const responses = await Promise.all(
      ids.map((id) => request.get(`/products/${id}`)),
    );

    await Promise.all(
      responses.map(async (response, i) => {
        const id = ids[i];

        expect(response.status(), `req ${i} (id=${id})`).toBe(200);

        const html = await response.text();

        expect(html, `req ${i} product-name`).toContain(expectedNames[id]);
        expect(html, `req ${i} product-id`).toContain(
          `data-product-id="${id}"`,
        );
      }),
    );
  });

  test("unknown route renders NotFound page (allowNotFound:true returns 200)", async ({
    request,
  }) => {
    const response = await request.get("/__definitely-does-not-exist");

    expect(response.status()).toBe(200);

    const html = await response.text();

    expect(html).toContain('data-testid="not-found"');
    expect(html).toContain("404");
  });

  test("home → products navigation works after hydration", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    await page.click("text=Browse products");
    await expect(page).toHaveURL(/\/products/);
    await expect(page.getByTestId("products-list")).toBeVisible();
  });

  test("the response carries the hydration data", async ({ request }) => {
    // provideClientHydration() sits in app.config.ts, which the server's
    // configuration merges too. So the server annotates the DOM (ngh, and
    // ngb on the nodes of a @defer block), writes __nghData__ into the
    // ng-state script and inlines the event dispatch contract that holds the
    // events which hydrate a block. A server render without the provider
    // writes none of them, and the browser renders the page again.
    const response = await request.get("/products/1");
    const html = await response.text();

    expect(html).toMatch(/\sngh="/);
    expect(html).toMatch(/\sngb="/);
    expect(html).toContain("__nghData__");
    expect(html).toContain('id="ng-event-dispatch-contract"');
  });

  test("response headers: HTML content-type, no x-powered-by leak, status 200", async ({
    request,
  }) => {
    // Streaming SSR responses must advertise text/html with utf-8 and not
    // expose Express's identity. We do not assert Transfer-Encoding here
    // because Angular's @defer + incremental hydration builds a single
    // HTML payload server-side (incremental hydration is a CLIENT-side
    // mechanism — chunks of the deferred component bundle download lazily
    // when the @defer trigger fires, not during SSR).
    const response = await request.get("/products/1");

    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toMatch(
      /text\/html.*charset=utf-8/i,
    );
    expect(response.headers()["x-powered-by"]).toBeUndefined();
  });

  test("hydration keeps the server-rendered DOM: the heading the parser built is the one on the page after bootstrap", async ({
    page,
  }) => {
    // Without hydration data from the server, Angular removes the
    // server-rendered DOM and renders the page again, and every node the
    // parser built leaves the document. The init script holds the parser's
    // product heading before any script of the page runs.
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        const heading = document.querySelector('[data-testid="product-name"]');

        if (heading) {
          (globalThis as { serverHeading?: Element }).serverHeading = heading;
          observer.disconnect();
        }
      });

      observer.observe(document, { childList: true, subtree: true });
    });

    await page.goto("/products/1");
    await page.waitForLoadState("networkidle");

    const kept = await page.evaluate(() => {
      const { serverHeading } = globalThis as { serverHeading?: Element };

      return (
        serverHeading?.isConnected === true &&
        serverHeading === document.querySelector('[data-testid="product-name"]')
      );
    });

    expect(kept).toBe(true);
  });

  test("hydration leaves the markup the parser built", async ({ page }) => {
    // A production build checks no node while it hydrates: it claims the
    // server's nodes and writes the browser's render into them, so a
    // browser render that differs from the server's shows only here. The
    // home page holds no @defer block, which a trigger would render later.
    await recordServerMarkup(page);
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const { server, now } = await readMarkup(page);

    expect(server).toBeDefined();
    expect(now).toEqual(server);
  });

  test("@error: a Reviews chunk that fails to load while the block hydrates puts the @error template in place of the server-rendered section", async ({
    page,
  }) => {
    // Angular's @defer compiler emits each block's body as its own JS chunk.
    // We can't safely block all `/chunk-*.js` (the bootstrap chunk uses the
    // same prefix), so we identify the Reviews chunk by its template text
    // ("reviews-section") and abort only that one. The other chunks pass
    // through, so the page hydrates normally, and the Reviews block observes
    // the failure on the click that hydrates it.
    //
    // ⚠ The name pattern admits `-` and `_`, not just alphanumerics: the hash
    // is URL-safe base64, and a pattern that omits either routes NOTHING on a
    // build whose hash carries one — the abort never runs, the server-rendered
    // section stays untouched, and the test reads that as "no @error template".
    // Measured on #2364: `chunk-Bdyi-TJ4.js` slipped past `[A-Za-z0-9]+`.
    await page.route(/\/chunk-[\w-]+\.js$/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();

      if (body.includes("reviews-section")) {
        await route.abort("failed");

        return;
      }

      await route.fulfill({ response });
    });

    await page.goto("/products/1");
    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("reviews-section")).toBeVisible();

    await page.getByTestId("reviews-section").getByRole("heading").click();

    await expect(page.getByTestId("reviews-error")).toBeVisible({
      timeout: 7000,
    });
    await expect(page.getByTestId("reviews-section")).toHaveCount(0);
  });

  test("@loading: qa-loading shows while the Q&A chunk downloads", async ({
    page,
  }) => {
    // The @loading template shows after the trigger fires and before the
    // chunk has finished downloading. With localhost RTT it can be skipped
    // entirely, so we slow only the Q&A chunk by ~600ms to make the
    // transient state observable. The Q&A block has no hydrate trigger: the
    // browser renders it on the click. A block that hydrates shows no
    // @loading — its server-rendered content stays while the chunk loads.
    await page.route(/\/chunk-[\w-]+\.js$/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();

      if (body.includes("qa-section")) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }

      await route.fulfill({ response, body });
    });

    await page.goto("/products/1");
    await page.waitForLoadState("networkidle");

    await page.getByTestId("qa-trigger").click();

    await expect(page.getByTestId("qa-loading")).toBeVisible({
      timeout: 1500,
    });
    await expect(page.getByTestId("qa-section")).toBeVisible({
      timeout: 5000,
    });
  });

  test("hydrate on idle: the spec sheet's chunk loads once the browser is idle, with no user input", async ({
    page,
  }) => {
    // The block comes with the server's HTML ("the server renders the blocks
    // that have a hydrate trigger"), and hydrate on idle loads its chunk.
    // prefetch on viewport serves a client render.
    const specChunkLoads = trackChunkLoads(page, "spec-sheet");

    await page.goto("/products/1");

    await expect(page.getByTestId("spec-weight")).toHaveText("1.2 kg");
    await expect(page.getByTestId("spec-warranty")).toHaveText("2 years");
    await expect
      .poll(async () => (await specChunkLoads()).length, { timeout: 5000 })
      .toBeGreaterThan(0);
  });

  test("event replay: a click on the server-rendered button hydrates Reviews, and the component handles it once its chunk has loaded", async ({
    page,
  }) => {
    // "Mark all read" comes with the server's HTML, ahead of the code of the
    // Reviews block. The click hydrates the block (hydrate on interaction);
    // the event dispatch contract the server inlined holds the click, and
    // event replay hands it to the component once the chunk has loaded. The
    // chunk is slowed by 1.2 s, so the click waits that long. A click that
    // is not replayed leaves data-marked at "false".
    let reviewsChunkDelivered = false;

    await page.route(/\/chunk-[\w-]+\.js$/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      const isReviews = body.includes("reviews-section");

      if (isReviews) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }

      await route.fulfill({ response, body });
      reviewsChunkDelivered ||= isReviews;
    });

    await page.goto("/products/1");

    await expect(page.getByTestId("product-name")).toHaveText(
      "Mechanical Keyboard",
    );

    // The button is server-rendered: on the page before the code of its
    // component, so no handler is attached to it yet.
    await expect(page.getByTestId("reviews-mark-read")).toHaveAttribute(
      "data-marked",
      "false",
    );
    expect(reviewsChunkDelivered).toBe(false);
    await page
      .getByTestId("reviews-mark-read")
      .click({ timeout: 1000, noWaitAfter: true });

    // After the chunk loads and the block hydrates, the replayed click must
    // have flipped data-marked to "true" and the label to "All marked read".
    await expect(
      page.locator('[data-testid="reviews-mark-read"][data-marked="true"]'),
    ).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("reviews-mark-read")).toHaveText(
      /All marked read/,
    );
  });

  test("@defer (on interaction): Q&A section loads only after the placeholder is clicked", async ({
    page,
  }) => {
    // The block has no hydrate trigger, so the server sends its placeholder,
    // a button. The chunk is fetched and the qa-section component renders
    // only after the click — cheaper than (on hover) for content the user is
    // unlikely to read on every visit.
    const qaChunkLoads = trackChunkLoads(page, "qa-section");

    await page.goto("/products/1");

    await expect(page.getByTestId("qa-trigger")).toBeVisible();
    await expect(page.getByTestId("qa-section")).toHaveCount(0);

    await page.waitForLoadState("networkidle");
    expect(await qaChunkLoads()).toEqual([]);

    await page.getByTestId("qa-trigger").click();

    await expect(page.getByTestId("qa-section")).toBeVisible({
      timeout: 5000,
    });
    expect((await qaChunkLoads()).length).toBeGreaterThan(0);
  });

  test("@defer (when signal): tech details chunk loads only after the toggle signal flips to true", async ({
    page,
  }) => {
    // Predicate-based @defer is unique to Angular — the chunk loads and the
    // component renders only when the bound expression evaluates truthy.
    // Here a button toggles a signal; the @defer block reacts.
    const techChunkLoads = trackChunkLoads(page, "tech-details");

    await page.goto("/products/1");

    await expect(page.getByTestId("tech-fallback")).toBeVisible();
    await expect(page.getByTestId("tech-details")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(await techChunkLoads()).toEqual([]);

    await page.getByTestId("tech-toggle").click();

    await expect(page.getByTestId("tech-details")).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByTestId("tech-protocol")).toHaveText("USB-C 2.0");
    expect((await techChunkLoads()).length).toBeGreaterThan(0);

    // (when expr) is a ONE-SHOT trigger in Angular: once the predicate has
    // fired, the chunk is loaded and the component stays mounted even if
    // the predicate flips back to false. Verify that toggling the signal
    // off does NOT tear the component back down — this is the documented
    // Angular contract, not a bug. To get reactive show/hide, wrap the
    // component reference in a regular @if block.
    await page.getByTestId("tech-toggle").click();
    await expect(page.getByTestId("tech-details")).toBeVisible();
  });

  test("@defer (on timer): news banner appears ~1500 ms after page load without user interaction", async ({
    page,
  }) => {
    await page.goto("/products/1");

    await expect(page.getByTestId("news-fallback")).toBeVisible();

    // Banner must NOT be there before the timer fires (give a generous
    // ceiling: the timer is 1500 ms, anything before 800 ms is safe).
    await page.waitForTimeout(800);
    await expect(page.getByTestId("news-banner")).toHaveCount(0);

    await expect(page.getByTestId("news-banner")).toBeVisible({
      timeout: 3000,
    });
  });

  test("hydrate on immediate: the analytics pixel's chunk loads right after bootstrap", async ({
    page,
  }) => {
    // The block comes with the server's HTML ("the server renders the blocks
    // that have a hydrate trigger").
    const pixelChunkLoads = trackChunkLoads(page, "analytics-pixel");

    await page.goto("/products/1");

    // No interaction needed — the trigger fires as soon as the app
    // bootstraps.
    await expect(page.getByTestId("analytics-pixel")).toHaveAttribute(
      "data-product",
      "1",
    );
    await expect
      .poll(async () => (await pixelChunkLoads()).length, { timeout: 5000 })
      .toBeGreaterThan(0);
  });

  // See the note in ssr/e2e/ssr.spec.ts: per-route SSR mode (#597) is
  // declared by the `widget` route in routes.ts + loaders.ts, and no test
  // here reads the mode from the page.

  test("post-hydration loader skip (#599): client makes zero loader-driven calls under streaming SSR", async ({
    page,
  }) => {
    // Sister test to ssr/ post-hydration loader skip — verifies the
    // TransferState bridge keeps working when Angular's
    // incremental hydration + `@defer` are active. startServerRouter
    // serializes the router state before Angular creates the application,
    // and its environment initializer writes it to TransferState; on the
    // client, provideClientRouter's app initializer hydrates from it before
    // the first render — `hydrateRouter` consumes the seed without re-running
    // ssr-data-plugin's loader. /products/1 has one (`products.detail`), so a
    // client that ran it would count it.
    await page.goto("/products/1");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("product-name")).toHaveText(
      "Mechanical Keyboard",
    );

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

test.describe("a closed request prints nothing", () => {
  let running: ClosedRequestServer | undefined;

  // A test that fails or times out still stops the server's process.
  test.afterEach(async () => {
    await running?.stop();
    running = undefined;
  });

  test("requests the client closed — before Angular took them, and right after sending them — print nothing, and the server answers the next one", async () => {
    const server = await startClosedRequestServer(
      path.resolve(__dirname, ".."),
      "dist/ssr-streaming-angular-example/server/server.mjs",
    );

    running = server;

    for (const urlPath of ["/", "/products", "/products/1"]) {
      for (let index = 0; index < 5; index += 1) {
        await sendAndClose(server.port, urlPath, { hold: true });
        await sendAndClose(server.port, urlPath);
      }
    }

    const stats = await holdStats(server.port);

    // Every held request reached the app closed already. Every request closed
    // at once reached it too, and some of them closed while Angular served
    // them: their clients left during the start or the render.
    expect(stats).toMatchObject({
      held: 15,
      abortedAtHandoff: 15,
      closedAtOnce: 15,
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
