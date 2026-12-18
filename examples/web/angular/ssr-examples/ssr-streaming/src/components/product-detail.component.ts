import { Component, computed, signal } from "@angular/core";
import { injectRoute } from "@real-router/angular";

import { AnalyticsPixelComponent } from "./analytics-pixel.component";
import { NewsBannerComponent } from "./news-banner.component";
import { QAComponent } from "./qa.component";
import { RelatedItemsComponent } from "./related-items.component";
import { ReviewsComponent } from "./reviews.component";
import { SpecSheetComponent } from "./spec-sheet.component";
import { TechDetailsComponent } from "./tech-details.component";

import type { ProductDetailData } from "../router/loaders";

@Component({
  selector: "product-detail",
  imports: [
    ReviewsComponent,
    RelatedItemsComponent,
    SpecSheetComponent,
    QAComponent,
    TechDetailsComponent,
    NewsBannerComponent,
    AnalyticsPixelComponent,
  ],
  template: `
    @if (data()?.product; as p) {
      <article data-testid="product-detail" [attr.data-product-id]="p.id">
        <h1 data-testid="product-name">{{ p.name }}</h1>
        <p data-testid="product-price">\${{ p.price }}</p>
        <p data-testid="product-description">{{ p.description }}</p>

        <!--
          Reviews: the server renders them, and the block hydrates on the
          first click or keydown inside it; event replay hands that event to
          the component once the chunk has loaded. A chunk that fails to
          load puts @error in place of the server-rendered section. Not
          hydrate on viewport: an event that lands while a viewport-triggered
          hydration loads the chunk is not replayed (Angular 22.3). The
          placeholder and the viewport trigger serve a client render.
        -->
        @defer (on viewport; hydrate on interaction) {
          <reviews-section [productId]="p.id" />
        } @placeholder {
          <p data-testid="reviews-fallback">Loading reviews…</p>
        } @error {
          <p data-testid="reviews-error">Reviews unavailable</p>
        }

        <!--
          Spec sheet: the server renders it, and it hydrates when the
          browser is idle. On a client render the chunk prefetches as soon
          as the placeholder enters the viewport, and the block renders
          only on idle.
        -->
        @defer (on idle; prefetch on viewport; hydrate on idle) {
          <spec-sheet [productId]="p.id" />
        } @placeholder {
          <p data-testid="spec-fallback">Loading specs…</p>
        }

        <!--
          Q&A: no hydrate trigger, so the server sends the placeholder. The
          chunk loads and the section renders only when the user interacts
          with the placeholder (click or keydown), with @loading in between.
          Cheaper than (on hover) for content the user is unlikely to read
          on every visit.
        -->
        @defer (on interaction) {
          <qa-section [productId]="p.id" />
        } @placeholder {
          <button type="button" data-testid="qa-trigger">
            Show customer Q&amp;A
          </button>
        } @loading {
          <p data-testid="qa-loading">Loading Q&amp;A…</p>
        }

        <!--
          Tech details: predicate-based @defer with no hydrate trigger, so
          the server sends the placeholder. The chunk loads and the table
          renders when the showTech() signal flips to true.
        -->
        <button type="button" data-testid="tech-toggle" (click)="toggleTech()">
          {{ showTech() ? "Hide technical details" : "Show technical details" }}
        </button>
        @defer (when showTech()) {
          <tech-details [productId]="p.id" />
        } @placeholder {
          <p data-testid="tech-fallback">
            Click "Show technical details" to load the spec table.
          </p>
        }

        <!--
          News banner: timer-based, with no hydrate trigger, so the server
          sends the placeholder. Renders 1500 ms after the placeholder
          enters the DOM. Useful for "secondary content that should appear
          after the page settles" (announcements, CSAT prompts).
        -->
        @defer (on timer(1500ms)) {
          <news-banner />
        } @placeholder {
          <p data-testid="news-fallback">Banner loading…</p>
        }

        <!--
          Analytics pixel: the server renders it, and it hydrates right
          after bootstrap. Code-split into its own chunk so that the main
          bundle stays small.
        -->
        @defer (on immediate; hydrate on immediate) {
          <analytics-pixel [productId]="p.id" />
        }

        <!--
          Related items: the server renders them, and the block hydrates when
          the pointer moves over it.
        -->
        @defer (on hover; hydrate on hover) {
          <related-items [productId]="p.id" />
        } @placeholder {
          <p data-testid="related-fallback">Loading related items…</p>
        }
      </article>
    } @else {
      <p data-testid="product-not-found">Product not found.</p>
    }
  `,
})
export class ProductDetailComponent {
  private readonly route = injectRoute();

  readonly data = computed<ProductDetailData | undefined>(
    () =>
      this.route.routeState().route.context.data as
        ProductDetailData | undefined,
  );

  readonly showTech = signal(false);

  toggleTech(): void {
    this.showTech.update((v) => !v);
  }
}
