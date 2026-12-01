import type { JSX } from "react";

export function Broken(): JSX.Element {
  return (
    <section>
      <h1 data-testid="broken">Broken hook</h1>
      <p>
        This route's <code>onNavigate</code> hook throws. lifecycle-plugin
        reports the error to the router's logger, the navigation commits, and
        the server goes on answering requests.
      </p>
    </section>
  );
}
