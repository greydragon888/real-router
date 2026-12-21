import { Link } from "@real-router/react";

import type { JSX } from "react";

export function Home(): JSX.Element {
  return (
    <div>
      <h1>Rx Streams</h1>
      <p>
        The router&apos;s state and events as observables, from{" "}
        <code>@real-router/rx</code>. The app runs as Carol, a viewer.
      </p>
      <div className="card">
        <h3>What it does</h3>
        <ul style={{ paddingLeft: "20px", marginTop: "8px" }}>
          <li>
            <code>events$</code> drives the bar of a pending navigation, the
            notice of a refused one and the log of router events
          </li>
          <li>
            <code>state$</code> with <code>map</code> and{" "}
            <code>distinctUntilChanged</code> writes the tab&apos;s title
          </li>
          <li>
            The search input is an <code>RxObservable</code> of its own events:{" "}
            <code>debounceTime</code> navigates once typing pauses
          </li>
          <li>
            <code>observable(router)</code> hands the state to RxJS: a
            user&apos;s other tab sends no request, and <code>switchMap</code>{" "}
            aborts the request of a page the user has left
          </li>
          <li>
            The router&apos;s streams end with <code>takeUntil</code> when it
            stops
          </li>
        </ul>
      </div>
      <div style={{ marginTop: "16px", display: "flex", gap: "12px" }}>
        <Link routeName="users">
          <button className="primary">Go to Users</button>
        </Link>
      </div>
    </div>
  );
}
