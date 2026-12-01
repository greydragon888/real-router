import { Link } from "@real-router/react";

import { reportKey } from "../router/keys";
import { useStoreValue } from "../StoreProvider";

import type { Period, SalesReport } from "../types";
import type { JSX } from "react";

export function Report({ period }: { period: Period }): JSX.Element {
  const report = useStoreValue(reportKey(period)) as SalesReport | undefined;

  return (
    <section>
      <h1>Sales report — {period}</h1>
      <p>
        <Link routeName="report" routeSearch={{ period: "week" }}>
          Week
        </Link>
        {" | "}
        <Link routeName="report" routeSearch={{ period: "month" }}>
          Month
        </Link>
      </p>
      {report === undefined ? (
        <p data-testid="report-loading">Loading report…</p>
      ) : (
        <dl data-testid="report">
          <dt>Orders</dt>
          <dd>{report.orders}</dd>
          <dt>Revenue</dt>
          <dd>${report.revenue}</dd>
        </dl>
      )}
    </section>
  );
}
