import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import type { APIRequestContext, Page } from "@playwright/test";

const exampleRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const STORE_STATE = /window\.__STORE_STATE__=(.*?)<\/script>/s;

/** The store snapshot a server page carries for the client entry. */
function storeSnapshot(html: string): Record<string, unknown> {
  const match = STORE_STATE.exec(html);

  if (match?.[1] === undefined) {
    throw new Error("the page carries no store snapshot");
  }

  return JSON.parse(match[1]) as Record<string, unknown>;
}

interface Outcomes {
  closed: number;
  failed: number;
  pending: number;
}

async function outcomes(request: APIRequestContext): Promise<Outcomes> {
  const response = await request.get("/__bench/outcomes");

  return (await response.json()) as Outcomes;
}

/** Every request the page makes to the JSON API, as `pathname + search`. */
function apiRequests(page: Page): string[] {
  const seen: string[] = [];

  page.on("request", (request) => {
    const url = new URL(request.url());

    if (url.pathname.startsWith("/api/")) {
      seen.push(url.pathname + url.search);
    }
  });

  return seen;
}

test.describe("the server waits for the store", () => {
  test("the server's HTML carries the data the store loaded", async ({
    request,
  }) => {
    const response = await request.get("/products");
    const html = await response.text();

    expect(response.status()).toBe(200);
    expect(html).toContain("Laptop");
    expect(html).not.toContain("Loading products");
    expect(Object.keys(storeSnapshot(html))).toStrictEqual(["products"]);
  });

  test("each request has its own store: two overlapping requests, each snapshot with its own route's data only", async ({
    request,
  }) => {
    // The list loads for 600 ms and one product for 100 ms: the product page
    // renders while the list's load is still running.
    const finished: string[] = [];
    const [listHtml, productHtml] = await Promise.all([
      request.get("/products").then(async (response) => {
        finished.push("/products");

        return response.text();
      }),
      request.get("/products/2").then(async (response) => {
        finished.push("/products/2");

        return response.text();
      }),
    ]);

    expect(finished).toStrictEqual(["/products/2", "/products"]);
    expect(Object.keys(storeSnapshot(listHtml))).toStrictEqual(["products"]);
    expect(Object.keys(storeSnapshot(productHtml))).toStrictEqual([
      "product:2",
    ]);
  });

  test("a hook that throws leaves the server answering the next request", async ({
    request,
  }) => {
    const broken = await request.get("/broken");

    expect(broken.status()).toBe(200);
    expect(await broken.text()).toContain('data-testid="broken"');

    const next = await request.get("/products");

    expect(next.status()).toBe(200);
    expect(await next.text()).toContain("Laptop");
  });
});

test.describe("a closed request is not rendered", () => {
  test("a request closed while its store waits is not rendered, and render() does not throw", async ({
    request,
    baseURL,
  }) => {
    const before = await outcomes(request);
    const client = new AbortController();
    const page = fetch(`${baseURL}/report`, { signal: client.signal });

    // `pending` counts the request from the task that took it, and `start()`
    // settles within that task: from the next request on, it waits for its
    // store, which the report keeps busy past the budget.
    // A short interval: the close has to reach the server within the budget.
    await expect
      .poll(async () => (await outcomes(request)).pending, { intervals: [20] })
      .toBe(before.pending + 1);

    client.abort();
    await expect(page).rejects.toThrow();

    await expect
      .poll(async () => (await outcomes(request)).pending)
      .toBe(before.pending);

    expect(await outcomes(request)).toStrictEqual({
      closed: before.closed + 1,
      failed: before.failed,
      pending: before.pending,
    });
  });

  test("the server entry, given a request that is closed already, renders nothing and writes nothing", () => {
    // The built server entry, called in a Node process of its own so that
    // everything it writes is captured.
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `const { render } = await import("./dist/server/entry-server.js");
const result = await render("/products", { signal: AbortSignal.abort() });
process.stdout.write(result === undefined ? "undefined" : "a page");`,
      ],
      { cwd: exampleRoot, encoding: "utf8" },
    );

    expect({
      status: run.status,
      stdout: run.stdout,
      stderr: run.stderr,
    }).toStrictEqual({ status: 0, stdout: "undefined", stderr: "" });
  });

  test("a close ends the wait for the store: the loads stop, and render() returns long before the budget", () => {
    // `/report` loads for longer than the budget, and the client goes away
    // 50 ms in. A load that ignored the close would hold the wait until the
    // budget; one that settled on the close but ran on would leave its timer
    // behind — the catalog's delay is a timer.
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `const { render, STORE_BUDGET_MS } = await import("./dist/server/entry-server.js");
const client = new AbortController();
setTimeout(() => client.abort(), 50);
const started = performance.now();
const result = await render("/report", { signal: client.signal });
const ms = performance.now() - started;
const timers = process.getActiveResourcesInfo().filter((resource) => resource === "Timeout").length;
process.stdout.write(JSON.stringify({ result: result === undefined ? "undefined" : "a page", ms, budget: STORE_BUDGET_MS, timers }));`,
      ],
      { cwd: exampleRoot, encoding: "utf8" },
    );

    expect({ status: run.status, stderr: run.stderr }).toStrictEqual({
      status: 0,
      stderr: "",
    });

    const outcome = JSON.parse(run.stdout) as {
      result: string;
      ms: number;
      budget: number;
      timers: number;
    };

    expect(
      {
        result: outcome.result,
        timers: outcome.timers,
        longBeforeTheBudget: outcome.ms < outcome.budget / 2,
      },
      `render() returned after ${Math.round(outcome.ms)} ms`,
    ).toStrictEqual({
      result: "undefined",
      timers: 0,
      longBeforeTheBudget: true,
    });
  });
});

test.describe("the browser starts from the server's snapshot", () => {
  test("hydration requests nothing the server sent; a later navigation loads in the browser", async ({
    page,
  }) => {
    const requested = apiRequests(page);
    const consoleErrors: string[] = [];

    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });

    await page.goto("/products");
    await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
    await expect(page.getByTestId("products")).toContainText("Laptop");

    expect(requested).toStrictEqual([]);
    expect(consoleErrors).toStrictEqual([]);

    await page.getByRole("link", { name: "Keyboard" }).click();

    await expect(page.getByTestId("product")).toContainText("Keyboard");
    expect(requested).toStrictEqual(["/api/products/2"]);
  });

  test("a route that missed the server's budget is loaded by the browser", async ({
    page,
    request,
  }) => {
    const html = await (await request.get("/report")).text();

    expect(html).toContain("Loading report");
    expect(storeSnapshot(html)).toStrictEqual({});

    const requested = apiRequests(page);

    await page.goto("/report");
    await expect(page.getByTestId("report")).toContainText("42");

    expect(requested).toStrictEqual(["/api/report?period=week"]);
  });

  test("a load that lands before hydration does not change what hydration renders", async ({
    page,
  }) => {
    const pageErrors: string[] = [];

    page.on("pageerror", (error) => {
      pageErrors.push(error.message);
    });

    // The browser's report load answers within the task that starts it, as
    // a client-side cache would: the store holds the report before React
    // hydrates a page the server sent without it.
    await page.addInitScript(() => {
      const networkFetch = globalThis.fetch.bind(globalThis);
      const report = { period: "week", orders: 42, revenue: 18_310 };

      globalThis.fetch = async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);

        return url.includes("/api/report")
          ? Response.json(report)
          : networkFetch(input, init);
      };
    });

    await page.goto("/report");
    await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
    await expect(page.getByTestId("report")).toContainText("42");

    expect(pageErrors).toStrictEqual([]);
  });
});
