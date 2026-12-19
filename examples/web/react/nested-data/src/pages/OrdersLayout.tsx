import { Link, RouteView } from "@real-router/react";

import { errorKey, ORDERS_KEY, REQUESTS_KEY } from "../data";
import { useStoreValue } from "../useStoreValue";
import { Loading } from "./Loading";
import { OrderLayout } from "./OrderLayout";

import type { OrderSummary } from "../../../../../shared/api";
import type { DataRequest } from "../data";
import type { JSX } from "react";

function OrderList(): JSX.Element {
  const orders = useStoreValue(ORDERS_KEY) as OrderSummary[] | undefined;
  const error = useStoreValue(errorKey(ORDERS_KEY)) as
    string | null | undefined;

  if (error) {
    return <p>Error: {error}</p>;
  }

  if (orders === undefined) {
    return <Loading what="orders" />;
  }

  return (
    <ul aria-label="Orders" style={{ listStyle: "none", padding: 0 }}>
      {orders.map((order) => (
        <li key={order.id} className="card">
          <Link routeName="orders.order" routeParams={{ id: order.id }}>
            Order #{order.id}
          </Link>
          <div style={{ color: "#888" }}>
            {order.customer} · ${order.total} · {order.status}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Requests(): JSX.Element {
  const requests =
    (useStoreValue(REQUESTS_KEY) as DataRequest[] | undefined) ?? [];

  return (
    <div className="card" style={{ marginTop: "24px" }}>
      <h3>Requests</h3>
      <ul
        aria-label="Requests"
        style={{ paddingLeft: "20px", marginTop: "8px" }}
      >
        {requests.map((request) => (
          <li key={request.id} data-status={request.status}>
            <code>{request.key}</code> — {request.status}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OrdersLayout(): JSX.Element {
  return (
    <div>
      <h1>Orders</h1>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "220px 1fr",
          gap: "24px",
          alignItems: "start",
        }}
      >
        <OrderList />
        <section aria-label="Order">
          <RouteView nodeName="orders">
            <RouteView.Self>
              <p style={{ color: "#888" }}>Pick an order.</p>
            </RouteView.Self>
            <RouteView.Match segment="order">
              <OrderLayout />
            </RouteView.Match>
          </RouteView>
        </section>
      </div>
      <Requests />
    </div>
  );
}
