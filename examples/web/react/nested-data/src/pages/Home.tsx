import { Link } from "@real-router/react";

import type { JSX } from "react";

export function Home(): JSX.Element {
  return (
    <div>
      <h1>Nested Data</h1>
      <p>
        Orders, an order and its payments: three nested routes, each with data
        of its own.
      </p>
      <div className="card">
        <h3>What it does</h3>
        <ul style={{ paddingLeft: "20px", marginTop: "8px" }}>
          <li>
            A plugin loads the data of each segment a navigation activates, once
            the navigation commits
          </li>
          <li>
            A deep link such as <code>/orders/2/payments</code> loads all three
            levels
          </li>
          <li>
            Another tab loads only the tab: the order and the list stay as they
            are
          </li>
          <li>
            A load is aborted when a committed navigation leaves its segment,
            not when a navigation merely starts
          </li>
        </ul>
      </div>
      <div style={{ marginTop: "16px" }}>
        <Link routeName="orders.order.payments" routeParams={{ id: "2" }}>
          <button className="primary">Open /orders/2/payments</button>
        </Link>
      </div>
    </div>
  );
}
