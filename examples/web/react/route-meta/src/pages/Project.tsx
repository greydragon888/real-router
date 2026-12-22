import { useRoute } from "@real-router/react";

import { GuardedLink } from "../components/GuardedLink";
import { projectOf } from "../projects";

import type { JSX } from "react";

export function Project(): JSX.Element {
  const { route } = useRoute();
  const project = projectOf(route.params);

  if (project === undefined) {
    return <p className="card">No such project.</p>;
  }

  return (
    <div className="card">
      <p>Anyone may read a project; changing it needs projects:edit.</p>
      <GuardedLink
        routeName="projects.project.settings"
        routeParams={{ id: project.id }}
      >
        Settings
      </GuardedLink>
    </div>
  );
}
