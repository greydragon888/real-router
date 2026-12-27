import { Loading } from "solid-js";

import type { JSX } from "@solidjs/web";

export interface StreamedProps {
  /** Shown until what is inside, an `<Await>` say, has its data. */
  readonly fallback: JSX.Element;
  readonly children: JSX.Element;
}

/**
 * Solid's `<Loading fallback={…}>` under the name that the other adapters give
 * theirs. Take either: `<Loading>` streams out of order in `renderToStream` by
 * itself.
 */
export function Streamed(props: StreamedProps): JSX.Element {
  return <Loading fallback={props.fallback}>{props.children}</Loading>;
}
