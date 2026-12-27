import { useRoute } from "@real-router/solid";
import { Meta, Title } from "@solidjs/meta";
import { createMemo } from "solid-js";

import { getMetaForState } from "../router/meta";

import type { JSX } from "@solidjs/web";

/**
 * The title and the description of the page on screen. On the server their markup
 * comes out through the `onHead` option of `renderToStream` (`entry-server.tsx`).
 * In the browser hydration keeps the server's tags, and a navigation updates them.
 */
export function AutoMeta(): JSX.Element {
  const routeState = useRoute();
  const meta = createMemo(() => getMetaForState(routeState().route));

  return (
    <>
      <Title>{meta().title}</Title>
      <Meta name="description" content={meta().description} />
    </>
  );
}
