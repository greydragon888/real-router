import { Link, RouteView, useRoute } from "@real-router/react";

import { errorKey, orderId, orderKey } from "../data";
import { useStoreValue } from "../useStoreValue";
import { Loading } from "./Loading";
import { Payments } from "./Payments";

import type { Order } from "../../../../../shared/api";
import type { JSX } from "react";

const tabs = [
  { routeName: "orders.order", label: "Lines" },
  { routeName: "orders.order.payments", label: "Payments" },
];

function Lines({ order }: Readonly<{ order: Order }>): JSX.Element {
  return (
    <table aria-label="Lines">
      <tbody>
        {order.lines.map((line) => (
          <tr key={line.product}>
            <td>{line.product}</td>
            <td>× {line.quantity}</td>
            <td>${line.price * line.quantity}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function OrderLayout(): JSX.Element {
  const { route } = useRoute();
  const id = orderId(route.params);
  const order = useStoreValue(orderKey(id)) as Order | null | undefined;
  const error = useStoreValue(errorKey(orderKey(id))) as
    string | null | undefined;

  if (error) {
    return <p>Error: {error}</p>;
  }

  if (order === undefined) {
    return <Loading what={`order #${id}`} />;
  }

  if (order === null) {
    return <p>No order #{id}.</p>;
  }

  return (
    <div>
      <h2>Order #{order.id}</h2>
      <p style={{ color: "#888" }}>
        {order.customer} · ${order.total} · {order.status}
      </p>
      <nav
        aria-label="Tabs"
        style={{ display: "flex", gap: "16px", margin: "16px 0" }}
      >
        {tabs.map((tab) => (
          <Link
            key={tab.routeName}
            routeName={tab.routeName}
            routeParams={{ id }}
            activeStrict
            style={{
              fontWeight: route.name === tab.routeName ? "bold" : "normal",
            }}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <RouteView nodeName="orders.order">
        <RouteView.Self>
          <Lines order={order} />
        </RouteView.Self>
        <RouteView.Match segment="payments">
          <Payments />
        </RouteView.Match>
      </RouteView>
    </div>
  );
}
