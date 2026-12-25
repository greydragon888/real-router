import {
  Directive,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from "@angular/core";
import { createActiveSource } from "@real-router/sources";

import {
  buildHref,
  navigateWithHash,
  resolveLinkTarget,
  shouldNavigate,
  targetsAnotherContext,
} from "../dom-utils";
import { injectRouter } from "../functions/injectRouter";
import { createStableParams } from "../internal/createStableParams";
import { subscribeSourceToSignal } from "../internal/subscribeSourceToSignal";

import type {
  Params,
  NavigationOptions,
  NavigationTarget,
  SearchParams,
} from "@real-router/core";

const NOOP_CATCH = (): void => {};

// The clicks that a link has taken. One around it leaves them alone:
// it cannot go by `defaultPrevented`, which Angular sets too, when a `(click)` in a
// template returns `false` and on a click that it replays after hydration.
const taken = new WeakSet<Event>();

// Frozen no-params singleton — used where navigation/href building need a
// concrete object. The `routeParams` input itself defaults to `undefined` (NOT
// this); the comment on that input says why (#776).
const EMPTY_PARAMS = Object.freeze({});

@Directive({
  selector: "a[realLink]",
  host: {
    "(click)": "onClick($event)",
  },
})
export class RealLink {
  readonly routeName = input<string>("");
  // Default `undefined` (NOT {}): an omitted `routeParams` must reach
  // `createActiveSource` (via `stableParams`) as `undefined`. A default-options
  // link then takes its fast path and shares the per-router name selector with
  // every such link and `injectIsActiveRoute(name)`; off that path,
  // `createActiveRouteSource` keys `undefined` as "" and serves every consumer
  // asking the same question from one entry. Defaulting to {} would miss the
  // fast path and key "{}", splitting the link from the router subscription it
  // shares (#776).
  readonly routeParams = input<Params | undefined>(undefined);
  /**
   * Query (search) params for the link's target (RFC-4 M2, #1548) — parallel to
   * `routeParams`, the path/query split's view-layer channel.
   */
  readonly routeSearch = input<SearchParams | undefined>(undefined);
  /**
   * Descriptor form (RFC-4 M2 B2, #1548): `[to]="{ name, params?, search? }"` —
   * mutually exclusive with the routeName/routeParams/routeSearch channels
   * (runtime dev-warn on conflict via `resolveLinkTarget`, `to` wins).
   */
  readonly to = input<NavigationTarget | undefined>(undefined);
  readonly routeOptions = input<NavigationOptions>({});
  readonly activeClassName = input<string>("active");
  readonly activeStrict = input(false);
  readonly ignoreQueryParams = input(true);
  /**
   * URL fragment (decoded form, no leading "#") (#532).
   * - omitted/`undefined` → preserve current fragment on same-route navigation
   * - `""` → clear fragment
   * - non-empty → set fragment
   */
  readonly hash = input<string | undefined>(undefined);

  private readonly router = injectRouter();
  private readonly anchor = inject(ElementRef)
    .nativeElement as HTMLAnchorElement;
  private readonly isActive = signal(false);
  // Content-stable `routeParams` (#988). A binding that hands a fresh object of
  // the same content (a method call in the template, a `@for` refreshed with
  // equal items) changes the raw signal input's identity while the param
  // content stays the same. Feeding the stabilized signal to the `href`
  // computed and the source-creation effect lets both bail (Object.is on the
  // cached reference) until param content actually changes — mirrors the Vue
  // `<Link>` fix. `routeSearch` is read raw.
  private readonly stableParams = createStableParams(this.routeParams);
  // `href` is computed from signal inputs only — Angular's default Object.is
  // equality already collapses repeated `string` results, so no custom
  // comparator is required (review §8b note 3 — applies after verifying that
  // `buildHref` returns a primitive).
  private readonly href = computed(() => {
    const resolved = resolveLinkTarget(
      this.to(),
      this.routeName(),
      this.stableParams(),
      this.routeSearch(),
    );

    return buildHref(
      this.router,
      resolved.name,
      resolved.params ?? EMPTY_PARAMS,
      resolved.search,
      this.hash(),
    );
  });
  private prevActiveClass = "";
  private prevHref: string | undefined = undefined;
  // Skip-same-value: only re-touch the DOM `class` list when the active state
  // actually flipped. Without this, every navigation that re-fires the active
  // source still issues a `classList.toggle` no-op (review §8b MEDIUM).
  private prevActive: boolean | undefined = undefined;

  constructor() {
    // Reactive source-creation effect (#630 fix) — see
    // `packages/angular/CLAUDE.md` → "Directives use constructor + effect()".
    // Reading signal inputs inside `effect()` re-creates the active-route
    // source whenever any input changes; `onCleanup` tears the previous
    // subscription down.
    effect((onCleanup) => {
      // Fast path (#1103) for default-options links — shared name selector
      // instead of a per-link source; see `createActiveSource`.
      // Resolve the two prop forms (RFC-4 M2 B2, #1548): `to` supersedes the
      // channel inputs (dev-warn on conflict).
      const resolved = resolveLinkTarget(
        this.to(),
        this.routeName(),
        this.stableParams(),
        this.routeSearch(),
      );

      const source = createActiveSource(
        this.router,
        resolved.name,
        resolved.params,
        resolved.search,
        this.activeStrict(),
        this.ignoreQueryParams(),
        this.hash(),
      );

      onCleanup(
        subscribeSourceToSignal(source, (snap) => {
          // Pure-href refresh: when the active flag did not change, only the
          // href may have moved (e.g. param-only update on a parent route).
          // Skip the classList work in that branch (review §8b MEDIUM).
          if (snap === this.prevActive) {
            this.isActive.set(snap);
            this.updateHref();

            return;
          }

          this.prevActive = snap;
          this.isActive.set(snap);
          this.updateHref();
          this.updateActiveClass();
        }),
      );
    });
  }

  onClick(event: MouseEvent): void {
    if (
      taken.has(event) ||
      !shouldNavigate(event) ||
      targetsAnotherContext(this.anchor.target)
    ) {
      return;
    }

    taken.add(event);
    event.preventDefault();
    const resolved = resolveLinkTarget(
      this.to(),
      this.routeName(),
      this.routeParams(),
      this.routeSearch(),
    );

    navigateWithHash(
      this.router,
      resolved.name,
      resolved.params ?? EMPTY_PARAMS,
      resolved.search,
      this.hash(),
      this.routeOptions(),
    ).catch(NOOP_CATCH);
  }

  private updateHref(): void {
    const href = this.href();

    if (href === this.prevHref) {
      return;
    }

    this.prevHref = href;

    if (href === undefined) {
      this.anchor.removeAttribute("href");

      return;
    }

    this.anchor.setAttribute("href", href);
  }

  private updateActiveClass(): void {
    const activeClass = this.activeClassName();

    if (this.prevActiveClass && this.prevActiveClass !== activeClass) {
      this.anchor.classList.remove(this.prevActiveClass);
    }

    if (activeClass) {
      this.anchor.classList.toggle(activeClass, this.isActive());
    }

    this.prevActiveClass = activeClass;
  }
}
