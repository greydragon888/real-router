import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Router } from "@real-router/core";

/**
 * A path added beside a registered one is refused where core refuses it (#2570).
 *
 * The tree keeps an absolute path without its `~`, so `~/x` and `/x` read alike
 * there. Under a root path, or under a parent with a path, they are two URLs.
 *
 * ⚑ Bare core is the reference, with one pair beside it: two index routes at one
 * place. Bare core lets the later one take the URL, and the plugin refuses it.
 */
interface Place {
  readonly place: string;
  readonly rootPath: string;
  readonly parent?: string;
  /** The URLs of `~/x` and `/x` there. */
  readonly urls: readonly [string, string];
}

const PLACES: readonly Place[] = [
  { place: "under a root path", rootPath: "/app", urls: ["/x", "/app/x"] },
  {
    place: "under a parent with a path",
    rootPath: "",
    parent: "p",
    urls: ["/x", "/p/x"],
  },
];

/** A router whose table holds `held` at the place. */
function routerWith(
  { rootPath, parent }: Omit<Place, "place" | "urls">,
  held: string,
  withPlugin: boolean,
): Router {
  const router = createRouter();
  const route = { name: "held", path: held };

  getPluginApi(router).setRootPath(rootPath);
  getRoutesApi(router).add(
    parent === undefined
      ? route
      : { name: parent, path: `/${parent}`, children: [route] },
  );

  if (withPlugin) {
    router.usePlugin(validationPlugin());
  }

  return router;
}

function add(router: Router, path: string, parent?: string): void {
  getRoutesApi(router).add(
    { name: "added", path },
    parent === undefined ? undefined : { parent },
  );
}

const PATHS = ["/x", "~/x", "/x?q", "~/x?q", "/:id", "~/:id", "/", "~/"];

/** The pairs of paths a router refuses at the place, as `added beside held`. */
const refusedAt = (
  place: Omit<Place, "place" | "urls">,
  withPlugin: boolean,
): string[] =>
  PATHS.flatMap((held) =>
    PATHS.filter((path) => {
      try {
        add(routerWith(place, held, withPlugin), path, place.parent);

        return false;
      } catch {
        return true;
      }
    }).map((path) => `${path} beside ${held}`),
  );

describe("a path added beside a registered one (#2570)", () => {
  it.each(PLACES)(
    "`/x` joins `~/x` $place, and each opens its own URL",
    ({ urls, ...place }) => {
      const router = routerWith(place, "~/x", true);

      add(router, "/x", place.parent);

      const prefix = place.parent === undefined ? "" : `${place.parent}.`;

      expect(
        urls.map((url) => getPluginApi(router).matchPath(url)?.name),
      ).toStrictEqual([`${prefix}held`, `${prefix}added`]);
    },
  );

  it.each(PLACES)("is refused $place where bare core refuses it", (place) => {
    const core = refusedAt(place, false);

    // The two spellings of one URL, and one URL under two names.
    expect(core).toContain("/x beside /x?q");
    expect(core).toContain("~/x beside ~/x");
    expect(refusedAt(place, true)).toStrictEqual(
      expect.arrayContaining([...core, "/ beside /"]),
    );
    expect(refusedAt(place, true)).toHaveLength(core.length + 1);
  });

  it("is refused at the top of a router with no root path, where the two are one URL", () => {
    const place = { rootPath: "" };
    const core = refusedAt(place, false);

    expect(core).toContain("/x beside ~/x");
    expect(refusedAt(place, true)).toStrictEqual(core);
  });
});
