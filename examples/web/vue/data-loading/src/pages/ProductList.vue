<script setup lang="ts">
import { Link } from "@real-router/vue";
import { onMounted, onUnmounted, shallowRef } from "vue";

import { store } from "../../../../../shared/store";
import { errorKey, PRODUCTS_KEY } from "../routes";

import type { Product } from "../../../../../shared/api";

const products = shallowRef<Product[] | undefined>(
  store.get(PRODUCTS_KEY) as Product[] | undefined,
);
const error = shallowRef<string | null | undefined>(
  store.get(errorKey(PRODUCTS_KEY)) as string | null | undefined,
);

let unsub: (() => void) | undefined;

onMounted(() => {
  unsub = store.subscribe(() => {
    products.value = store.get(PRODUCTS_KEY) as Product[] | undefined;
    error.value = store.get(errorKey(PRODUCTS_KEY)) as
      string | null | undefined;
  });
});

onUnmounted(() => {
  unsub?.();
});
</script>

<template>
  <div v-if="error">
    <h1>Products</h1>
    <p>Error: {{ error }}</p>
  </div>
  <div v-else-if="products === undefined">
    <h1>Products</h1>
    <span class="spinner" />
    <span :style="{ marginLeft: '12px' }">Loading products…</span>
  </div>
  <div v-else>
    <h1>Products</h1>
    <p>
      Data loaded by the route's <code>onNavigate</code> hook, or fetched ahead
      by its <code>preload</code> when you hover the link.
    </p>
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
  </div>
</template>
