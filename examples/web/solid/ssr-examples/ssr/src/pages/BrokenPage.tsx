import { createMemo, Loading } from "solid-js";

import type { JSX } from "@solidjs/web";

function LateNote(): JSX.Element {
  const note = createMemo(
    () =>
      new Promise<string>((resolve) =>
        setTimeout(() => {
          resolve("Here at last.");
        }, 300),
      ),
  );

  return <p>{note()}</p>;
}

/**
 * A page with a bug: it reads the `document`, and a server has none. The
 * <Loading> above the bug still waits for its data when the page throws.
 */
export function BrokenPage(): JSX.Element {
  const width = (): number => document.documentElement.clientWidth;

  return (
    <div data-testid="broken-page">
      <Loading fallback={<p>Loading…</p>}>
        <LateNote />
      </Loading>
      <p>This page is {width()} pixels wide.</p>
    </div>
  );
}
