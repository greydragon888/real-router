import {
  ChangeDetectorRef,
  Component,
  computed,
  contentChildren,
  effect,
  inject,
  input,
  signal,
  type TemplateRef,
} from "@angular/core";
import { UNKNOWN_ROUTE } from "@real-router/core";
import { startsWithSegment } from "@real-router/route-utils";
import { createLiveRouteNodeSource } from "@real-router/sources";

import { RouteMatch } from "../directives/RouteMatch";
import { RouteNotFound } from "../directives/RouteNotFound";
import { RouteSelf } from "../directives/RouteSelf";
import { injectRouter } from "../functions/injectRouter";
import { PageOutlet } from "../internal/PageOutlet";
import {
  createRender,
  createShown,
  injectPage,
  injectPages,
  SHOWN,
} from "../internal/pages";

import type { State } from "@real-router/core";
import type { RouteSnapshot } from "@real-router/sources";

const EMPTY_SNAPSHOT: RouteSnapshot = {
  route: undefined,
  previousRoute: undefined,
};

@Component({
  selector: "route-view",
  template: `
    <ng-container [nextPage]="nextPage" [pageOutlet]="activeTemplate()" />
  `,
  imports: [PageOutlet],
  providers: [{ provide: SHOWN, useFactory: createShown }],
})
export class RouteView {
  readonly nodeName = input<string>("", { alias: "routeNode" });

  readonly matches = contentChildren(RouteMatch, { descendants: true });
  readonly selfs = contentChildren(RouteSelf, { descendants: true });
  readonly notFounds = contentChildren(RouteNotFound, { descendants: true });

  readonly activeTemplate = computed<TemplateRef<unknown> | null>(() =>
    this.templateFor(this.routeState().route),
  );

  private readonly router = injectRouter();
  private readonly routeState = signal<RouteSnapshot>(EMPTY_SNAPSHOT);

  private readonly source = computed(() =>
    createLiveRouteNodeSource(this.router, this.nodeName()),
  );

  private readonly matchEntries = computed(() => {
    const nodeName = this.nodeName();

    return this.matches().map((match) => {
      const segment = match.routeMatch();

      return {
        match,
        fullSegmentName: nodeName ? `${nodeName}.${segment}` : segment,
      };
    });
  });

  constructor() {
    const pages = injectPages();
    const around = injectPage(pages, { skipSelf: true });
    // #1466: commit the page swap in the click task. The route source notifies
    // in it, but the template only re-renders on a change-detection pass, which
    // zoneless Angular schedules for a later one. The source callback fires from
    // `router.navigate()` (OUTSIDE Angular CD), so a local `detectChanges()` is
    // safe there: it closes the page, and `PageOutlet` opens the next one in a
    // microtask. Mirrors `RealLink`'s direct-DOM write — both bypass the
    // deferred scheduler flush for a same-task commit.
    const render = createRender(inject(ChangeDetectorRef), pages, around);

    // Subscribed in an effect, for a `[routeNode]` that changes (#630) — see
    // `packages/angular/CLAUDE.md` → "Directives use constructor + effect()".
    effect((onCleanup) => {
      const source = this.source();

      // In a page that is left the view keeps what it shows, and goes with it.
      if (around?.left()) {
        return;
      }

      // Initial snapshot — applied during the effect's first flush (inside
      // Angular's change detection), so set the signal ONLY. A re-entrant
      // detectChanges() here would throw.
      this.routeState.set(source.getSnapshot());

      onCleanup(
        source.subscribe(() => {
          this.routeState.set(source.getSnapshot());
          render();
        }),
      );
    });
  }

  // The page this view is about to show: ahead of the view's turn in an
  // announcement its source answers for the route the router is on.
  protected readonly nextPage = (): TemplateRef<unknown> | null =>
    this.templateFor(this.source().getSnapshot().route);

  // Priority: Match → NotFound → Self. Each takes the first marker in
  // declaration order, as the other adapters do (#1439); `contentChildren`
  // resolves them in that order.
  private templateFor(route: State | undefined): TemplateRef<unknown> | null {
    if (!route) {
      return null;
    }

    const { name } = route;

    // `notFounds()` and `selfs()` are signal queries, registered by a compiler
    // transform: the jit test project leaves them empty, and
    // `tests/aot/routeview-fallback.aot.test.ts` runs these two (#1512).
    if (name === UNKNOWN_ROUTE) {
      // No segment is under the 404. A `[routeNode]` that follows the route is
      // the 404's own name there: `startsWithSegment` throws for it, and
      // `routeSelf` could fire as well.
      const first = this.notFounds().at(0);

      if (first) {
        return first.templateRef;
      }
    } else {
      for (const { match, fullSegmentName } of this.matchEntries()) {
        if (startsWithSegment(name, fullSegmentName)) {
          return match.templateRef;
        }
      }
    }

    if (name === this.nodeName()) {
      const first = this.selfs().at(0);

      if (first) {
        return first.templateRef;
      }
    }

    return null;
  }
}
