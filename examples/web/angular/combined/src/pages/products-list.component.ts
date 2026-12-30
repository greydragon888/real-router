import { Component, computed, effect, signal } from "@angular/core";
import { injectNavigator, injectRoute, RealLink } from "@real-router/angular";

import { PRODUCTS_PAGE_SIZE } from "../../../../../shared/api";
import { store } from "../../../../../shared/store";
import { errorKey, productsKey, productsQuery } from "../routes";

import type { Product } from "../../../../../shared/api";

@Component({
  selector: "products-list",
  imports: [RealLink],
  template: `
    <div>
      <h1>Products</h1>
      <div
        style="display: flex; gap: 12px; align-items: flex-end; margin-bottom: 16px;"
      >
        <div class="form-group">
          <label for="sort-select">Sort by</label>
          <select
            id="sort-select"
            [value]="query().sort"
            (change)="sortBy($event)"
          >
            <option value="name">Name</option>
            <option value="price">Price</option>
            <option value="date">Newest</option>
          </select>
        </div>
        <button
          [attr.aria-disabled]="isFirstPage()"
          [style.opacity]="isFirstPage() ? 0.5 : 1"
          (click)="isFirstPage() || show({ page: query().page - 1 })"
        >
          ← Previous
        </button>
        <span role="status">
          Page <strong>{{ query().page }}</strong>
        </span>
        <button
          [attr.aria-disabled]="isLastPage()"
          [style.opacity]="isLastPage() ? 0.5 : 1"
          (click)="isLastPage() || show({ page: query().page + 1 })"
        >
          Next →
        </button>
      </div>
      @if (error()) {
        <p>Error: {{ error() }}</p>
      } @else if (products(); as list) {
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
        } @empty {
          <p>No products on this page.</p>
        }
      } @else {
        <div>
          <span class="spinner"></span>
          <span style="margin-left: 12px;">Loading products…</span>
        </div>
      }
    </div>
  `,
})
export class ProductsListComponent {
  private readonly state = injectRoute();
  private readonly navigator = injectNavigator();
  // Bumped on every store change, so the reads below run again; the key
  // follows the route's `?page` and `?sort`.
  private readonly revision = signal(0);
  private readonly key = computed(() => productsKey(this.query()));

  readonly query = computed(() =>
    productsQuery(this.state.routeState().route.search),
  );
  readonly products = computed(() => {
    this.revision();

    return store.get(this.key()) as Product[] | undefined;
  });
  readonly error = computed(() => {
    this.revision();

    return store.get(errorKey(this.key())) as string | null | undefined;
  });
  // `aria-disabled` and not `disabled`: a button that gets disabled loses the
  // focus, and a new query of the page gives it to nothing else.
  readonly isFirstPage = computed(() => this.query().page <= 1);
  readonly isLastPage = computed(
    () => (this.products()?.length ?? 0) < PRODUCTS_PAGE_SIZE,
  );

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

  sortBy(event: Event): void {
    this.show({ sort: (event.target as HTMLSelectElement).value, page: 1 });
  }

  // The URL names the page: the route's hook loads it, and `?lang` stays.
  show(search: { page?: number; sort?: string }): void {
    void this.navigator.navigate(
      "products",
      {},
      { ...this.state.routeState().route.search, ...search },
    );
  }
}
