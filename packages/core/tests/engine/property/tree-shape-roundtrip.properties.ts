import { fc, test } from "@fast-check/vitest";

import { getPluginApi } from "../../../src/api";
import { createRouter } from "../../../src/createRouter";
import { NUM_RUNS } from "./helpers";

/**
 * The URL a router BUILDS matches back to the route that built it — over
 * generated TREE SHAPES, not generated param values (#2002).
 *
 * ⚠ This axis was the blind spot that let #1996 and #2002 both ship. The
 * existing round-trip properties (`roundtrip.properties.ts`,
 * `inverse-half.properties.ts`) assert the same invariant and are GREEN on the
 * broken code, because their generator varies param VALUES over fixed,
 * hand-written trees — fifteen route paths across the fixtures, not one of them
 * ending in a trailing slash. #2002 lived in how paths COMPOSE, and nothing
 * varied composition.
 *
 * ⚑ Measured, both directions: against the pre-#2002 build this reports **1227
 * violations in 3000 shapes** (41 % of the space) and shrinks to the minimal
 * counterexample `/s0/ > /s1` building `/s0//s1`; on this branch it is green.
 * Three audit rounds found six of those shapes by hand; the generator found the
 * class in one run.
 *
 * ⚑ **The precondition is AMBIGUITY, and it is computed rather than assumed.**
 * A round-trip cannot hold where two routes claim one URL — `matchPath` must
 * answer with exactly one of them, and which one is a different contract. So the
 * property builds every route in the tree first and asserts only for the URLs
 * that exactly ONE route produces.
 *
 * ⚠ Written first as "exclude absolute (`~`) segments", which was the wrong
 * shape of exclusion: `~` is a supported, documented path format (`engine/
 * ARCHITECTURE.md`, "Absolute with tilde — override parent path"), so excluding
 * it left a supported format ungenerated — the very blind spot this file exists
 * to close. Absolutes are generated here; what removes the noise instead is the
 * per-segment static discriminator in `segPath`, which makes a tree unambiguous
 * BY CONSTRUCTION rather than filtering ambiguity afterwards.
 *
 * ⚑ Removing that exclusion is what found #2006 — `buildPath` ignores the root
 * path for an absolute route while `matchPath` strips it, so an absolute SPLAT
 * whose value puts the mount segment at the front builds an href the router then
 * refuses (mount `/app`, `~/*rest`, `rest="app/docs"` -> `undefined`).
 *
 * ⚠ **That shape is NOT generated here any more, and this note is the gap.** The
 * discriminator prefixes every segment, so an absolute splat now builds
 * `/d2/...` and can no longer collide with a mount point. A skip pointing at
 * #2006 was added and then removed as DEAD — measured, the suite is green
 * without it. #2006 needs its own regression cell; do not read this property as
 * covering it.
 */

interface Seg {
  readonly kind: "static" | "param" | "splat" | "index";
  readonly slash: boolean;
  readonly query: boolean;
  readonly absolute: boolean;
}

const arbSegment: fc.Arbitrary<Seg> = fc.record({
  kind: fc.constantFrom("static", "param", "splat", "index"),
  // The term that matters: a path written WITH a trailing slash must behave
  // exactly like the same path written without one.
  slash: fc.boolean(),
  query: fc.boolean(),
  absolute: fc.boolean(),
});

const arbTree = fc.array(arbSegment, { minLength: 1, maxLength: 4 });

// The root path is a junction like any other, and the severest form of #2002
// lived here: a trailing slash on the mount point made EVERY route unmatchable.
const arbRoot = fc.constantFrom("", "/app", "/app/", "/", "/a/b/");

// Under "strict" a path with a trailing slash and the one without are two URLs,
// so a page and its index route at "/" print one each (#3520). Under the other
// modes the two print one URL.
const arbTrailingSlash = fc.constantFrom(
  "preserve",
  "strict",
  "never",
  "always",
);

const PLAIN: Seg = {
  kind: "static",
  slash: false,
  query: false,
  absolute: false,
};

