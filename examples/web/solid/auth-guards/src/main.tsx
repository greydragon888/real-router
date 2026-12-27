import { RouterProvider } from "@real-router/solid";
import { render } from "@solidjs/web";

import { App } from "./App";
import { router } from "./router";

import "../../../../shared/styles.css";

await router.start();

const rootElement = document.querySelector("#root");

if (rootElement) {
  render(
    () => (
      <RouterProvider router={router}>
        <App />
      </RouterProvider>
    ),
    rootElement,
  );
}
