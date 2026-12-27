import { link } from "@real-router/solid";

import type { JSX } from "@solidjs/web";

export function Settings(): JSX.Element {
  return (
    <div>
      <h1>Settings</h1>
      <p>
        You navigated here via the <code>link</code> directive.
      </p>
      <div class="card">
        <p>
          The directive automatically adds <code>role="link"</code> and{" "}
          <code>tabindex="0"</code> to non-interactive elements for
          accessibility.
        </p>
      </div>
      <a ref={link({ routeName: "home" })}>← Back to Home</a>
    </div>
  );
}
