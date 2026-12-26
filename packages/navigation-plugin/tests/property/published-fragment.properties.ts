import { fc, test } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { describe, expect } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";
import { NUM_RUNS } from "./helpers";

/**
 * The router publishes the fragment of a navigation that opens a page of it, or
 * changes the fragment of the one it shows, as `state.context.url.hash`, and
 * none that a script writes there (#3354). What a navigation changes is the URL
 * of the entry the router stands on, wherever the browser stands: `/slow` never
 * opens, and a navigation to it leaves the browser on an entry the router does
 * not show.
 */

const ORIGIN = "http://localhost";
const PAGES = ["/list", "/about"];
const SLOW = "/slow";

/** Which page a navigation goes to, as seen from the one the router shows. */
type Page = "this" | "other" | "slow";

type Step =
  | {
      readonly how: "link" | "location.href";
      readonly page: Page;
      readonly hash: string;
    }
  | { readonly how: "pushState" | "replaceState"; readonly hash: string }
  | { readonly how: "go"; readonly to: number };

const arbHash = fc.constantFrom("", "#", "#a", "#b");

const arbStep: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      how: fc.constantFrom("link" as const, "location.href" as const),
      page: fc.constantFrom<Page>(
        "this",
        "this",
        "this",
        "other",
        "slow",
        "slow",
      ),
      hash: arbHash,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      how: fc.constantFrom("pushState" as const, "replaceState" as const),
      hash: arbHash,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      how: fc.constant("go" as const),
      to: fc.nat({ max: 9 }),
    }),
  },
);

/** The URL the step leads to, from `page`, the path of the router's page. */
function leadsTo(mock: MockNavigation, step: Step, page: string): URL {
  switch (step.how) {
    case "go": {
      return new URL(mock.entries()[step.to % mock.entries().length].url);
    }
    case "pushState":
    case "replaceState": {
      return new URL(ORIGIN + page + step.hash);
    }
    default: {
      const other = PAGES.find((path) => path !== page) ?? page;
      const path = { this: page, other, slow: SLOW }[step.page];

      return new URL(ORIGIN + path + step.hash);
    }
  }
}

function perform(mock: MockNavigation, step: Step, { href }: URL): void {
  switch (step.how) {
    case "link": {
      mock.clickLink(href, document.createElement("a"));

      break;
    }
    case "location.href": {
      mock.navigate(href);

      break;
    }
    case "pushState": {
      mock.historyPushState(href);

      break;
    }
    case "replaceState": {
      mock.historyReplaceState(href);

      break;
    }
    case "go": {
      // To the entry the browser stands on it starts nothing.
      mock.go(
        (step.to % mock.entries().length) - (mock.currentEntry?.index ?? 0),
      );
    }
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

describe("the fragment the router publishes (#3354)", () => {
  test.prop([fc.array(arbStep, { minLength: 1, maxLength: 8 })], {
    numRuns: NUM_RUNS.fast,
  })(
    "is that of the last navigation that opened the page or changed its fragment, wherever the browser stood",
    async (steps) => {
      const mock = new MockNavigation(`${ORIGIN}/list`);
      const router = createRouter(
        [
          ...PAGES.map((path) => ({ name: path.slice(1), path })),
          {
            name: "slow",
            path: SLOW,
            canActivate: () => () => new Promise<boolean>(() => {}),
          },
        ],
        { defaultRoute: "list" },
      );

      router.usePlugin(
        navigationPluginFactory({}, createMockNavigationBrowser(mock)),
      );
      await router.start();

      let stands = new URL(`${ORIGIN}/list`);
      let published = "";

      try {
        for (const step of steps) {
          const reached = leadsTo(mock, step, stands.pathname);
          const written =
            step.how === "pushState" || step.how === "replaceState";

          perform(mock, step, reached);

          if (reached.pathname !== SLOW) {
            if (!written && reached.href !== stands.href) {
              published = reached.hash.slice(1);
            }

            stands = reached;
          }

          await settle();

          expect({
            page: router.getState()?.path,
            fragment: router.getState()?.context.url?.hash,
          }).toStrictEqual({ page: stands.pathname, fragment: published });
        }
      } finally {
        router.stop();
      }
    },
  );
});
