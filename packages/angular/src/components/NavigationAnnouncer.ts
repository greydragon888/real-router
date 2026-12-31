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
import type { Router, State } from "@real-router/core";
import type { SubscribeState } from "@real-router/core/types";

const objectCreate = Object.create;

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
    const { zone } = this;
    const router = skipPageLoadCommits(this.router);
    // A commit comes in the zone of the code that navigates.
    const outside = objectCreate(router, {
      subscribe: {
        value: (announce: (commit: SubscribeState) => void) =>
          router.subscribe((commit) => {
            zone.runOutsideAngular(() => {
              announce(commit);
            });
          }),
      },
    }) as Router;

    // The announcer hears each key and each press on the page, and a timer of its own
    // looks for the heading of a new one. In Angular's zone each of them would ask for
    // a render.
    this.announcer = zone.runOutsideAngular(() =>
      createRouteAnnouncer(outside, () => this.readOptions()),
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
