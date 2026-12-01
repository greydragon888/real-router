import { Link } from "@real-router/react";

import type { JSX } from "react";

export function Home(): JSX.Element {
  return (
    <section>
      <h1>Store-backed SSR</h1>
      <p>
        The data lives in a store. The router only says when to load it: each
        route's <code>onNavigate</code> hook loads into the store, the server
        waits for the store before it renders, and the browser starts from the
        snapshot the server sent.
      </p>
      <ul>
        <li>
          <Link routeName="products">Products</Link> — loaded within the
          server's budget, rendered with the page
        </li>
        <li>
          <Link routeName="report">Sales report</Link> — slower than the budget:
          the server sends the page without it, and the browser loads it
        </li>
        <li>
          <Link routeName="broken">Broken hook</Link> — a hook that throws: the
          server reports it and keeps serving
        </li>
      </ul>
    </section>
  );
}
