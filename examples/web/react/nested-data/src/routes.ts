import type { Options, Route } from "@real-router/core";

// Three levels, each with data of its own: the list, the order, its payments.
// `orders.order` is the order's first tab, its lines.
export const routes: Route[] = [
  { name: "home", path: "/" },
  {
    name: "orders",
    path: "/orders",
    children: [
      {
        name: "order",
        path: "/:id",
        children: [{ name: "payments", path: "/payments" }],
      },
    ],
  },
];

export const routerOptions: Partial<Options> = {
  defaultRoute: "home",
  allowNotFound: true,
};
