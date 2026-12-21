import { useRoute } from "@real-router/react";

import { projectName } from "../projects";

import type { JSX } from "react";

export function ProjectSettings(): JSX.Element {
  const { route } = useRoute();

  return (
    <div className="card form-group">
      <label>
        Name <input defaultValue={projectName(route.params)} />
      </label>
    </div>
  );
}
