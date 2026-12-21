import type { JSX } from "react";

export function Home(): JSX.Element {
  return (
    <div className="card">
      <p>
        Every route here carries fields of its own — <code>title</code>,{" "}
        <code>breadcrumb</code> and <code>requiredPermissions</code> — and the
        code reads them with <code>getPluginApi(router).getRouteConfig()</code>:
        the heading and the tab&apos;s title, the breadcrumbs, the menu&apos;s
        notes and one guard per route that requires something.
      </p>
      <ul>
        <li>
          Switch the role and watch the menu: a closed link says what it needs,
          and following it shows why the guard refused.
        </li>
        <li>
          Open a project as an editor, then its settings, and switch to viewer:
          the app leaves the page it may no longer show.
        </li>
        <li>
          Type <code>/admin/users</code> into the address bar: the app starts as
          a viewer, so it opens Home and says what that address needs.
        </li>
      </ul>
    </div>
  );
}
