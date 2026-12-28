import { act } from "@testing-library/react";
import { describe, beforeEach, afterEach, it, expect } from "vitest";
import { profileHook } from "vitest-react-profiler";

import { useRouteNode, RouterProvider } from "@real-router/react";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { ReactNode } from "react";

describe(
  "Structural Sharing - Performance Tests",
  { tags: ["performance"] },
  () => {
    let router: Router;

    const wrapper = ({ children }: { children: ReactNode }) => (
      <RouterProvider router={router}>{children}</RouterProvider>
    );

    beforeEach(() => {
      router = createTestRouterWithADefaultRouter();
    });

    afterEach(() => {
      router.stop();
    });

    describe("Inactive Node Optimization", () => {
      it("should not re-render inactive node on unrelated navigation", async () => {
        await router.start("/");

        const { ProfiledHook } = profileHook(() => useRouteNode("users"), {
          renderOptions: { wrapper },
        });

        expect(ProfiledHook).toHaveRenderedTimes(1);

        ProfiledHook.snapshot();

        await act(async () => {
          await router.navigate("home");
        });

        await act(async () => {
          await router.navigate("about");
        });

        expect(ProfiledHook).toNotHaveRerendered();
      });
    });
  },
);
