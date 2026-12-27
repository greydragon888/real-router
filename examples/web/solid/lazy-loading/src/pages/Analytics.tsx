import type { JSX } from "@solidjs/web";

export default function Analytics(): JSX.Element {
  return (
    <div>
      <h1>Analytics</h1>
      <p>
        This component was lazy-loaded in a separate chunk (parallel to
        Dashboard).
      </p>
      <div class="card">
        <p>
          <strong>Page Views:</strong> 45,230
        </p>
        <p>
          <strong>Bounce Rate:</strong> 34%
        </p>
        <p>
          <strong>Avg. Session:</strong> 2m 45s
        </p>
      </div>
    </div>
  );
}
