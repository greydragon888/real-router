import { Link } from "@real-router/react";

import type { JSX } from "react";

export function Home(): JSX.Element {
  return (
    <div>
      <h1>Session Expiry</h1>
      <p>
        The API ends a session under a page that is already open. The next
        request answers 401, and the app signs out, opens sign-in, and after it
        returns to the page it was on, its query included.
      </p>
      <div className="card">
        <h3>Try it</h3>
        <ol style={{ paddingLeft: "20px", marginTop: "8px" }}>
          <li>Sign in, sort the products by price and go to page 2</li>
          <li>Press “End the session on the server”: nothing changes yet</li>
          <li>
            Press Refresh, or open another page: the request answers 401, and
            sign-in opens with the page in <code>?returnTo</code>
          </li>
          <li>Sign in again: page 2, sorted by price, loads again</li>
        </ol>
      </div>
      <div style={{ marginTop: "16px" }}>
        <Link routeName="login">
          <button className="primary">Sign in</button>
        </Link>
      </div>
    </div>
  );
}
