<script setup lang="ts">
import { Link, useRoute } from "@real-router/vue";
import { computed, onMounted, onUnmounted, shallowRef, watch } from "vue";

import { store } from "../../../../../shared/store";
import { errorKey, productId, productKey } from "../routes";

import type { Product } from "../../../../../shared/api";

const { route } = useRoute();

const key = computed(() => productKey(productId(route.value.params)));
const product = shallowRef<Product | null | undefined>();
const error = shallowRef<string | null | undefined>();

function read(): void {
  product.value = store.get(key.value) as Product | null | undefined;
  error.value = store.get(errorKey(key.value)) as string | null | undefined;
}

// Read now, and again when the route's `:id` changes.
watch(key, read, { immediate: true });

let unsub: (() => void) | undefined;

onMounted(() => {
  unsub = store.subscribe(read);
});

onUnmounted(() => {
  unsub?.();
});
</script>

<template>
  <div v-if="error">
    <h1>Product</h1>
    <p>Error: {{ error }}</p>
    <Link routeName="products">← Back to Products</Link>
  </div>
  <div v-else-if="product === undefined">
    <h1>Product</h1>
    <span class="spinner" />
    <span :style="{ marginLeft: '12px' }">Loading product…</span>
  </div>
  <div v-else-if="product === null">
    <h1>Product</h1>
    <p>Product not found.</p>
    <Link routeName="products">← Back to Products</Link>
  </div>
  <div v-else>
    <h1>{{ product.name }}</h1>
    <div class="card">
      <p><strong>Price:</strong> ${{ product.price }}</p>
      <p><strong>Description:</strong> {{ product.description }}</p>
      <p><strong>ID:</strong> {{ product.id }}</p>
    </div>
    <Link routeName="products">← Back to Products</Link>
  </div>
</template>