/** The page and its index route of the comment above: few drawn trees hold them. */
const PAGE_AND_INDEX: Seg[] = [PLAIN, { ...PLAIN, kind: "index", slash: true }];

function segPath(segments: readonly Seg[], depth: number): string {
  const segment = segments[depth];
  const tail = segment.slash ? "/" : "";
  const query = segment.query ? `?q${depth}` : "";

  // An index route adds no segment, whichever way its path is written: "", "/",
  // "?q0", and "~" for one at the top of the table (#3518). Registration refuses
  // "~" below a param, which it would drop (#2570), and below another page at
  // "/" (#3381).
  if (segment.kind === "index") {
    const absolute =
      segment.absolute &&
      depth > 0 &&
      segments
        .slice(0, depth)
        .every(({ kind }) => kind !== "param" && kind !== "index");

    return `${absolute ? "~" : ""}${tail}${query}`;
  }

  const BODY = {
    static: `s${depth}`,
    param: `:p${depth}`,
    splat: `*w${depth}`,
  } as const;

  // ⚑ Every segment carries a UNIQUE STATIC discriminator (`d${depth}`), and
  // that is what makes the invariant assertable rather than a filter applied
  // afterwards. Without it a generated tree is routinely ambiguous BY DESIGN —
  // `/:p0/:p1` matches any two segments, so it swallows what `/*w2` builds; an
  // absolute descendant ignores its ancestors, so it lands on their URLs. In
  // those trees several routes legitimately match one URL and `matchPath`
  // answering with one of them is correct, so there is no round-trip to assert.
  // Filtering by what routes BUILD cannot see it — the competition is between
  // what one route builds and what ANOTHER matches. A distinct static prefix
  // removes pattern overlap at the source and leaves the axes this property is
  // about — trailing slash, absolute marker, query declaration, nesting depth —
  // fully generated.
  const absolute = segment.absolute && depth > 0;
  const marker = absolute ? "~" : "";
  // An absolute path repeats every param bound above it: registration refuses
  // one that leaves a param out (#2570), and a refused tree is judged by nothing.
  const repeated = segments
    .slice(0, absolute ? depth : 0)
    .map(({ kind }, above) => (kind === "param" ? `:p${above}/` : ""))
    .join("");

  return `${marker}/d${depth}/${repeated}${BODY[segment.kind]}${tail}${query}`;
}

/**
 * Which route OWNS a URL that several routes build.
 *
 * ⚑ The INDEX child wins, and that is the CONTRACT rather than an observation:
 * `SegmentMatcher` asks the index child of a trie node before the node's own
 * route (`endpointOf`), so where a parent and its index child claim one URL the
 * match must be the index.
 *
 * ⚠ Written first as "the DEEPEST claimant wins", which is STRONGER than the
 * contract and was green only because this generator rarely produces the
 * disagreeing shape: a non-index descendant — an absolute one landing on an
 * ancestor's URL — is deeper without being a slash child, and nothing promises
 * it wins. Asserting an observation instead of the contract is how a property
 * stops being one.
 *
 * Everything else stays CONTESTED: several routes claiming one URL with no index
 * relation is an ambiguous tree, and which one `matchPath` answers with is a
 * specificity question this property does not own — but it is no longer a
 * question nobody owns. INVARIANTS #27 states it, and
 * `matcher-precedence-2011.test.ts` pins it by table over the four contests in
 * both declaration orders (#2011). The skip stays: a property that generated a
 * contest would be re-deriving that table on random trees, and the contract is
 * sharper stated once than sampled.
 */
