import { createRouter } from "@real-router/core";
import { hydrateRouter } from "@real-router/ssr-utils";
import { afterEach, describe, expect, it } from "vitest";

import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import {
  getDeferBootstrapScript,
  injectDeferredScripts,
} from "@real-router/ssr-data-plugin/server";

import {
  deferPage,
  resetDeferPage,
  runPageScript,
  settledNow,
} from "../helpers";

import type { Router } from "@real-router/core";
import type { InjectDeferredScriptsOptions } from "@real-router/ssr-data-plugin/server";

/**
 * The deferred transport end to end: `injectDeferredScripts` streams a settle
 * script per value, the page runs the bootstrap and each script as a browser
 * does, and a router hydrated with the deferred keys hands out the promise each
 * script settles.
 */

const routes = [{ name: "products", path: "/products" }];

const mounted: Router[] = [];

/** A client router on this page, hydrated from a payload that defers `keys`. */
async function hydrated(
  keys: readonly string[],
): Promise<Record<string, Promise<unknown>>> {
  const router = createRouter(routes);

  mounted.push(router);
  router.usePlugin(ssrDataPluginFactory({ products: () => () => ({}) }));
  await hydrateRouter(
    router,
    JSON.stringify({
      name: "products",
      params: {},
      search: {},
      path: "/products",
      context: { data: {}, ssrDataDeferredKeys: keys },
    }),
  );

  return router.getState()!.context.ssrDataDeferred!;
}

/**
 * The script bodies of what `injectDeferredScripts` streams for `deferred`
 * after an empty page, bootstrap left out, split where an HTML parser ends a
 * script: at the first `</script>`.
 */
async function settleScripts(
  deferred: Record<string, Promise<unknown>>,
  options: InjectDeferredScriptsOptions = {},
): Promise<string[]> {
  const html = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.close();
    },
  });
  const text = await new Response(
    injectDeferredScripts(html, deferred, { ...options, bootstrap: false }),
  ).text();

  return [...text.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => code,
  );
}

/**
 * What the page's promise for `key` settles with once the bootstrap and the
 * settle scripts streamed for `value` run.
 */
async function delivered(
  key: string,
  value: Promise<unknown>,
  options: InjectDeferredScriptsOptions = {},
): Promise<{ scripts: string[]; settled: unknown }> {
  const scripts = await settleScripts({ [key]: value }, options);
  const deferred = await hydrated([key]);

  runPageScript(getDeferBootstrapScript());

  for (const code of scripts) {
    runPageScript(code);
  }

  const outcome = await settledNow(deferred[key]);
  const settled =
    typeof outcome === "object" && "rejected" in outcome
      ? {
          rejected: {
            name: (outcome.rejected as Error).name,
            message: (outcome.rejected as Error).message,
          },
        }
      : outcome;

  return { scripts, settled };
}

const LINE_SEPARATOR = String.fromCodePoint(0x20_28);
const PARAGRAPH_SEPARATOR = String.fromCodePoint(0x20_29);

