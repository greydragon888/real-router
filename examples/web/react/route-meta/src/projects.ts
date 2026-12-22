import type { Params } from "@real-router/core";

export interface Project {
  id: string;
  name: string;
}

export const projects: readonly Project[] = [
  { id: "apollo", name: "Apollo" },
  { id: "gemini", name: "Gemini" },
  { id: "mercury", name: "Mercury" },
];

/** The project the `:id` of a project route names. */
export function projectOf(params: Params): Project | undefined {
  return projects.find((project) => project.id === params.id);
}

export function projectName(params: Params): string {
  return projectOf(params)?.name ?? "Unknown project";
}
