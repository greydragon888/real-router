import { createRouter } from "@real-router/core";
import { render } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";

import ExitApp from "../helpers/ExitApp.svelte";

import type { Router } from "@real-router/core";

// A page may send the visitor on as it opens: to sign in, or back to the list
// when its record is missing. The exit handler of the page reads its element,
// which Svelte binds as the page mounts (#3376).

/** What Svelte runs before the page's `useRouteExit` has its turn in the mount. */
const BEFORE_ITS_EXIT = [
  "script",
  "$effect.pre",
  "$effect above useRouteExit",
  "onMount above useRouteExit",
  "script of a component in it",
  "$effect.pre of a component in it",
  "$effect of a component in it",
  "onMount of a component in it",
];

describe("the exit of a page that sends the visitor on (#3376)", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
  });

  async function open(url: string, sendsAt?: string) {
    let outcome = "the visitor stays";
    const exits: string[] = [];

    router = createRouter([
      { name: "home", path: "/" },
      { name: "account", path: "/account" },
      { name: "login", path: "/login" },
    ]);

    const sendOn = async (): Promise<void> => {
      try {
        const { name } = await router.navigate("login");

        outcome = `opens ${name}`;
      } catch (error) {
        outcome = String(error);
      }
    };

    const settled = async () => {
      await new Promise((resolve) => setTimeout(resolve));

      return {
        outcome,
        shows: container.textContent.trim(),
        exits: exits.toSorted((a, b) => a.localeCompare(b)),
      };
    };

    await router.start(url);

    const { container } = render(ExitApp, {
      router,
      at: (moment) => {
        if (moment === sendsAt) {
          void sendOn();
        }
      },
      onExit: (whose, route) => {
        if (route === "account") {
          exits.push(whose);
        }
      },
    });

    if (url === "/") {
      await router.navigate("account");
    }

    return { sendOn, settled };
  }

  // Svelte mounts what is in a component ahead of the component, so a layout
  // that mounts with the page has its turn after it.
  describe.each<{ opens: string; url: string; layout: string[] }>([
    { opens: "a link opens", url: "/", layout: ["layout"] },
    { opens: "the application opens at", url: "/account", layout: [] },
  ])("a page $opens", ({ url, layout }) => {
    it.each(BEFORE_ITS_EXIT)(
      "sends the visitor on from its %s, and has no exit",
      async (moment) => {
        const { settled } = await open(url, moment);

        await expect(settled()).resolves.toStrictEqual({
          outcome: "opens login",
          shows: "login",
          exits: layout,
        });
      },
    );

    it.each(["$effect", "onMount"])(
      "sends the visitor on from its %s, and has its exit",
      async (moment) => {
        const { settled } = await open(url, moment);

        await expect(settled()).resolves.toStrictEqual({
          outcome: "opens login",
          shows: "login",
          exits: [...layout, "page"],
        });
      },
    );

    it("sends the visitor on from a microtask, and has its exit with the layout", async () => {
      const { settled } = await open(url, "microtask");

      await expect(settled()).resolves.toStrictEqual({
        outcome: "opens login",
        shows: "login",
        exits: ["layout", "page"],
      });
    });
  });

  it("a page has its exit as soon as the navigation that opens it is over", async () => {
    const { sendOn, settled } = await open("/");

    void sendOn();

    await expect(settled()).resolves.toStrictEqual({
      outcome: "opens login",
      shows: "login",
      exits: ["layout", "page"],
    });
  });
});
