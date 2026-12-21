import { Link } from "@real-router/react";

import type { JSX } from "react";

export function Home(): JSX.Element {
  return (
    <div>
      <h1>Mutations</h1>
      <p>
        A form that saves a user, shows the errors the API answers with, and
        refreshes the list and the user without a navigation.
      </p>
      <div className="card">
        <h3>What it does</h3>
        <ul style={{ paddingLeft: "20px", marginTop: "8px" }}>
          <li>
            The route hooks load the list and the user into a store; the save
            runs outside the router
          </li>
          <li>
            A field the API refuses shows its error in the form, and nothing is
            saved
          </li>
          <li>
            A saved user makes the list and the user stale: the screen requests
            them again and keeps the old values until the new ones arrive
          </li>
          <li>The URL stays as it is: a save is not a navigation</li>
        </ul>
      </div>
      <div style={{ marginTop: "16px" }}>
        <Link routeName="users.user" routeParams={{ id: "2" }}>
          <button className="primary">Open /users/2</button>
        </Link>
      </div>
    </div>
  );
}
