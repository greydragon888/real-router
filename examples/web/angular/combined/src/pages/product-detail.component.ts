import { Component, computed, effect, signal } from "@angular/core";
import { injectRoute, RealLink } from "@real-router/angular";

import { store } from "../../../../../shared/store";
import { errorKey, productId, productKey } from "../routes";

import type { Product } from "../../../../../shared/api";

@Component({
  selector: "product-detail",
  imports: [RealLink],
  template: `
    @if (error()) {
      <div>
        <h1>Product Detail</h1>
        <p>Error: {{ error() }}</p>
        <a realLink routeName="products">← Back to Products</a>
      </div>
    } @else if (product() === undefined) {
      <div>
        <h1>Product Detail</h1>
        <span class="spinner"></span>
        <span style="margin-left: 12px;">Loading…</span>
      </div>
    } @else if (product(); as p) {
      <div>
        <h1>{{ p.name }}</h1>
        <div class="card">
          <p><strong>Price:</strong> \${{ p.price }}</p>
          <p><strong>Description:</strong> {{ p.description }}</p>
        </div>
        <a realLink routeName="products">← Back to Products</a>
      </div>
    } @else {
      <div>
        <h1>Product Detail</h1>
        <p>No product data.</p>
        <a realLink routeName="products">← Back to Products</a>
      </div>
    }
  `,
})
export class ProductDetailComponent {
  private readonly state = injectRoute();
  // Bumped on every store change, so the reads below run again; the key
  // follows the route's `:id`.
  private readonly revision = signal(0);
  private readonly key = computed(() =>
    productKey(productId(this.state.routeState().route.params)),
  );

  readonly product = computed(() => {
    this.revision();

    return store.get(this.key()) as Product | null | undefined;
  });
  readonly error = computed(() => {
    this.revision();

    return store.get(errorKey(this.key())) as string | null | undefined;
  });

  constructor() {
    const unsub = store.subscribe(() => {
      this.revision.update((value) => value + 1);
    });

    effect((onCleanup) => {
      onCleanup(() => {
        unsub();
      });
    });
  }
}