describe("the deferred transport, from the server stream to the page", () => {
  afterEach(() => {
    for (const router of mounted.splice(0)) {
      router.dispose();
    }

    resetDeferPage();
  });

  describe("a hydrated router's deferred promise", () => {
    it("stays pending until its settle script runs", async () => {
      const deferred = await hydrated(["reviews"]);

      await expect(settledNow(deferred.reviews)).resolves.toBe("pending");
    });

    it("rejects with the name and message of the error the server's value failed with", async () => {
      const failure = new Error("503 unavailable");

      failure.name = "FetchError";

      await expect(
        delivered("reviews", Promise.reject(failure)),
      ).resolves.toMatchObject({
        settled: {
          rejected: { name: "FetchError", message: "503 unavailable" },
        },
      });
    });

    it('rejects with "deferred error" when the error payload carries no message', async () => {
      await expect(
        delivered("reviews", Promise.reject(new Error("lost")), {
          serializeError: () => "{}",
        }),
      ).resolves.toMatchObject({
        settled: { rejected: { message: "deferred error" } },
      });
    });
  });

  describe("getDeferBootstrapScript", () => {
    it("installs the registry once: running it again keeps the same registry", () => {
      const script = getDeferBootstrapScript();

      runPageScript(script);
      const first = deferPage.__rrDeferRegistry__;

      runPageScript(script);

      expect(first).toBeInstanceOf(Map);
      expect(deferPage.__rrDeferRegistry__).toBe(first);
    });

    it("does not throw in non-DOM environments (uses globalThis fallback chain)", () => {
      expect(() => {
        runPageScript(getDeferBootstrapScript());
      }).not.toThrow();
    });

    it("has no arrow function and no template literal (legacy browsers run it untranspiled)", () => {
      expect(getDeferBootstrapScript()).not.toMatch(/=>|`/);
    });
  });

  describe("a settle script survives the HTML parser and the JS parser", () => {
    it("spells the key and the value as escaped JS string literals", async () => {
      await expect(
        settleScripts({ "k<>&": Promise.resolve("a<b>&c") }),
      ).resolves.toStrictEqual([
        String.raw`__rrDefer__("k\u003c\u003e\u0026","\"a\u003cb\u003e\u0026c\"")`,
      ]);
    });

    it("spells a failed value as __rrDeferError__", async () => {
      await expect(
        settleScripts(
          { k: Promise.reject(new Error("boom")) },
          { serializeError: () => '{"message":"boom"}' },
        ),
      ).resolves.toStrictEqual([
        String.raw`__rrDeferError__("k","{\"message\":\"boom\"}")`,
      ]);
    });

    it.each([
      ["a plain key", "reviews", { count: 3 }],
      ["a closing script tag in the value", "k", "foo</script>bar"],
      ["an upper-case closing script tag", "k", "foo</SCRIPT>bar"],
      [
        "markup that would open a script of its own",
        "k",
        { evil: "</script><script>alert(1)</script>", n: 42 },
      ],
      [
        "a closing script tag in the key",
        '");alert(1);//</script><script>alert(2)</script>',
        "v",
      ],
      ["a quote in the key", 'weird"key', "v"],
      ["an empty key", "", "v"],
      ["U+2028 in the value", "k", `a${LINE_SEPARATOR}b`],
      ["U+2029 in the key", `k${PARAGRAPH_SEPARATOR}`, "v"],
      [
        "unicode beside markup",
        "k",
        "\u043A\u043B\u044E\u0447-\u00E9-\uD83D\uDE80-</script>-&-</SCRIPT>",
      ],
      ["NUL", "k", `before\u0000after`],
    ])(
      "%s: one script, no raw markup character in it, and the page gets the value",
      async (_case, key, value) => {
        const { scripts, settled } = await delivered(
          key,
          Promise.resolve(value),
        );

        expect({
          scripts: scripts.length,
          markup: scripts.filter(
            (code) => /[<>&]/u.test(code) || code.includes("\u0000"),
          ),
          settled,
        }).toStrictEqual({
          scripts: 1,
          markup: [],
          settled: { resolved: value },
        });
      },
    );

    it("escapes U+2028 and U+2029 as \\u2028 and \\u2029", async () => {
      const [script] = await settleScripts({
        [`k${LINE_SEPARATOR}`]: Promise.resolve(`v${PARAGRAPH_SEPARATOR}`),
      });

      expect(script).toBe(String.raw`__rrDefer__("k\u2028","\"v\u2029\"")`);
    });

    it("delivers a ~10 MiB value whole", async () => {
      const big = "x".repeat(10 * 1024 * 1024);

      await expect(delivered("k", Promise.resolve(big))).resolves.toMatchObject(
        { settled: { resolved: big } },
      );
    });

    it("delivers a ~100 KB key whole", async () => {
      const bigKey = "k".repeat(100 * 1024);

      await expect(
        delivered(bigKey, Promise.resolve("v")),
      ).resolves.toMatchObject({ settled: { resolved: "v" } });
    });
  });

  // A JavaScript caller's serializer is not held to `string | undefined`. What
  // it returns is spelled as JSON when it has a JSON form and as `null` when it
  // has none, so the script always parses and the page's promise settles.
  describe("a serializer that returns something other than a string", () => {
    const circular: Record<string, unknown> = {};

    circular.self = circular;

    it.each([
      ["a number", 42, 42],
      ["a boolean", true, true],
      ["null", null, null],
      ["a BigInt", 1n, null],
      ["a symbol", Symbol("x"), null],
      ["a function", () => 1, null],
      ["a circular object", circular, null],
    ])(
      "%s: the page's value is its JSON form, or null",
      async (_case, returned, expected) => {
        await expect(
          delivered("k", Promise.resolve("v"), {
            serialize: () => returned as unknown as string,
          }),
        ).resolves.toMatchObject({ settled: { resolved: expected } });
      },
    );

    it('an error serializer that returns a BigInt: the page\'s promise rejects with "deferred error"', async () => {
      await expect(
        delivered("k", Promise.reject(new Error("boom")), {
          serializeError: () => 1n as unknown as string,
        }),
      ).resolves.toMatchObject({
        settled: { rejected: { message: "deferred error" } },
      });
    });
  });
});
