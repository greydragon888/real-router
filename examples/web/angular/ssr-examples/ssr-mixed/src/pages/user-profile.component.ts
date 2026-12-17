import { Component, computed } from "@angular/core";
import { injectRoute } from "@real-router/angular";

interface ProfileData {
  id: string;
  name: string;
}

@Component({
  selector: "user-profile-page",
  template: `
    <main data-testid="user-profile">
      <h1>User profile (data-only)</h1>
      <p data-testid="profile-shell">
        A direct request gets the data-only shell that
        <code>server.ts</code> writes (<code>window.__SSR_STATE__</code>, no
        Angular).
      </p>
      @if (data(); as d) {
        <p data-testid="profile-data">{{ d.id }} — {{ d.name }}</p>
      }
    </main>
  `,
})
export class UserProfileComponent {
  private readonly route = injectRoute();

  readonly data = computed<ProfileData | undefined>(
    () => this.route.routeState().route.context.data as ProfileData | undefined,
  );
}
