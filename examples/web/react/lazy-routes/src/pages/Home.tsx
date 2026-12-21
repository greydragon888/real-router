import type { JSX } from "react";

/** Addresses under a feature, opened by a plain link: a fresh page load. */
const deepLinks = ["/reports/q3-revenue", "/billing/invoices/1043"];

export function Home(): JSX.Element {
  return (
    <div className="card">
      <h1>Home</h1>
      <p>
        Reports and Billing are feature modules: each is a chunk of its own,
        loaded on first use, and it adds its routes under the mount route the
        shell declares with <code>getRoutesApi(router).add()</code>.
      </p>
      <ul>
        <li>
          Open Reports from the menu: the navigation waits for the module, and
          the card above shows the routes it added.
        </li>
        <li>
          Open an address under a feature in a fresh page load — the router
          loads the module before it matches the address:{" "}
          {deepLinks.map((href, index) => (
            <span key={href}>
              {index > 0 && ", "}
              <a href={href}>{href}</a>
            </span>
          ))}
          .
        </li>
        <li>
          Block the module&apos;s chunk in the browser&apos;s developer tools
          and open the feature: the page says it did not load and offers to try
          again.
        </li>
      </ul>
    </div>
  );
}
