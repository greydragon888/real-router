// @ts-check

// The version policy of the examples workspace, which `lint:deps` runs from
// `examples/`: syncpack takes the manifests from the pnpm-workspace.yaml of the
// directory it runs in. It is the root's policy with two differences.

import root from "./syncpack.config.mjs";

/** @type {import("syncpack").RcFile} */
export default {
  ...root,
  semverGroups: [
    {
      label: "@angular-devkit/* floats with @angular/* (~)",
      packages: ["**"],
      dependencies: ["@angular-devkit/*"],
      dependencyTypes: ["prod", "dev"],
      range: "~",
    },
    ...root.semverGroups,
  ],
  versionGroups: root.versionGroups.map((group) =>
    group.pinVersion === "workspace:^"
      ? { ...group, label: "@real-router/* is *", pinVersion: "*" }
      : group,
  ),
};
