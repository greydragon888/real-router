import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loggerPluginFactory } from "@real-router/logger-plugin";

import type { NavigationOptions, Params, State } from "@real-router/core";
import type { ParamValue, SearchParams } from "@real-router/core/types";
import type { LoggerPluginConfig } from "@real-router/logger-plugin";
import type { MockInstance } from "vitest";

/**
 * A navigation that stays on its route prints one diff line per channel that
 * changed — `params` for the path, `search` for the query — under the plugin's
 * context. A line names what changed, what appeared and what went, in that
 * order; a navigation that changes nothing, or changes the route, prints none.
 *
 * A key changed when the router tells its two values apart: a new array of the
 * same elements, or a number and the same number as text, is no change (#3171).
 */

type Target = readonly [name: string, params?: Params, search?: SearchParams];

function linesOf(log: MockInstance<typeof console.log>): string[] {
  return log.mock.calls
    .map(([line]) => String(line))
    .filter((line) => /^\[[^\]]+\] {2}/.test(line));
}

/** The diff lines the navigation `from` → `to` prints. */
async function diffLines(
  from: Target,
  to: Target,
  config?: Partial<LoggerPluginConfig>,
  options?: NavigationOptions,
): Promise<string[]> {
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "user", path: "/users/:id" },
      { name: "search", path: "/search?sort&page&q&tags" },
      { name: "item", path: "/item/:id?tab" },
      { name: "other", path: "/other" },
    ],
    { defaultRoute: "home" },
  );
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

  vi.spyOn(console, "group").mockImplementation(() => undefined);
  vi.spyOn(console, "groupEnd").mockImplementation(() => undefined);
  router.usePlugin(loggerPluginFactory(config));
  await router.start("/");
  await router.navigate(...from);
  log.mockClear();
  await router.navigate(to[0], to[1], to[2], options);
  router.stop();

  return linesOf(log);
}

/** [label, from, to, the lines] */
const DIFFS: readonly (readonly [string, Target, Target, string[]])[] = [
  [
    "a path param that changes",
    ["user", { id: "123" }],
    ["user", { id: "456" }],
    ['[logger-plugin]  params Changed: { id: "123" → "456" }'],
  ],
  [
    "a query param that appears",
    ["search", {}, { sort: "a" }],
    ["search", {}, { sort: "a", page: "2" }],
    ['[logger-plugin]  search Added: {"page":"2"}'],
  ],
  [
    "a query param that goes",
    ["search", {}, { sort: "a", page: "2" }],
    ["search", {}, { sort: "a" }],
    ['[logger-plugin]  search Removed: {"page":"2"}'],
  ],
  [
    "a change, an addition and a removal in one line",
    ["search", {}, { sort: "a", q: "x" }],
    ["search", {}, { sort: "b", page: "2" }],
    [
      '[logger-plugin]  search Changed: { sort: "a" → "b" }, Added: {"page":"2"}, Removed: {"q":"x"}',
    ],
  ],
  [
    "two changed keys",
    ["search", {}, { sort: "a", page: "1" }],
    ["search", {}, { sort: "b", page: "2" }],
    ['[logger-plugin]  search Changed: { sort: "a" → "b", page: "1" → "2" }'],
  ],
  [
    "both channels, the path first",
    ["item", { id: "1" }, { tab: "a" }],
    ["item", { id: "2" }, { tab: "b" }],
    [
      '[logger-plugin]  params Changed: { id: "1" → "2" }',
      '[logger-plugin]  search Changed: { tab: "a" → "b" }',
    ],
  ],
  [
    "a new array of the same elements",
    ["search", {}, { tags: ["a", "b"], q: "x" }],
    ["search", {}, { tags: ["a", "b"], q: "y" }],
    ['[logger-plugin]  search Changed: { q: "x" → "y" }'],
  ],
  [
    "an array of other elements",
    ["search", {}, { tags: ["a", "b"], q: "x" }],
    ["search", {}, { tags: ["a", "c"], q: "y" }],
    [
      '[logger-plugin]  search Changed: { tags: ["a","b"] → ["a","c"], q: "x" → "y" }',
    ],
  ],
  [
    "a query number and the same number as text",
    ["search", {}, { page: 1, q: "x" }],
    ["search", {}, { page: "1", q: "y" }],
    ['[logger-plugin]  search Changed: { q: "x" → "y" }'],
  ],
  [
    "a path param as text and the same number",
    ["item", { id: "1" }, { tab: "a" }],
    ["item", { id: 1 }, { tab: "b" }],
    ['[logger-plugin]  search Changed: { tab: "a" → "b" }'],
  ],
  ["another route", ["user", { id: "1" }], ["other"], []],
];

/**
 * Values a key of either channel can hold, near one another: one text in two
 * types, an element in and out of an array, an array and its reverse. An array,
 * an object and a date stand twice, as two instances of one value.
 */
const VALUES: readonly ParamValue[] = [
  1,
  "1",
  [1],
  ["1"],
  true,
  "true",
  null,
  "null",
  "a",
  ["a"],
  ["a", "b"],
  ["a", "b"],
  ["b", "a"],
  "a,b",
  ["a,b"],
  { n: 1 },
  { n: 1 },
  { n: 2 },
  new Date(0),
  new Date(0),
  new Date(1),
  "1970-01-01T00:00:00.000Z",
];

describe("logger-plugin params diff", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(DIFFS)("%s", async (_label, from, to, lines) => {
    await expect(diffLines(from, to)).resolves.toStrictEqual(lines);
  });

  it("a reload with the same params prints no diff line", async () => {
    await expect(
      diffLines(
        ["item", { id: "1" }, { tab: "a" }],
        ["item", { id: "1" }, { tab: "a" }],
        undefined,
        { reload: true },
      ),
    ).resolves.toStrictEqual([]);
  });

  it.each(["params", "search"] as const)(
    "%s: a key is listed exactly when the router tells its two values apart",
    async (channel) => {
      const router = createRouter([{ name: "page", path: "/" }]);
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const show = (key: ParamValue): Promise<State> =>
        router.navigate(
          "page",
          channel === "params" ? { key } : {},
          channel === "search" ? { key } : {},
          { reload: true },
        );
      const printed: string[][] = [];
      const told: string[][] = [];

      vi.spyOn(console, "group").mockImplementation(() => undefined);
      vi.spyOn(console, "groupEnd").mockImplementation(() => undefined);
      router.usePlugin(loggerPluginFactory());
      await router.start("/");

      for (const from of VALUES) {
        for (const to of VALUES) {
          const before = await show(from);

          log.mockClear();

          const after = await show(to);
          const line = `[logger-plugin]  ${channel} Changed: { key: ${JSON.stringify(from)} → ${JSON.stringify(to)} }`;

          printed.push(linesOf(log));
          told.push(router.areStatesEqual(before, after, false) ? [] : [line]);
        }
      }

      router.stop();

      expect(new Set(told.map((lines) => lines.length))).toStrictEqual(
        new Set([0, 1]),
      );
      expect(printed).toStrictEqual(told);
    },
  );

  it("the line carries the configured context", async () => {
    await expect(
      diffLines(["user", { id: "1" }], ["user", { id: "2" }], {
        context: "app",
      }),
    ).resolves.toStrictEqual(['[app]  params Changed: { id: "1" → "2" }']);
  });

  it("CONTROL: the tables hold their rows", () => {
    expect(DIFFS).toHaveLength(11);
    expect(VALUES).toHaveLength(22);
  });
});
