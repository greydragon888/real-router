import {
  Component,
  inject,
  DestroyRef,
  input,
  NgZone,
  type OnInit,
} from "@angular/core";

import { createRouteAnnouncer, skipPageLoadCommits } from "../dom-utils";
import { injectRouter } from "../functions/injectRouter";

import type { RouteAnnouncerOptions } from "../dom-utils";
import type { State } from "@real-router/core";

@Component({
  selector: "navigation-announcer",
  template: "",
})
export class NavigationAnnouncer implements OnInit {
  /**
   * Optional announcer customization — mirrors the `announceNavigation`
   * options exposed by the react/preact/vue/solid/svelte adapters.
   * `prefix` overrides the default `"Navigated to "`; `getAnnouncementText`
   * computes the full announcement from the resolved route (falling back to
   * the default `h1 → title → route-name` chain on empty/throw). Both are read
   * at each announcement, so a binding that changes changes the text (#3335).
   */
  readonly prefix = input<string>();
  readonly getAnnouncementText = input<(route: State) => string>();

  private readonly router = injectRouter();
  private readonly zone = inject(NgZone);
  private announcer: { destroy: () => void } | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.announcer?.destroy();
    });
  }

  ngOnInit(): void {
    // The announcer hears each key and each press on the page, and in Angular's
    // zone each of them would ask for a render.
    this.announcer = this.zone.runOutsideAngular(() =>
      createRouteAnnouncer(skipPageLoadCommits(this.router), () =>
        this.readOptions(),
      ),
    );
  }

  private readOptions(): RouteAnnouncerOptions {
    const prefix = this.prefix();
    const getAnnouncementText = this.getAnnouncementText();

    // Omit unset fields so the object stays assignable to
    // `RouteAnnouncerOptions` under exactOptionalPropertyTypes (`{ prefix:
    // undefined }` is rejected). An empty object is equivalent to no options.
    return {
      ...(prefix !== undefined && { prefix }),
      ...(getAnnouncementText !== undefined && { getAnnouncementText }),
    };
  }
}
