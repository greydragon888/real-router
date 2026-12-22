import { Link, RouteView, useRoute } from "@real-router/react";

import type { Route } from "@real-router/core";
import type { JSX } from "react";

interface Report {
  id: string;
  title: string;
  summary: string;
  archived: boolean;
}

const reports: readonly Report[] = [
  {
    id: "q3-revenue",
    title: "Q3 revenue",
    summary: "Revenue grew 12% over Q2, led by annual plans.",
    archived: false,
  },
  {
    id: "churn",
    title: "Customer churn",
    summary: "Monthly churn fell to 2.1% after the onboarding change.",
    archived: false,
  },
  {
    id: "q2-revenue",
    title: "Q2 revenue",
    summary: "Revenue grew 4% over Q1.",
    archived: true,
  },
];

/**
 * The routes under `reports`, added when this module loads. A static segment
 * is matched before a parameter, so `/reports/archive` is the archive.
 */
export const routes: Route[] = [
  { name: "archive", path: "/archive" },
  { name: "report", path: "/:id" },
];

function ReportList({ archived }: Readonly<{ archived: boolean }>) {
  return (
    <ul>
      {reports
        .filter((report) => report.archived === archived)
        .map((report) => (
          <li key={report.id}>
            <Link routeName="reports.report" routeParams={{ id: report.id }}>
              {report.title}
            </Link>
          </li>
        ))}
    </ul>
  );
}

function ReportPage() {
  const { route } = useRoute();
  const id = route.params.id as string;
  const report = reports.find((entry) => entry.id === id);

  if (report === undefined) {
    return <p>No report is named “{id}”.</p>;
  }

  return (
    <article>
      <h2>{report.title}</h2>
      <p>{report.summary}</p>
    </article>
  );
}

/** The feature's page: its own menu and a view of the routes under it. */
export function Page(): JSX.Element {
  return (
    <div className="card">
      <h1>Reports</h1>
      <nav aria-label="Reports" style={{ display: "flex", gap: "16px" }}>
        <Link routeName="reports" activeClassName="active">
          Current
        </Link>
        <Link routeName="reports.archive" activeClassName="active">
          Archive
        </Link>
      </nav>
      <RouteView nodeName="reports">
        <RouteView.Self>
          <ReportList archived={false} />
        </RouteView.Self>
        <RouteView.Match segment="archive">
          <ReportList archived />
        </RouteView.Match>
        <RouteView.Match segment="report">
          <ReportPage />
        </RouteView.Match>
      </RouteView>
    </div>
  );
}
