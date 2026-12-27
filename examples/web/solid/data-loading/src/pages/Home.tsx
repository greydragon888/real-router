import type { JSX } from "@solidjs/web";

export function Home(): JSX.Element {
  return (
    <div>
      <h1>Home</h1>
      <p>Welcome to the data loading example.</p>
      <p>
        Click <strong>Products</strong> in the sidebar. A spinner appears while
        the route's <code>onNavigate</code> hook loads the data (300ms mock
        delay). Hover the link first, and its <code>preload</code> has the data
        ready before the click.
      </p>
    </div>
  );
}
