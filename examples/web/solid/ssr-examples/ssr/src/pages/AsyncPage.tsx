import { createMemo, Loading } from "solid-js";

import type { JSX } from "@solidjs/web";

interface ServerStat {
  visitors: number;
  uptime: string;
}

const SERVER_STATS_DELAY_MS = 500;

function fetchStats(): Promise<ServerStat> {
  if (typeof globalThis.window === "undefined") {
    // Server-side delay simulates a database query that the page must
    // wait for before rendering. The server awaits `renderToStream`, so the
    // whole response waits for this Promise — output is a single buffered
    // string, NOT progressive chunks.
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve({ visitors: 12_345, uptime: "99.97%" });
      }, SERVER_STATS_DELAY_MS);
    });
  }

  // Client: only a navigation to this page asks for it. Hydration takes the
  // server's value from the page.
  return Promise.resolve({ visitors: 12_345, uptime: "99.97%" });
}

function ServerStats(): JSX.Element {
  const stats = createMemo(() => fetchStats());

  return (
    <section data-testid="async-stats">
      <p>Visitors: {stats().visitors.toLocaleString()}</p>
      <p>Uptime: {stats().uptime}</p>
    </section>
  );
}

// Demonstrates an awaited `renderToStream`. `renderToString` does not wait and
// ships the <Loading> fallback, a piped `renderToStream` sends each <Loading> once
// its data is there, and an awaited one returns a single HTML string with all of
// them resolved. Useful for CDN-cacheable async pages where you want the full
// document but don't need streaming.
//
// Empirical test: response body contains "Visitors: 12,345" (resolved
// content), NOT "Loading…" (the fallback). Response timing is at least
// the server delay (~500 ms) to prove the await happened.
export function AsyncPage(): JSX.Element {
  return (
    <div data-testid="async-page">
      <h2>Async page (awaited renderToStream demo)</h2>
      <p>
        Page-level data: an async <code>createMemo</code> inside{" "}
        <code>{"<Loading>"}</code>, fetched on the server.
      </p>
      <Loading
        fallback={<p data-testid="async-stats-fallback">Loading stats…</p>}
      >
        <ServerStats />
      </Loading>
    </div>
  );
}
