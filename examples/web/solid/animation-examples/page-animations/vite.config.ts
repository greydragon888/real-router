import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [solid()],
  resolve: {
    conditions: ["development"],
    dedupe: ["solid-js"],
  },
  preview: {
    port: 4247,
  },
});
