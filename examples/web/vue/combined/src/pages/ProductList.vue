<script setup lang="ts">
import { Link, useNavigator, useRoute } from "@real-router/vue";
import { computed, onMounted, onUnmounted, shallowRef, watch } from "vue";

import { PRODUCTS_PAGE_SIZE } from "../../../../../shared/api";
import { store } from "../../../../../shared/store";
import { errorKey, productsKey, productsQuery } from "../routes";

import type { Product } from "../../../../../shared/api";

const { route } = useRoute();
const navigator = useNavigator();

const query = computed(() => productsQuery(route.value.search));
const key = computed(() => productsKey(query.value));
const products = shallowRef<Product[] | undefined>();
const error = shallowRef<string | null | undefined>();

function read(): void {
  products.value = store.get(key.value) as Product[] | undefined;
  error.value = store.get(errorKey(key.value)) as string | null | undefined;
}

// Read now, and again when `?page` or `?sort` changes.
watch(key, read, { immediate: true });

let unsub: (() => void) | undefined;

onMounted(() => {
  unsub = store.subscribe(read);
});

onUnmounted(() => {
  unsub?.();
});

// The URL names the page: the route's hook loads it, and `?lang` stays.
function show(search: { page?: number; sort?: string }): void {
  void navigator.navigate("products", {}, { ...route.value.search, ...search });
}

// `aria-disabled` and not `disabled`: a button that gets disabled loses the
// focus, and a new query of the page gives it to nothing else.
const isFirstPage = computed(() => query.value.page <= 1);
const isLastPage = computed(
  () => (products.value?.length ?? 0) < PRODUCTS_PAGE_SIZE,
);
</script>

<template>
  <div>
    <h1>Products</h1>
    <div
      :style="{
        display: 'flex',
        gap: '12px',
        alignItems: 'flex-end',
        marginBottom: '16px',
      }"
    >
      <div class="form-group">
        <label for="sort-select">Sort by</label>
        <select
          id="sort-select"
          :value="query.sort"
          @change="
            show({ sort: ($event.target as HTMLSelectElement).value, page: 1 })
          "
        >
          <option value="name">Name</option>
          <option value="price">Price</option>
          <option value="date">Newest</option>
        </select>
      </div>
      <button
        :aria-disabled="isFirstPage"
        :style="{ opacity: isFirstPage ? 0.5 : 1 }"
        @click="isFirstPage || show({ page: query.page - 1 })"
      >
        ← Previous
      </button>
      <span role="status">
        Page <strong>{{ query.page }}</strong>
      </span>
      <button
        :aria-disabled="isLastPage"
        :style="{ opacity: isLastPage ? 0.5 : 1 }"
        @click="isLastPage || show({ page: query.page + 1 })"
      >
        Next →
      </button>
    </div>
    <p v-if="error">Error: {{ error }}</p>
    <div v-else-if="products === undefined">
      <span class="spinner" />
      <span :style="{ marginLeft: '12px' }">Loading products…</span>
    </div>
    <p v-else-if="products.length === 0">No products on this page.</p>
    <template v-else>
      <div v-for="product in products" :key="product.id" class="card">
        <strong>{{ product.name }}</strong>
        <span :style="{ marginLeft: '8px', color: '#888' }"
          >${{ product.price }}</span
        >
        <p>{{ product.description }}</p>
        <Link routeName="products.detail" :routeParams="{ id: product.id }">
          View Details →
        </Link>
      </div>
    </template>
  </div>
</template>
