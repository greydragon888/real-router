import type { JSX } from "@solidjs/web";

export function Contacts(): JSX.Element {
  return (
    <div>
      <h1>Contacts</h1>
      <div class="card">
        <p>
          <strong>Email:</strong> hello@example.com
        </p>
        <p>
          <strong>Phone:</strong> +1 (555) 123-4567
        </p>
      </div>
    </div>
  );
}
