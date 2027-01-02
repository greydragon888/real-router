import { runInNewContext } from "node:vm";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { getStaticPaths } from "@real-router/ssr-utils";

import type { QueryParamsOptions, SearchParams } from "@real-router/core/types";
import type { StaticPathEntry } from "@real-router/ssr-utils";

function makeRouter(routes: Parameters<typeof createRouter>[0]) {
  return createRouter(routes, { allowNotFound: true });
}

describe("getStaticPaths", () => {
  it("should return paths for static leaf routes", async () => {
    const router = makeRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ]);

    const paths = await getStaticPaths(router);

    expect(paths).toStrictEqual(["/", "/about"]);

    router.dispose();
  });

  it("lists a page with an empty path at '/' (#3518)", async () => {
    const router = makeRouter([
      { name: "home", path: "" },
      { name: "about", path: "/about" },
    ]);

    await expect(getStaticPaths(router)).resolves.toStrictEqual([
      "/",
      "/about",
    ]);

    router.dispose();
  });

  it("should return paths for nested leaf routes only", async () => {
    const router = makeRouter([
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [
          { name: "list", path: "/" },
          { name: "profile", path: "/:id" },
        ],
      },
    ]);

    const paths = await getStaticPaths(router, {
      "users.profile": async () => [{ params: { id: "1" } }],
    });

    expect(paths).toStrictEqual(["/", "/users", "/users/1"]);

    router.dispose();
  });

  it("should expand dynamic routes via entries", async () => {
    const router = makeRouter([{ name: "posts", path: "/posts/:slug" }]);

    const paths = await getStaticPaths(router, {
      posts: async () => [
        { params: { slug: "hello" } },
        { params: { slug: "world" } },
      ],
    });

    expect(paths).toStrictEqual(["/posts/hello", "/posts/world"]);

    router.dispose();
  });

  it("rejects with the error an entries function rejects with", async () => {
    const router = makeRouter([{ name: "posts", path: "/posts/:slug" }]);
    const failure = new Error("the CMS is down");

    await expect(
      getStaticPaths(router, {
        posts: () => Promise.reject(failure),
      }),
    ).rejects.toBe(failure);

    router.dispose();
  });

  it("should return empty array for router with no routes", async () => {
    const router = makeRouter([]);

    const paths = await getStaticPaths(router);

    expect(paths).toStrictEqual([]);

    router.dispose();
  });

  it("should handle entries returning empty array", async () => {
    const router = makeRouter([{ name: "posts", path: "/posts/:slug" }]);

    const paths = await getStaticPaths(router, {
      posts: async () => [],
    });

    expect(paths).toStrictEqual([]);

    router.dispose();
  });

  it("should work without entries parameter", async () => {
    const router = makeRouter([{ name: "home", path: "/" }]);

    const paths = await getStaticPaths(router);

    expect(paths).toStrictEqual(["/"]);

    router.dispose();
  });

  it("should skip parent routes and only include leaves", async () => {
    const router = makeRouter([
      {
        name: "a",
        path: "/a",
        children: [
          {
            name: "b",
            path: "/b",
            children: [{ name: "c", path: "/c" }],
          },
        ],
      },
    ]);

    const paths = await getStaticPaths(router);

    expect(paths).toStrictEqual(["/a/b/c"]);

    router.dispose();
  });

  it("should handle mixed static and dynamic routes", async () => {
    const router = makeRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "blog", path: "/blog/:slug" },
    ]);

    const paths = await getStaticPaths(router, {
      blog: async () => [
        { params: { slug: "first" } },
        { params: { slug: "second" } },
      ],
    });

    expect(paths).toStrictEqual(["/", "/about", "/blog/first", "/blog/second"]);

    router.dispose();
  });

  it("should ignore entries for non-existent routes", async () => {
    const router = makeRouter([{ name: "home", path: "/" }]);

    const paths = await getStaticPaths(router, {
      nonexistent: async () => [{ params: { id: "1" } }],
    });

    expect(paths).toStrictEqual(["/"]);

    router.dispose();
  });
});

