import {
  ChangeDetectorRef,
  DestroyRef,
  Directive,
  effect,
  inject,
  Input,
  signal,
  untracked,
  ViewContainerRef,
} from "@angular/core";

import { createPage, rethrowLater, SHOWN } from "./pages";
import { renderNow } from "./render";

import type { Outlet } from "./pages";
import type { TemplateRef, ViewRef } from "@angular/core";

/**
 * The page of a `RouteView`, between two of them (#2946): the one that is left
 * closes as the view hears of the navigation, and the next one opens behind the
 * announcement. So does one that was paused and stays after all.
 */
@Directive({ selector: "[pageOutlet]" })
export class PageOutlet implements Outlet {
  /** The template the view shows once it hears the route the router is on. */
  @Input({ required: true }) nextPage!: () => TemplateRef<unknown> | null;

  @Input({ required: true })
  set pageOutlet(template: TemplateRef<unknown> | null) {
    this.template = template;
    this.due = template;
    this.close(this.container.get(0));
    this.ask();
  }

  private readonly container = inject(ViewContainerRef);
  private readonly view = inject(ChangeDetectorRef);
  private readonly shown = inject(SHOWN);
  private readonly pages = this.shown.pages;
  private readonly asked = signal(0);
  private template: TemplateRef<unknown> | null = null;
  /** The template, while its page is yet to open. */
  private due: TemplateRef<unknown> | null = null;
  /** The router has left what the view shows, and the view has had no turn since. */
  private isBehind = false;

  constructor() {
    this.pages?.outlets.add(this);
    // The page goes with the view, and that view may be in another page.
    inject(DestroyRef).onDestroy(() => {
      this.pages?.outlets.delete(this);
      this.end();
    });
    // An effect of the view, not a hook: a signal brings Angular's pass to the
    // view wherever it is set, and in the first pass of a view a nested one
    // calls no `ngDoCheck`.
    effect(() => {
      this.asked();

      // Its `[routeNode]` may follow the route: the page is the next one then.
      const isNext = this.nextPage() === this.template;

      if (isNext && !this.pages?.postpones()) {
        this.stay();
        this.show();
      }
    });
  }

  pause(): void {
    if (this.isAway()) {
      this.isBehind = true;
      this.shown.page?.hold();
      this.container.get(0)?.detach();
    } else {
      // The router may be back, and the view may have no turn to come.
      this.ask();
    }
  }

  ask(): void {
    if (this.isWaiting()) {
      this.asked.update((times) => times + 1);
    }
  }

  // What the page throws as it opens does not keep the others from opening.
  open(): void {
    if (!this.isWaiting()) {
      return;
    }

    try {
      renderNow(this.view);
    } catch (error) {
      rethrowLater(error);
    }
  }

  /** Whether a page is to open, to come back or to go. */
  private isWaiting(): boolean {
    return this.isBehind || this.due !== null;
  }

  // The effect that navigates, if one does, depends on nothing read here. A view
  // that has not told its next page yet stays. One that cannot tell it, for a
  // mistyped marker, fails in its own turn, not in that of the one that asks.
  private isAway(): boolean {
    try {
      return untracked(this.nextPage) !== this.template;
    } catch {
      return false;
    }
  }

  private stay(): void {
    this.isBehind = false;
    this.container.get(0)?.reattach();
    this.shown.page?.release();
  }

  private show(): void {
    const { due: template, pages, shown } = this;

    if (!template) {
      return;
    }

    const page = pages && createPage(shown.around, pages);
    let view: ViewRef;

    this.due = null;
    shown.page = page;

    try {
      view = this.container.createEmbeddedView(template);
    } catch (error) {
      // What the page created before the throw stays subscribed.
      if (page) {
        page.isBroken = true;
      }

      this.end();

      throw error;
    }

    // The page navigated as it was created: its effects run for no route. The
    // view may have had its turn meanwhile, for this template as well.
    if (this.hasHeard(template)) {
      this.close(view);
    } else if (this.isAway()) {
      this.due = template;
      this.close(view);
    }
  }

  private hasHeard(opened: TemplateRef<unknown>): boolean {
    return this.due !== null || this.template !== opened;
  }

  // The page finds its own route as it goes. What it throws then does not keep
  // the next one from opening.
  private close(view: ViewRef | null): void {
    if (!view) {
      return;
    }

    try {
      view.destroy();
    } catch (error) {
      rethrowLater(error);
    }

    this.end();
  }

  private end(): void {
    const { page } = this.shown;

    if (page) {
      this.pages?.end(page);
      this.shown.page = null;
    }
  }
}
