import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import {
  createTestRouterWithADefaultRouter,
  renderWithRouter,
} from "../helpers";
import LinkAttachmentLegacyPage from "../helpers/LinkAttachmentLegacyPage.svelte";
import LinkAttachmentPage from "../helpers/LinkAttachmentPage.svelte";
import { runMicrotasksAfterEachListener } from "./helpers";

import type { Router } from "@real-router/core";

const byId = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-testid='${id}']`);

const click = (id: string): void => {
  byId(id)!.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true }),
  );
};
const callOff = (event: Event): void => {
  event.preventDefault();
};
const stop = (event: Event): void => {
  event.stopPropagation();
};

/** The turn of a link whose click a handler has stopped comes in a task of its own. */
const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

/**
 * An `on:click` of Svelte 4 listens at the element itself. The round of handlers from
 * the element that the app is mounted in is there once something has had an `onclick`,
 * so the first of the two runs before that.
 */
describe.each([
  "nothing on the page has an onclick",
  "something has an onclick",
])(
  "a click that an attached link shares with an on:click, where %s (#3328)",
  (app) => {
    let router: Router;

    beforeEach(async () => {
      router = createTestRouterWithADefaultRouter();
      await router.start("/");

      if (app === "something has an onclick") {
        renderWithRouter(router, LinkAttachmentPage, {
          own: { onclick: vi.fn(), "data-testid": "other" },
          content: "none",
        });
      }
    });

    afterEach(() => {
      router.stop();
    });

    function mountPage(
      props: Record<string, unknown> = {},
      page: Parameters<typeof renderWithRouter>[1] = LinkAttachmentLegacyPage,
    ): { close: () => void } {
      runMicrotasksAfterEachListener();

      const { component } = renderWithRouter(router, page, props);

      vi.spyOn(router, "navigate");

      return component;
    }

    const opened = (): string[] =>
      vi.mocked(router.navigate).mock.calls.map(([name]) => name);

    it.each([
      { where: "own", how: "calls off", handler: callOff, to: [] },
      { where: "own", how: "stops", handler: stop, to: ["about"] },
      { where: "inside", how: "calls off", handler: callOff, to: [] },
      { where: "inside", how: "stops", handler: stop, to: [] },
    ])(
      "a click that an on:click ($where) $how opens $to",
      async ({ where, handler, to }) => {
        mountPage({ [where]: handler });
        click("inside");
        await nextTask();

        expect(opened()).toStrictEqual(to);
      },
    );

    it.each([
      { where: "own", on: "link", to: ["about"] },
      { where: "own", on: "inside", to: [] },
      { where: "inside", on: "inside", to: [] },
      { where: "inside", on: "icon", to: [] },
    ])(
      "a click on the $on whose on:click ($where) takes the link off the page opens $to",
      ({ where, on, to }) => {
        const page = mountPage({
          [where]: () => {
            page.close();
          },
        });

        click(on);

        expect(byId("link")).toBeNull();
        expect(opened()).toStrictEqual(to);
      },
    );

    it("a click that a listener added to what is inside answers by taking the link off the page opens nothing", () => {
      const page = mountPage({}, LinkAttachmentPage);

      byId("inside")!.addEventListener("click", () => {
        page.close();
      });
      click("inside");

      expect(byId("link")).toBeNull();
      expect(opened()).toStrictEqual([]);
    });
  },
);
