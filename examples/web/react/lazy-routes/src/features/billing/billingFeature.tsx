import { Link, RouteView, useRoute } from "@real-router/react";

import type { Route } from "@real-router/core";
import type { JSX } from "react";

interface Invoice {
  id: string;
  customer: string;
  amount: string;
}

const invoices: readonly Invoice[] = [
  { id: "1042", customer: "Acme", amount: "$1,200.00" },
  { id: "1043", customer: "Globex", amount: "$860.00" },
];

/** The routes under `billing`, added when this module loads. */
export const routes: Route[] = [{ name: "invoice", path: "/invoices/:id" }];

function InvoicePage() {
  const { route } = useRoute();
  const id = route.params.id as string;
  const invoice = invoices.find((entry) => entry.id === id);

  if (invoice === undefined) {
    return <p>No invoice is numbered {id}.</p>;
  }

  return (
    <article>
      <h2>Invoice {invoice.id}</h2>
      <p>
        {invoice.customer} — {invoice.amount}
      </p>
      <Link routeName="billing">All invoices</Link>
    </article>
  );
}

/** The feature's page: the invoices, or the one the address names. */
export function Page(): JSX.Element {
  return (
    <div className="card">
      <h1>Billing</h1>
      <RouteView nodeName="billing">
        <RouteView.Self>
          <ul>
            {invoices.map((invoice) => (
              <li key={invoice.id}>
                <Link
                  routeName="billing.invoice"
                  routeParams={{ id: invoice.id }}
                >
                  Invoice {invoice.id}
                </Link>
              </li>
            ))}
          </ul>
        </RouteView.Self>
        <RouteView.Match segment="invoice">
          <InvoicePage />
        </RouteView.Match>
      </RouteView>
    </div>
  );
}