function resolveOwners(
  built: ReadonlyMap<string, string>,
  segments: readonly Seg[],
): { owner: Map<string, string>; contested: Set<string> } {
  const owner = new Map<string, string>();
  const contested = new Set<string>();

  for (const [name, url] of built) {
    const held = owner.get(url);

    if (held === undefined) {
      owner.set(url, name);
      continue;
    }

    const heldDepth = held.split(".").length;
    const nameDepth = name.split(".").length;
    const shallowDepth = Math.min(heldDepth, nameDepth);
    const deepDepth = Math.max(heldDepth, nameDepth);
    const deeper = heldDepth < nameDepth ? name : held;

    if (
      deepDepth === shallowDepth + 1 &&
      segments[deepDepth - 1]?.kind === "index"
    ) {
      owner.set(url, deeper);
    } else {
      contested.add(url);
    }
  }

  return { owner, contested };
}

describe("Tree-shape roundtrip properties (#2002)", () => {
  test.prop([arbTree, arbRoot, fc.boolean(), arbTrailingSlash], {
    numRuns: NUM_RUNS.thorough,
    examples: [[PAGE_AND_INDEX, "", false, "strict"]],
  })(
    "a URL the router builds starts with a slash and matches back to the route that built it",
    (segments, rootPath, withQuery, trailingSlash) => {
      const paths = segments.map((_segment, index) => segPath(segments, index));

      let definition: Record<string, unknown> = {
        name: `n${segments.length - 1}`,
        path: paths[segments.length - 1],
      };

      for (let index = segments.length - 2; index >= 0; index -= 1) {
        definition = {
          name: `n${index}`,
          path: paths[index],
          children: [definition],
        };
      }

      let router;

      try {
        router = createRouter([definition as never], { trailingSlash });

        if (rootPath !== "") {
          getPluginApi(router).setRootPath(rootPath);
        }
      } catch (error) {
        // An index under a splat parent carries no invariant. Any other refusal
        // would leave its trees judged by nothing, so it fails here.
        if (!(error as Error).message.includes("under the splat parent")) {
          throw error;
        }

        return;
      }

      const params: Record<string, string> = {};
      // Every route gets a value for each query key of the tree, or none does: a
      // key that a route does not declare prints as well, so an index child and
      // the route above it print one URL.
      const search: Record<string, string> = {};

      segments.forEach((segment, index) => {
        if (segment.kind === "param") {
          params[`p${index}`] = "v";
        } else if (segment.kind === "splat") {
          params[`w${index}`] = "a/b";
        }

        if (segment.query && withQuery) {
          search[`q${index}`] = "v";
        }
      });

      // Build EVERY route first: a URL two routes claim carries no round-trip.
      const built = new Map<string, string>();
      const claims = new Map<string, number>();

      for (let depth = 0; depth < segments.length; depth += 1) {
        const name = segments
          .slice(0, depth + 1)
          .map((_, index) => `n${index}`)
          .join(".");

        const url = router.buildPath(name, params, search);

        expect(url, `${paths.join(" > ")} built "${url}"`).toMatch(/^\//);

        built.set(name, url);
        claims.set(url, (claims.get(url) ?? 0) + 1);
      }

      // ⚠ A NON-FINAL splat has no round-trip to assert, and that is #1568's
      // documented contract rather than a shape being dodged: such a splat
      // "matches empty and `buildPath` omits it", so the URL a route builds
      // deliberately does not carry its full pattern. Measured, this is the one
      // term that makes the invariant inapplicable once absolute segments are
      // generated — `/*w0 > /s1` round-trips on its own, `/p > /s1 > ~/:p2`
      // round-trips on its own, and only the two together let a sibling take the
      // shortened URL.
      const lastSplat = segments.findLastIndex(
        (segment) => segment.kind === "splat",
      );

      if (lastSplat !== -1 && lastSplat !== segments.length - 1) {
        return;
      }

      const { owner, contested } = resolveOwners(built, segments);

      for (const [url, name] of owner) {
        if (contested.has(url)) {
          continue;
        }

        const matched = getPluginApi(router).matchPath(url) as
          { name: string } | undefined;

        expect(matched, `${paths.join(" > ")} built ${url}`).toBeDefined();
        expect(matched?.name, `${paths.join(" > ")} built ${url}`).toBe(name);
      }
    },
  );
});