describe("getStaticPaths — the query channel (#1580)", () => {
  it("expands a route whose entries vary a QUERY param", async () => {
    const router = makeRouter([
      { name: "home", path: "/home" },
      { name: "list", path: "/list?sort&page" },
    ]);

    const paths = await getStaticPaths(router, {
      list: async () => [
        { search: { sort: "asc", page: "1" } },
        { search: { sort: "desc", page: "1" } },
        { search: { sort: "asc", page: "2" } },
      ],
    });

    expect(paths).toStrictEqual([
      "/home",
      "/list?sort=asc&page=1",
      "/list?sort=desc&page=1",
      "/list?sort=asc&page=2",
    ]);

    router.dispose();
  });

  it("expands a route that mixes a path slot with a query param", async () => {
    const router = makeRouter([{ name: "doc", path: "/doc/:id?rev" }]);

    const paths = await getStaticPaths(router, {
      doc: async () => [
        { params: { id: "a" }, search: { rev: "1" } },
        { params: { id: "a" }, search: { rev: "2" } },
      ],
    });

    expect(paths).toStrictEqual(["/doc/a?rev=1", "/doc/a?rev=2"]);

    router.dispose();
  });

  it("rejects a key that does not survive into the URL", async () => {
    // The channel is wrong: `sort` is declared with `?`, so a value in the PATH
    // bag is never printed — the manifest would silently collapse to one page.
    const router = makeRouter([{ name: "list", path: "/list?sort" }]);

    await expect(
      getStaticPaths(router, {
        list: async () => [{ params: { sort: "asc" } }],
      }),
    ).rejects.toThrow(
      /does not carry `sort`\. Either that key cannot reach the URL, and every entry differing only in that key generates the same page, so the manifest silently loses the rest — the key belongs to the other channel \(a name the route declares with `\?` goes in `search`, a path slot in `params`\)/,
    );

    router.dispose();
  });

  it("rejects a key declared by an ANCESTOR, not the leaf", async () => {
    // The leaf's own paramMeta carries no `?q` — only the registry that PRINTS
    // knows, which is why the check asks the URL rather than the declaration.
    const router = makeRouter([
      {
        name: "users",
        path: "/users?q",
        children: [{ name: "list", path: "/list" }],
      },
    ]);

    await expect(
      getStaticPaths(router, {
        "users.list": async () => [{ params: { q: "a" } }],
      }),
    ).rejects.toThrow(/does not carry `q`/);

    router.dispose();
  });

  it("accepts the /items/:id?id collision — the path slot owns the name", async () => {
    // #843/#1549 carve-out: a name that also occupies a path slot is path-owned,
    // so this is legal and prints. A declaration-based check would reject it.
    const router = makeRouter([{ name: "i", path: "/items/:id?id" }]);

    const paths = await getStaticPaths(router, {
      i: async () => [{ params: { id: "V" } }, { params: { id: "W" } }],
    });

    expect(paths).toStrictEqual(["/items/V", "/items/W"]);

    router.dispose();
  });

  it("accepts an entry that supplies nothing and skips the round trip", async () => {
    // A legitimate way to say "generate this page once" for a route with no
    // parameters. Nothing was supplied, so nothing can be lost.
    const router = makeRouter([{ name: "about", path: "/about" }]);

    const paths = await getStaticPaths(router, {
      about: async () => [{}],
    });

    expect(paths).toStrictEqual(["/about"]);

    router.dispose();
  });

  it("names every lost key when more than one is dropped", async () => {
    const router = makeRouter([{ name: "list", path: "/list?sort&page" }]);

    await expect(
      getStaticPaths(router, {
        list: async () => [{ params: { sort: "asc", page: "1" } }],
      }),
    ).rejects.toThrow(
      /`sort`, `page`\. Either those keys cannot reach the URL, and every entry differing only in those keys /,
    );

    router.dispose();
  });

  it("treats an `undefined` value as absence, not as a lost key", async () => {
    // `undefined` means "I said nothing" everywhere else in the router
    // (#1550 / #1551) — a removal marker must not fail the build.
    const router = makeRouter([{ name: "list", path: "/list?sort" }]);

    const paths = await getStaticPaths(router, {
      list: async () => [{ search: { sort: undefined } }],
    });

    expect(paths).toStrictEqual(["/list"]);

    router.dispose();
  });

  it("rejects a search key the route declares nowhere under `default`", async () => {
    // The mode gate (#1575) drops it, so the URL cannot carry it — same silent
    // page loss, reached through the other channel.
    const router = createRouter([{ name: "list", path: "/list?sort" }], {
      allowNotFound: true,
      queryParamsMode: "default",
    });

    await expect(
      getStaticPaths(router, {
        list: async () => [{ search: { nope: "x" } }],
      }),
    ).rejects.toThrow(
      /does not carry `nope`[\s\S]*, or the route declares it nowhere and the active `queryParamsMode` will not print it\./,
    );

    router.dispose();
  });

  /**
   * The check skips a value in `search` that core's query build prints as no
   * key, as it skips `undefined` (#3035, #3037): `[]` in every array format,
   * `null` under `nullFormat: "hidden"`. It asks core's rule rather than
   * restating it. In `params` an empty array is a value like any other.
   */
  describe("a value that prints as no key (#3035, #3037)", () => {
    // What each array format prints for `["a", "b"]`: `satisfies` fails
    // `type-check:tests` on a format core adds and on one missing here.
    const listedUnder = {
      none: "/list?tags=a&tags=b",
      brackets: "/list?tags[]=a&tags[]=b",
      index: "/list?tags[0]=a&tags[1]=b",
      comma: "/list?tags=a,b",
    } satisfies Record<NonNullable<QueryParamsOptions["arrayFormat"]>, string>;

    it.each(
      Object.entries(listedUnder) as [keyof typeof listedUnder, string][],
    )(
      "treats an empty array as absence under arrayFormat %s",
      async (arrayFormat, listed) => {
        const router = createRouter([{ name: "list", path: "/list?tags" }], {
          allowNotFound: true,
          queryParams: { arrayFormat },
        });

        const paths = await getStaticPaths(router, {
          list: async () => [
            { search: { tags: [] } },
            { search: { tags: ["a", "b"] } },
          ],
        });

        expect(paths).toStrictEqual(["/list", listed]);

        router.dispose();
      },
    );

    // A reactive store hands its arrays out as proxies, a shared constant may
    // be frozen, and an array from another realm fails `instanceof Array`.
    it.each([
      ["a proxy over an empty array", (): string[] => new Proxy([], {})],
      // `ParamValue` admits no readonly array, so the frozen one is cast back.
      [
        "a frozen empty array",
        (): string[] => Object.freeze([] as string[]) as string[],
      ],
      [
        "an empty array from another realm",
        (): string[] => runInNewContext("[]") as string[],
      ],
    ])("treats %s as absence", async (_label, makeTags) => {
      const router = makeRouter([{ name: "list", path: "/list?tags" }]);

      const paths = await getStaticPaths(router, {
        list: async () => [{ search: { tags: makeTags() } }],
      });

      expect(paths).toStrictEqual(["/list"]);

      router.dispose();
    });

    it("accepts an empty array the route's encoder leaves out", async () => {
      const router = makeRouter([
        {
          name: "tagged",
          path: "/tagged?tags",
          // The encoder #3035 reports: a non-empty list prints as one
          // comma-joined value, and an empty one prints no key.
          encodeParams: ({ params, search }) => {
            const { tags, ...rest } = search;

            return {
              params,
              search:
                Array.isArray(tags) && tags.length > 0
                  ? { ...rest, tags: (tags as string[]).join(",") }
                  : rest,
            };
          },
        },
      ]);

      const paths = await getStaticPaths(router, {
        tagged: async () => [
          { search: { tags: [] } },
          { search: { tags: ["a", "b"] } },
        ],
      });

      expect(paths).toStrictEqual(["/tagged", "/tagged?tags=a%2Cb"]);

      router.dispose();
    });

    it.each(["tags", "nope"])(
      "still refuses an empty array under `%s` in the path bag",
      async (key) => {
        // In `params` an empty array is a value like any other, and the bag
        // prints only path slots: `tags` is a declared query param, `nope` a
        // name the route declares nowhere.
        const router = makeRouter([{ name: "list", path: "/list?tags" }]);

        await expect(
          getStaticPaths(router, {
            list: async () => [{ params: { [key]: [] } }],
          }),
        ).rejects.toThrow(`which does not carry \`${key}\`.`);

        router.dispose();
      },
    );

    it("refuses a lost path-bag key without inspecting its value", async () => {
      // `Array.isArray` throws on a revoked proxy. The check asks the channel
      // before the value, and this value came from `params`.
      const { proxy, revoke } = Proxy.revocable<string[]>([], {});

      revoke();

      const router = makeRouter([{ name: "list", path: "/list?tags" }]);

      await expect(
        getStaticPaths(router, {
          list: async () => [{ params: { nope: proxy } }],
        }),
      ).rejects.toThrow("which does not carry `nope`.");

      router.dispose();
    });

    // The container shapes of `packages/core/tests/helpers/hostileBags.ts`,
    // local because no task of this package is keyed on that file. Per
    // shape: the outcome of an empty array in `search`, then of one in `params`
    // beside a `search` bag holding the same key. A key the bag inherits or
    // holds non-enumerable is not supplied, so the path-bag value is judged.
    const bags: readonly (readonly [
      label: string,
      wrap: (source: SearchParams) => SearchParams,
      inSearch: string,
      inParams: string,
    ])[] = [
      [
        "an own enumerable bag",
        (source) => ({ ...source }),
        "/list",
        "/list?nope=x",
      ],
      [
        "a bag that inherits the key",
        (source) => Object.create(source) as SearchParams,
        "/list",
        "lost `nope`",
      ],
      [
        "a bag whose key is not enumerable",
        (source) => {
          const bag: SearchParams = {};

          for (const [key, value] of Object.entries(source)) {
            Object.defineProperty(bag, key, { value, enumerable: false });
          }

          return bag;
        },
        "/list",
        "lost `nope`",
      ],
      [
        "a pass-through proxy",
        (source) => new Proxy({ ...source }, {}),
        "/list",
        "/list?nope=x",
      ],
      [
        "a null-prototype bag",
        (source) => Object.assign(Object.create(null) as SearchParams, source),
        "/list",
        "/list?nope=x",
      ],
      // An own `__proto__` key does not come back from matching the URL, so
      // the check names it in both rows.
      [
        "a bag with an own `__proto__` key from JSON.parse",
        (source) =>
          Object.assign(
            JSON.parse('{"__proto__":"from-the-wire"}') as SearchParams,
            source,
          ),
        "lost `__proto__`",
        "lost `__proto__`",
      ],
    ];

    async function outcome(run: Promise<string[]>): Promise<string> {
      try {
        const paths = await run;

        return paths.join(" ");
      } catch (error) {
        // The key list alone, so a row reads the same under any wording of
        // the causes.
        const lost = /does not carry ((?:`[^`]*`(?:, )?)+)\./.exec(
          (error as Error).message,
        );

        return `lost ${lost?.[1]}`;
      }
    }

    it.each(bags)(
      "treats an empty array in search as absence in %s",
      async (_label, wrap, inSearch) => {
        const router = makeRouter([{ name: "list", path: "/list?tags" }]);

        await expect(
          outcome(
            getStaticPaths(router, {
              list: async () => [{ search: wrap({ tags: [] }) }],
            }),
          ),
        ).resolves.toBe(inSearch);

        router.dispose();
      },
    );

    it.each(bags)(
      "judges an empty array in params beside %s in search",
      async (_label, wrap, _inSearch, inParams) => {
        const router = makeRouter([{ name: "list", path: "/list?tags" }]);

        await expect(
          outcome(
            getStaticPaths(router, {
              list: async () => [
                { params: { nope: [] }, search: wrap({ nope: "x" }) },
              ],
            }),
          ),
        ).resolves.toBe(inParams);

        router.dispose();
      },
    );

    // `buildPath` reads `search` first and the copy second. Asking the caller's
    // object again must change neither the merge nor the check: in the first
    // two rows it would let the path-bag `[]` pass as a `search` one, in the
    // third it would judge that `[]` in place of the copy's `"x"`.
    it.each<[string, () => StaticPathEntry]>([
      [
        "a proxy that vouches for a key it does not list",
        () => ({
          params: { nope: [] },
          search: new Proxy(
            {},
            {
              getOwnPropertyDescriptor: (target, key) =>
                key === "nope"
                  ? {
                      value: "x",
                      writable: true,
                      enumerable: true,
                      configurable: true,
                    }
                  : Reflect.getOwnPropertyDescriptor(target, key),
            },
          ),
        }),
      ],
      [
        "a search getter that holds the key from its third read on",
        () => {
          let reads = 0;

          return {
            params: { nope: [] },
            get search(): SearchParams {
              reads += 1;

              return reads <= 2 ? {} : { nope: [] };
            },
          };
        },
      ],
      [
        "a search getter that holds the key on its second read only",
        () => {
          let reads = 0;

          return {
            params: { nope: [] },
            get search(): SearchParams {
              reads += 1;

              return reads === 2 ? { nope: "x" } : {};
            },
          };
        },
      ],
    ])(
      "judges the key by one copy of search beside %s",
      async (_label, makeEntry) => {
        const router = makeRouter([{ name: "list", path: "/list?tags" }]);

        await expect(
          getStaticPaths(router, { list: async () => [makeEntry()] }),
        ).rejects.toThrow("which does not carry `nope`.");

        router.dispose();
      },
    );

    it("inspects no value of a key the URL carries", async () => {
      // A look into the entry's value — a read, an `in`, a key listing —
      // lands in `reads`; `printsNoQueryKey` catches a throw, so only a
      // record shows that it ran. The route's encoder prints `q` from a value
      // of its own, so the URL carries `q` and the check never asks what the
      // entry's value is.
      const reads: PropertyKey[] = [];
      const proxy = new Proxy<string[]>([], {
        get(target, key, receiver) {
          reads.push(key);

          return Reflect.get(target, key, receiver);
        },
        has(target, key) {
          reads.push(key);

          return Reflect.has(target, key);
        },
        ownKeys(target) {
          reads.push("ownKeys");

          return Reflect.ownKeys(target);
        },
      });

      const router = makeRouter([
        {
          name: "list",
          path: "/list?q",
          encodeParams: ({ params, search }) => ({
            params,
            search: { ...search, q: "x" },
          }),
        },
      ]);

      const paths = await getStaticPaths(router, {
        list: async () => [{ search: { q: proxy } }],
      });

      expect(paths).toStrictEqual(["/list?q=x"]);
      expect(reads).toStrictEqual([]);

      router.dispose();
    });

    it("names a lost key that follows a key the URL carries", async () => {
      const router = createRouter([{ name: "list", path: "/list?tags" }], {
        allowNotFound: true,
        queryParamsMode: "default",
      });

      await expect(
        getStaticPaths(router, {
          list: async () => [{ search: { tags: ["a"], nope: "x" } }],
        }),
      ).rejects.toThrow(/does not carry `nope`\./);

      router.dispose();
    });

    it("names the lost key beside an empty array, and not the array's key", async () => {
      const router = createRouter([{ name: "list", path: "/list?tags" }], {
        allowNotFound: true,
        queryParamsMode: "default",
      });

      await expect(
        getStaticPaths(router, {
          list: async () => [{ search: { tags: [], nope: "x" } }],
        }),
      ).rejects.toThrow(/does not carry `nope`\./);

      router.dispose();
    });

    it("treats an empty array as absence under a key the route declares nowhere", async () => {
      // Under `default` the mode gate drops the key whatever its value, and
      // an empty array builds the URL an absent key builds.
      const router = createRouter([{ name: "list", path: "/list?tags" }], {
        allowNotFound: true,
        queryParamsMode: "default",
      });

      const paths = await getStaticPaths(router, {
        list: async () => [{ search: { nope: [] } }],
      });

      expect(paths).toStrictEqual(["/list"]);

      router.dispose();
    });

    it.each([
      // An empty string is a value: a key that reaches the URL prints it as
      // `nope=`.
      ["an empty string", ""],
      ["a non-empty array", ["a"]],
      // Absence is an empty array, not any value whose `length` is 0.
      ["an object whose length is 0", { length: 0 }],
      // The build refuses these unprinted, and the key never reaches it: the
      // refusal is not the cause, so the message names the declaration.
      ["an array holding an object", [{}]],
      ["an array of dates", [new Date(0)]],
    ])("still refuses %s the URL cannot carry", async (_label, nope) => {
      const router = createRouter([{ name: "list", path: "/list?tags" }], {
        allowNotFound: true,
        queryParamsMode: "default",
      });

      await expect(
        getStaticPaths(router, {
          list: async () => [{ search: { nope } }],
        }),
      ).rejects.toThrow(/does not carry `nope`/);

      router.dispose();
    });

    it.each<[string, QueryParamsOptions, null | null[]]>([
      ["null under nullFormat hidden", { nullFormat: "hidden" }, null],
      [
        "an array of nulls under nullFormat hidden",
        { nullFormat: "hidden" },
        [null],
      ],
      [
        "an array of nulls under arrayFormat comma",
        { arrayFormat: "comma" },
        [null],
      ],
    ])("treats %s as absence", async (_label, queryParams, tags) => {
      // The rule is asked under the router's own format, a partial bag
      // included: under the default formats each of these prints a key.
      const router = createRouter([{ name: "list", path: "/list?tags" }], {
        allowNotFound: true,
        queryParams,
      });

      const paths = await getStaticPaths(router, {
        list: async () => [{ search: { tags } }, { search: { tags: ["a"] } }],
      });

      expect(paths).toStrictEqual(["/list", "/list?tags=a"]);

      router.dispose();
    });

    it("still refuses a value the encoder turns into one the format erases", async () => {
      // The rule is asked about the entry's value, before `encodeParams`:
      // `"all"` prints, so the lost key is the codec's to explain (#3037).
      const router = makeRouter([
        {
          name: "list",
          path: "/list?tags",
          encodeParams: ({ params, search }) => ({
            params,
            search: search.tags === "all" ? { ...search, tags: [] } : search,
          }),
        },
      ]);

      await expect(
        getStaticPaths(router, {
          list: async () => [{ search: { tags: "all" } }],
        }),
      ).rejects.toThrow(/built "\/list", which does not carry `tags`/);

      router.dispose();
    });

    it("names the codec among the causes when the encoder leaves a value out and nothing gives it back", async () => {
      const router = makeRouter([
        {
          name: "list",
          path: "/list?page",
          encodeParams: ({ params, search }) => {
            const { page, ...rest } = search;

            return { params, search: page === 1 ? rest : search };
          },
        },
      ]);

      await expect(
        getStaticPaths(router, {
          list: async () => [{ search: { page: 1 } }],
        }),
      ).rejects.toThrow(
        /does not carry `page`[\s\S]*Or the route's `encodeParams` leaves the value out of the URL, and neither its `decodeParams` nor its `defaultSearch` gives it back — and the entry for that page leaves the key out\.$/,
      );

      router.dispose();
    });
  });

  /**
   * Matching the URL can lose a key the URL prints: the route's `decodeParams`
   * drops it, or another route owns the path. The lost-key message names that
   * cause beside the channel, the declaration and the value.
   */
  describe("a key that matching the URL loses", () => {
    it("names the decoder among the causes when it drops a key the URL prints", async () => {
      // A decoder that rebuilds `search` from the keys it knows.
      const router = makeRouter([
        {
          name: "list",
          path: "/list?tags&page",
          decodeParams: ({ params, search }) => ({
            params,
            search: { page: Number(search.page) },
          }),
        },
      ]);

      await expect(
        getStaticPaths(router, {
          list: async () => [{ search: { tags: ["a"], page: "1" } }],
        }),
      ).rejects.toThrow(
        /built "\/list\?tags=a&page=1", which does not carry `tags`\.[\s\S]* Or matching the URL loses it: the route's `decodeParams` drops it,/,
      );

      router.dispose();
    });

    it("names the decoder when it drops a structured value the encoder prints as text", async () => {
      // Core's rule is asked about the entry's value, which the build refuses
      // unprinted. The encoder prints it, so the refusal is not the cause, and
      // the message still names the decoder (#3037).
      const router = makeRouter([
        {
          name: "list",
          path: "/list?sort",
          encodeParams: ({ params, search }) => ({
            params,
            search: { ...search, sort: JSON.stringify(search.sort) },
          }),
          decodeParams: ({ params }) => ({ params, search: {} }),
        },
      ]);

      await expect(
        getStaticPaths(router, {
          list: async () => [
            { search: { sort: [{ id: "name", desc: false }] } },
          ],
        }),
      ).rejects.toThrow(
        /which does not carry `sort`\.[\s\S]* Or matching the URL loses it: the route's `decodeParams` drops it,/,
      );

      router.dispose();
    });

    it.each(["static first", "slot first"])(
      "names another route among the causes when it owns the path, %s",
      async (order) => {
        const about = { name: "about", path: "/about" };
        const post = { name: "post", path: "/:slug" };
        const router = makeRouter(
          order === "static first" ? [about, post] : [post, about],
        );

        await expect(
          getStaticPaths(router, {
            post: async () => [{ params: { slug: "about" } }],
          }),
        ).rejects.toThrow(
          /built "\/about", which does not carry `slug`\.[\s\S]*, or another route owns the path — a static `\/about` takes the URL `\/:slug` builds for `about`\./,
        );

        router.dispose();
      },
    );

    it("refuses an entry whose URL matches no route", async () => {
      // `/about` owns the path and, under `strict`, refuses `ref`, so nothing
      // matches and every supplied key counts as lost.
      const router = createRouter(
        [
          { name: "about", path: "/about" },
          { name: "post", path: "/:slug?ref" },
        ],
        { allowNotFound: true, queryParamsMode: "strict" },
      );
      const api = getPluginApi(router);

      expect(api.matchPath("/about")?.name).toBe("about");
      expect(api.matchPath("/hello?ref=x")?.name).toBe("post");
      expect(api.matchPath("/about?ref=x")).toBeUndefined();

      await expect(
        getStaticPaths(router, {
          post: async () => [
            { params: { slug: "about" }, search: { ref: "x" } },
          ],
        }),
      ).rejects.toThrow(
        /built "\/about\?ref=x", which does not carry `slug`, `ref`\.[\s\S]*, or another route owns the path/,
      );

      router.dispose();
    });
  });

  /**
   * A forwarding leaf's entry names a URL no `<Link>` renders (#2256).
   *
   * Since #2250 an href RESOLVES the chain, so `<Link routeName="old">` renders
   * the TARGET's URL. This function prints the LITERAL form, which answers about
   * the route it was NAMED (INVARIANTS #8) — so an entry supplied for the source
   * produces a file at the source's URL while the href that reaches users names
   * one the manifest never produced. On a static host that is a silent 404, and
   * nothing in the build fails.
   *
   * ⚑ **The check asks `forwardState`, the door `buildHref` asks.** Not
   * `buildNavigationState`, which #2256 proposed: both resolve the whole chain
   * and the URL is identical, but the committing door opts into
   * `reportUndeclaredParamKey`, and enumerating a manifest commits nothing —
   * `shared/dom-utils/link-utils.ts` records that choice for the href and this
   * is the same question one layer up. Asking a different door than the href
   * asks is how the check and the thing it checks drift apart.
   *
   * ⚠ **"Forwarding" is decided by BEHAVIOUR, not by a declaration.** The
   * predicate is `forwardState(name, …).name !== name`, so a dynamic
   * `forwardTo: () => …` is covered and a `forwardTo` that resolves to itself
   * costs nothing — the same reason `findLostKeys` above asks the URL rather
   * than the leaf's `paramMeta`.
   *
   * ⚠ It does NOT emit the missing path. `getStaticPaths` is leaf-only by an
   * explicit contract (#608, closed NOT_PLANNED), so inferring a page the author
   * did not enumerate is exactly what that decision refuses. It reports both
   * URLs and leaves the choice to the author.
   */
  describe("a forwarding leaf whose target is not in the manifest (#2256)", () => {
    it("rejects the measured case — the entry names /old/1, the href names /fresh/1", async () => {
      const router = makeRouter([
        { name: "home", path: "/home" },
        { name: "old", path: "/old/:id", forwardTo: "fresh" },
        { name: "fresh", path: "/fresh/:id" },
      ]);

      await expect(
        getStaticPaths(router, {
          old: async () => [{ params: { id: "1" } }],
          fresh: async () => [{ params: { id: "2" } }],
        }),
      ).rejects.toThrow(/\/fresh\/1/);

      router.dispose();
    });

    it("rejects a target that is not a leaf — the shape that needs no params at all", async () => {
      // ⚑ #2256 framed the risk as a target that TAKES PARAMS with differing
      // entry sets. Measured, the trigger is narrower and the shape wider: a
      // parameterless source forwarding to a route with children lands on
      // `/parent`, which a leaf-only enumerator never emits.
      const router = makeRouter([
        { name: "home", path: "/home" },
        { name: "src", path: "/src", forwardTo: "parent" },
        {
          name: "parent",
          path: "/parent",
          children: [{ name: "kid", path: "/kid" }],
        },
      ]);

      await expect(
        getStaticPaths(router, { src: async () => [{ params: {} }] }),
      ).rejects.toThrow(/\/parent/);

      router.dispose();
    });

    it("CONTROL — a forwarding leaf whose target IS in the manifest passes", async () => {
      // `bare -> home`, where `home` is a parameterless leaf the walk emits
      // anyway. This is the arm that must stay silent, and it is why the check
      // compares against the manifest rather than refusing `forwardTo` outright.
      const router = makeRouter([
        { name: "home", path: "/home" },
        { name: "bare", path: "/bare", forwardTo: "home" },
      ]);

      await expect(
        getStaticPaths(router, { bare: async () => [{ params: {} }] }),
      ).resolves.toStrictEqual(["/home", "/bare"]);

      router.dispose();
    });

    it("CONTROL — a forwarding leaf with NO entry is not checked", async () => {
      // The contract is a consistency check over what the author DID enumerate.
      // Without an entry there is nothing supplied to be inconsistent with, and
      // the leaf walk's own `buildPath(name, {})` already answers for it.
      const router = makeRouter([
        { name: "home", path: "/home" },
        { name: "bare", path: "/bare", forwardTo: "home" },
      ]);

      await expect(getStaticPaths(router)).resolves.toStrictEqual([
        "/home",
        "/bare",
      ]);

      router.dispose();
    });

    it("CONTROL — a non-forwarding leaf costs no resolution", async () => {
      const router = makeRouter([
        { name: "home", path: "/home" },
        { name: "u", path: "/u/:id" },
      ]);

      await expect(
        getStaticPaths(router, { u: async () => [{ params: { id: "7" } }] }),
      ).resolves.toStrictEqual(["/home", "/u/7"]);

      router.dispose();
    });
  });
});
