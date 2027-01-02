/* eslint-disable vitest/expect-expect -- type-only tests: `svelte-check` reads `expectTypeOf`, and nothing runs */
// `<Await>` and `<Streamed>` are typed by an interface of their own
// (`src/components/generic.ts`) rather than by what svelte-package writes for
// them. These cells hold that nothing is lost by it: both spellings of a
// component's props, the component and its instance, still answer for the value
// it is given. That the interface can be named, the smoke test holds.

import { describe, expectTypeOf, it } from "vitest";

import type {
  Await,
  AwaitProps,
  Streamed,
  StreamedProps,
} from "@real-router/svelte/ssr";
import type { ComponentProps } from "svelte";

describe("the generic components of /ssr, as types", () => {
  it("the component takes the props of the value it is given", () => {
    expectTypeOf<ComponentProps<typeof Await<string>>>().toEqualTypeOf<
      AwaitProps<string>
    >();
    expectTypeOf<ComponentProps<typeof Streamed<string>>>().toEqualTypeOf<
      StreamedProps<string>
    >();
  });

  it("the name of the component is the type of its instance too", () => {
    expectTypeOf<ComponentProps<Await<string>>>().toEqualTypeOf<
      AwaitProps<string>
    >();
    expectTypeOf<ComponentProps<Streamed<string>>>().toEqualTypeOf<
      StreamedProps<string>
    >();
  });
});
