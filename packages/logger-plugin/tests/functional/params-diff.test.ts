import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loggerPluginFactory } from "@real-router/logger-plugin";

import type { NavigationOptions, Params } from "@real-router/core";
import type { SearchParams } from "@real-router/core/types";
import type { LoggerPluginConfig } from "@real-router/logger-plugin";

/**
 * A navigation that stays on its route prints one diff line per channel that
 * changed — `params` for the path, `search` for the query — under the plugin's
 * context. A line names what changed, what appeared and what went, in that
 * order; a navigation that changes nothing, or changes the route, prints none.
 */

type Target = readonly [name: string, params?: Params, search?: SearchParams];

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
      { name: "search", path: "/search?sort&page&q" },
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

  return log.mock.calls
    .map(([line]) => String(line))
    .filter((line) => /^\[[^\]]+\] {2}/.test(line));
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
  ["another route", ["user", { id: "1" }], ["other"], []],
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

  it("the line carries the configured context", async () => {
    await expect(
      diffLines(["user", { id: "1" }], ["user", { id: "2" }], {
        context: "app",
      }),
    ).resolves.toStrictEqual(['[app]  params Changed: { id: "1" → "2" }']);
  });

  it("CONTROL: the table holds its rows", () => {
    expect(DIFFS).toHaveLength(7);
  });
});
