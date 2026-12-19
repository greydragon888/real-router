import { Link } from "@real-router/react";

import type { JSX } from "react";

export function Home(): JSX.Element {
  return (
    <div>
      <h1>Search-Driven List</h1>
      <p>
        The products list is what its URL names: <code>?q</code>,{" "}
        <code>?page</code> and <code>?sort</code> are the request.
      </p>
      <div className="card">
        <h3>What it does</h3>
        <ul style={{ paddingLeft: "20px", marginTop: "8px" }}>
          <li>
            <code>searchSchema</code> validates the query; a value it rejects
            takes its default
          </li>
          <li>
            The route&apos;s <code>onNavigate</code> hook builds the request
            from <code>toState.search</code> and loads it on the hook&apos;s{" "}
            <code>signal</code>
          </li>
          <li>
            The search input navigates once typing pauses, and only the first
            query adds a history entry
          </li>
          <li>A navigation that commits aborts the request still in flight</li>
          <li>The previous rows stay on the screen until the next arrive</li>
        </ul>
      </div>
      <div style={{ marginTop: "16px" }}>
        <Link routeName="products">
          <button className="primary">Go to Products</button>
        </Link>
      </div>
    </div>
  );
}
