import solidPlugin from "@solidjs/vite-plugin";

import { adapterBuild } from "./base.mts";

export default adapterBuild("solid", "adapter-bench/apps/solid.tsx", [
  solidPlugin(),
]);
