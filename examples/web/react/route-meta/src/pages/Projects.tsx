import { Link } from "@real-router/react";

import { projects } from "../projects";

import type { JSX } from "react";

export function Projects(): JSX.Element {
  return (
    <ul aria-label="Projects" className="card">
      {projects.map((project) => (
        <li key={project.id}>
          <Link routeName="projects.project" routeParams={{ id: project.id }}>
            {project.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}
