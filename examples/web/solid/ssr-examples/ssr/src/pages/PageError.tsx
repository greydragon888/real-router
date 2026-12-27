import { useRouter } from "@real-router/solid";
import { HttpStatusCode } from "@real-router/solid/ssr";
import { onSettled } from "solid-js";

import type { JSX } from "@solidjs/web";

/**
 * What `<App />` shows in place of a page that has thrown.
 *
 * A page that throws on the server alone has never run in the browser, so
 * nothing in it hears the next navigation. This one does, and resets the
 * boundary: without it the error page would stay.
 */
export function PageError(props: { reset: () => void }): JSX.Element {
  const router = useRouter();

  onSettled(() =>
    router.subscribe(() => {
      props.reset();
    }),
  );

  return (
    <section data-testid="page-error">
      <HttpStatusCode code={500} />
      <h1>This page has failed</h1>
      <button
        type="button"
        data-testid="page-error-reset"
        onClick={() => {
          props.reset();
        }}
      >
        Try again
      </button>
    </section>
  );
}
