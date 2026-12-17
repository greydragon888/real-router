import { spawn } from "node:child_process";
import { connect } from "node:net";
import path from "node:path";

import { expect, test } from "@playwright/test";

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

/**
 * The built server behind e2e/closed-request-server.mjs, in a process of its
 * own, so that everything it writes is captured.
 */
interface ClosedRequestServer {
  readonly port: number;
  readonly alive: () => boolean;
  /** Everything the process wrote, less its `listening` line. */
  readonly output: () => string;
  /** Stops the process if it runs, and waits until its output is read. */
  readonly stop: () => Promise<void>;
}

/** What closed-request-server.mjs answers on `GET /__hold/stats`. */
interface HoldStats {
  held: number;
  abortedAtHandoff: number;
  closedAtOnce: number;
  closedInsideAngular: number;
}

const LISTENING_LINE = /^listening (\d+)\n/m;

async function startClosedRequestServer(
  serverModule: string,
): Promise<ClosedRequestServer> {
  const exampleRoot = path.resolve(__dirname, "..");
  const child = spawn(
    process.execPath,
    [
      path.join(exampleRoot, "e2e", "closed-request-server.mjs"),
      path.join(exampleRoot, serverModule),
    ],
    {
      cwd: exampleRoot,
      // Express prints the error `next(error)` passes it unless NODE_ENV is
      // "test".
      env: { ...process.env, NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let stdout = "";
  let stderr = "";
  const closed = new Promise<void>((resolve) => {
    child.once("close", () => {
      resolve();
    });
  });
  const running = () => child.exitCode === null && child.signalCode === null;
  const stop = async () => {
    if (running()) {
      child.kill();
    }

    await closed;
  };

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });

  try {
    const port = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(
            `the server did not listen within 10 s:\n${stdout}${stderr}`,
          ),
        );
      }, 10_000);

      child.stdout.on("data", () => {
        const listening = LISTENING_LINE.exec(stdout);

        if (listening) {
          clearTimeout(timer);
          resolve(Number(listening[1]));
        }
      });
      child.once("exit", (code, signal) => {
        clearTimeout(timer);
        reject(
          new Error(
            `the server exited (${code ?? signal}) before it listened:\n${stdout}${stderr}`,
          ),
        );
      });
    });

    return {
      port,
      alive: running,
      output: () => stdout.replace(LISTENING_LINE, "") + stderr,
      stop,
    };
  } catch (error) {
    await stop();

    throw error;
  }
}

/**
 * Sends `GET <urlPath>` on a connection of its own and closes the connection
 * once `closeWhen` settles — at once by default, and then the request carries
 * the header closed-request-server.mjs counts. With `hold`, it carries the
 * header that server holds instead.
 */
function sendAndClose(
  port: number,
  urlPath: string,
  {
    hold = false,
    closeWhen,
  }: { hold?: boolean; closeWhen?: Promise<unknown> } = {},
): Promise<void> {
  const marker = hold
    ? "x-hold-until-closed: 1\r\n"
    : closeWhen === undefined
      ? "x-closed-at-once: 1\r\n"
      : "";

  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(
        `GET ${urlPath} HTTP/1.1\r\nHost: localhost\r\nAccept: text/html\r\n` +
          marker +
          "Connection: close\r\n\r\n",
        () => {
          const close = () => {
            socket.destroy();
          };

          if (closeWhen === undefined) {
            close();
          } else {
            closeWhen.then(close, close);
          }
        },
      );
    });

    socket.on("error", () => {});
    socket.on("close", () => {
      resolve();
    });
  });
}

/** `GET <urlPath>`, read to the end: the status code and the raw body. */
function httpGet(
  port: number,
  urlPath: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let response = "";
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(
        `GET ${urlPath} HTTP/1.1\r\nHost: localhost\r\nAccept: text/html\r\nConnection: close\r\n\r\n`,
      );
    });

    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      response += chunk;
    });
    socket.on("error", reject);
    socket.on("close", () => {
      resolve({
        status: Number(response.slice(9, 12)),
        body: response.slice(response.indexOf("\r\n\r\n") + 4),
      });
    });
  });
}

async function holdStats(port: number): Promise<HoldStats> {
  return JSON.parse((await httpGet(port, "/__hold/stats")).body) as HoldStats;
}

test.describe("a closed request prints nothing", () => {
  let running: ClosedRequestServer | undefined;

  // A test that fails or times out still stops the server's process.
  test.afterEach(async () => {
    await running?.stop();
    running = undefined;
  });

  test("requests the client closed — before the server took them, and right after sending them — print nothing, and the server answers the next one", async () => {
    const server = await startClosedRequestServer(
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
