import preact from "preact/package.json";
import { describe, expect, it } from "vitest";

import { devDependencies, peerDependencies } from "../../package.json";

// The Vitest config runs the suite once on each major of the peer range, as two
// projects.
describe("the Preact under test", () => {
  // An alias that stopped applying would run 11 twice, and stay green.
  it("is of the major its project names", ({ task }) => {
    const [major] = preact.version.split(".", 1);

    expect(`preact ${major}`).toBe(task.file.projectName);
  });

  it("is, for 10, a release of the minor the peer range starts from", () => {
    const [, floor] = /^>=(\d+\.\d+)\./.exec(peerDependencies.preact) ?? [];

    expect(devDependencies["preact-10"]).toMatch(`npm:preact@${floor}.`);
  });
});
