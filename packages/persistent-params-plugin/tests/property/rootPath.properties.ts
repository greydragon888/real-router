import { fc, test } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { cloneRouter, getPluginApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

import { arbParamName, NUM_RUNS, PARAM_NAMES } from "./helpers";

import type { Router } from "@real-router/core";

/**
 * The plugin and core both read the names a root path declares, and the plugin
 * writes among them (#3165). Whatever way the application spells its root path,
 * core reads there the application's names and the plugin's, except a name the
 * path binds as a slot, and no order of the two calls changes what it reads.
 */

/** A name as a root path may spell it; an empty place between two `&` is one core skips. */
const arbSpelledName = fc
  .tuple(
    fc.constantFrom("", " "),
    fc.constantFrom("", "debug", "page", ...PARAM_NAMES),
    fc.constantFrom("", " "),
  )
  .map((parts) => parts.join(""));

/** `mode` stands in a path as a segment and as a slot, so the two can be told apart. */
const PATHS: readonly {
  readonly path: string;
  readonly slots: readonly string[];
}[] = [
  { path: "", slots: [] },
  { path: "/app/mode", slots: [] },
  { path: "/:tenant", slots: ["tenant"] },
  { path: "/app/:mode", slots: ["mode"] },
  // A slot whose name begins with the name `lang`.
  { path: "/:language", slots: ["language"] },
  { path: "/:lang/:mode", slots: ["lang", "mode"] },
];

interface Root {
  readonly rootPath: string;
  /** The names the path binds, and the names the application declares. */
  readonly slots: readonly string[];
  readonly names: readonly string[];
}

const arbRoot: fc.Arbitrary<Root> = fc
  .record({
    at: fc.constantFrom(...PATHS),
    spelled: fc.array(arbSpelledName, { maxLength: 4 }),
  })
  // A bare `?` at the end is a form core refuses.
  .filter(({ spelled }) => spelled.length !== 1 || spelled[0] !== "")
  .map(({ at, spelled }) => ({
    slots: at.slots,
    rootPath:
      spelled.length === 0 ? at.path : `${at.path}?${spelled.join("&")}`,
    names: [...new Set(spelled.map((name) => name.trim()))].filter(
      (name) => name !== "",
    ),
  }));

const arbTracked: fc.Arbitrary<string[]> = fc.uniqueArray(arbParamName, {
  minLength: 1,
});

/** The tracked names that the root path neither declares nor binds. */
const broughtTo = (
  { names, slots }: Root,
  tracked: readonly string[],
): readonly string[] =>
  tracked.filter((name) => !names.includes(name) && !slots.includes(name));

const bare = (): Router => createRouter([{ name: "home", path: "/" }]);

const declaredIn = (router: Router): readonly string[] =>
  getPluginApi(router).getDeclaredQueryNames("home");

describe("the root path declares the application's names and the plugin's", () => {
  test.prop([arbRoot, arbTracked], { numRuns: NUM_RUNS.standard })(
    "core reads both, in either order of the two calls and on a clone, and the plugin's leave with it",
    (root, tracked) => {
      const { rootPath, names } = root;
      const brought = broughtTo(root, tracked);
      const rootFirst = bare();

      getPluginApi(rootFirst).setRootPath(rootPath);

      const removals = [
        rootFirst.usePlugin(persistentParamsPluginFactory(tracked)),
      ];
      const pluginFirst = bare();

      removals.push(
        pluginFirst.usePlugin(persistentParamsPluginFactory(tracked)),
      );
      getPluginApi(pluginFirst).setRootPath(rootPath);

      for (const router of [rootFirst, pluginFirst, cloneRouter(pluginFirst)]) {
        expect(declaredIn(router)).toStrictEqual([...names, ...brought]);
        expect(getPluginApi(router).getRootPath()).toBe(rootPath);
      }

      for (const remove of removals) {
        remove();
      }

      for (const router of [rootFirst, pluginFirst]) {
        expect(declaredIn(router)).toStrictEqual(names);
        expect(getPluginApi(router).getRootPath()).toBe(rootPath);
      }
    },
  );

  it("CONTROL — the draws hold names of both sides, and a slot named as a tracked key", async () => {
    const drawn = await fc.sample(fc.tuple(arbRoot, arbTracked), {
      numRuns: NUM_RUNS.standard,
      seed: 3165,
    });

    expect(
      drawn.some(
        ([root, tracked]) =>
          root.names.length > 0 && broughtTo(root, tracked).length > 0,
      ),
    ).toBe(true);
    expect(
      drawn.some(([{ slots }, tracked]) =>
        slots.some((name) => tracked.includes(name)),
      ),
    ).toBe(true);
  });
});
