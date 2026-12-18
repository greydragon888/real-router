import { Component } from "@angular/core";

// Static page under RenderMode.Client (app.routes.server.ts): the server sends
// the CSR shell, the same bytes to every visitor, and this component renders
// in the browser. No data depends on the request.
@Component({
  selector: "marketing-page",
  template: `
    <article data-testid="marketing-page">
      <h1>Real-Router for Angular</h1>
      <p data-testid="marketing-tagline">
        Per-request router scope, plugin-driven critical data, native deferred
        views. No magic.
      </p>
      <ul data-testid="marketing-bullets">
        <li>Works with Angular's incremental hydration</li>
        <li>Cookie-aware loaders run before render</li>
        <li>Mixed RenderMode for per-route rendering strategy</li>
      </ul>
    </article>
  `,
})
export class MarketingComponent {}
