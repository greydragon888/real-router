import { Component, effect, signal } from "@angular/core";
import { RealLink } from "@real-router/angular";

import { store } from "../../../../../shared/store";
import { errorKey, PRODUCTS_KEY } from "../routes";

import type { Product } from "../../../../../shared/api";

@Component({
  selector: "products-list",
  imports: [RealLink],
  template: `
    @if (error()) {
      <div>
        <h1>Products</h1>
        <p>Error: {{ error() }}</p>
      </div>
    } @else if (products(); as list) {
      <div>
        <h1>Products</h1>
        @for (product of list; track product.id) {
          <div class="card">
            <strong>{{ product.name }}</strong>
            <span style="margin-left: 8px; color: #888;"
              >\${{ product.price }}</span
            >
            <p>{{ product.description }}</p>
            <a
              realLink
              routeName="products.detail"
              [routeParams]="{ id: product.id }"
            >
              View Details →
            </a>
          </div>
        }
      </div>
    } @else {
      <div>
        <h1>Products</h1>
        <span class="spinner"></span>
        <span style="margin-left: 12px;">Loading products…</span>
      </div>
    }
  `,
})
export class ProductsListComponent {
  readonly products = signal<Product[] | undefined>(
    store.get(PRODUCTS_KEY) as Product[] | undefined,
  );
  readonly error = signal<string | null | undefined>(
    store.get(errorKey(PRODUCTS_KEY)) as string | null | undefined,
  );

  constructor() {
    const unsub = store.subscribe(() => {
      this.products.set(store.get(PRODUCTS_KEY) as Product[] | undefined);
      this.error.set(
        store.get(errorKey(PRODUCTS_KEY)) as string | null | undefined,
      );
    });

    effect((onCleanup) => {
      onCleanup(() => {
        unsub();
      });
    });
  }
}
