import { Link, useRoute, useRouter } from "@real-router/react";
import { Fragment } from "react";

import { routeChain, routeMeta, text } from "../meta";

import type { JSX } from "react";

/** A crumb for each route on the way that has a `breadcrumb`. */
export function Breadcrumbs(): JSX.Element | null {
  const router = useRouter();
  const { route } = useRoute();

  const crumbs = routeChain(route.name)
    .map((name) => ({
      name,
      label: text(routeMeta(router, name).breadcrumb, route),
    }))
    .filter(
      (crumb): crumb is { name: string; label: string } =>
        crumb.label !== undefined,
    );

  if (crumbs.length === 0) {
    return null;
  }

  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      {crumbs.map((crumb, index) => (
        <Fragment key={crumb.name}>
          {index > 0 && <span aria-hidden="true">/</span>}
          {index === crumbs.length - 1 ? (
            <span aria-current="page">{crumb.label}</span>
          ) : (
            // A route takes the params it declares and drops the rest.
            <Link routeName={crumb.name} routeParams={route.params}>
              {crumb.label}
            </Link>
          )}
        </Fragment>
      ))}
    </nav>
  );
}
