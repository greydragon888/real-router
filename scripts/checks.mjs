// checks.mjs — the one list of the checks the git hooks and CI's Repo Lints run.
//
// Data only. `scripts/verify.mjs --stage <stage>` runs the checks of a stage in
// the order of this list, and every place that runs checks — `.husky/pre-commit`,
// `.husky/pre-push`, the `repo-lints` job of `ci.yml` — calls it instead of
// keeping a list of its own. The order is "cheap first": static checks, then
// turbo, then the heavy linters and the external tools. One order serves every
// stage, so a stage differs from another only in WHICH checks it runs.
//
// `scripts/tests/checks-registry.test.mjs` holds the rest of the repository to
// this list: every root `lint*`/`test*` script and every check line of a
// workflow is a check here, or is named there as none; the pre-commit and
// pre-push hooks call `verify` and run nothing else, and Repo Lints runs nothing
// else but `node:skip-facts`, the tests of what `verify` skips by, in a step of
// its own. The commit-msg hook runs commitlint on the message, outside this
// list.

/** @typedef {"pre-commit" | "pre-push" | "ci"} Stage */

/**
 * The CI contexts a check can be skipped in. In CI, `contextsOf` in
 * `verify.mjs` derives them from the run's facts; `verify --context` names
 * them by hand:
 * `dependabot-pr` — a PR Dependabot opened for a package, not one for a GitHub
 * Action; `no-source` — a diff that carries no source;
 * `dependabot-actor-with-dedupe-fixer` — a run Dependabot started while the
 * lockfile fixer can push (`dependabot-dedupe.yml`); `release-pr` — the release
 * PR: its head is `changeset-release/master` from this repository, and its diff
 * carries no source.
 *
 * @typedef {"dependabot-pr" | "no-source" | "dependabot-actor-with-dedupe-fixer" | "release-pr"} CiSkip
 */

/**
 * @typedef {object} Check
 * @property {string} id              the npm script, or a synthetic id for a command
 *                                    that is none ("turbo:test+lint")
 * @property {string[]} run           the command; runs without a shell
 * @property {Stage[]} stages         where `verify` runs it
 * @property {string} why             what it catches
 * @property {(string | string[])[]} [tools] external binaries it needs; an array
 *                                    element is alternatives, any one of which will do
 * @property {CiSkip[]} [ciSkip]      the CI contexts it is skipped in
 * @property {string[]} [ciBy]        where CI runs it outside `verify`, as
 *                                    "<workflow>#<job>"
 * @property {string} [prePushExempt] why pre-push does not run it although
 *                                    pre-commit or CI does
 */

/** @type {Check[]} */
export const CHECKS = [
  // ── Static checks ──────────────────────────────────────────────────────────
  {
    id: "lint:changeset",
    run: ["pnpm", "lint:changeset"],
    stages: ["pre-push"],
    why: "pending changesets follow .changeset/README.md; a no-op without changesets",
  },
  {
    id: "lint:deps",
    run: ["pnpm", "lint:deps"],
    stages: ["pre-commit", "pre-push", "ci"],
    why: "dependency versions agree across the manifests of the root workspace, and across those of examples/, with @real-router/* banned from optionalDependencies and core from a published package's dependencies (syncpack)",
  },
  {
    id: "lint:config-sync",
    run: ["pnpm", "lint:config-sync"],
    stages: ["pre-commit", "pre-push", "ci"],
    why: "the generated regions of configuration files match their sources, and the sources hold only forms the generator reads (scripts/sync-config.mjs)",
  },
  {
    id: "lint:coverage-scope",
    run: ["pnpm", "lint:coverage-scope"],
    stages: ["pre-commit", "pre-push", "ci"],
    ciSkip: ["dependabot-pr", "no-source"],
    why: "each package that links a shared dir measures it and the gate of shared/ waits for its test, and the size-limit and turbo scopes and the code layout match the package tree",
  },
  {
    // pre-push runs it too: git runs no pre-commit for a tree `git merge` or
    // `git rebase` produced, nor for a `--no-verify` commit.
    id: "lint:membership",
    run: ["pnpm", "lint:membership"],
    stages: ["pre-commit", "pre-push", "ci"],
    ciSkip: ["dependabot-pr", "no-source"],
    why: "a record counted with Object.keys and tested with hasOwnProperty or in",
  },
  {
    // A scan of the whole tree cannot sit behind a per-package cache key: a
    // change in a sibling would replay a pass.
    id: "lint:repo-scans",
    run: ["pnpm", "lint:repo-scans"],
    stages: ["pre-commit", "pre-push", "ci"],
    why: "every repository-wide scan, listed in scripts/repo-wide-scans.json",
  },
  {
    id: "lint:e2e",
    run: ["pnpm", "lint:e2e"],
    stages: ["pre-commit", "pre-push", "ci"],
    ciSkip: ["dependabot-pr", "no-source"],
    why: "every e2e directory has specs",
  },
  {
    // The check twin of the `pnpm dedupe` that pre-commit runs when a lockfile
    // is staged: a rebased or merged lockfile never passes through that step.
    // Skipped for a run Dependabot starts while `dependabot-dedupe.yml` can
    // push its fix: the two workflows race on one event, and CI would read the
    // lockfile before the fix lands. The fix's push reruns CI as another
    // author, where the check runs hard; without the token nothing fixes the
    // lockfile, and the check stays hard.
    id: "lint:dedupe",
    run: ["pnpm", "lint:dedupe"],
    stages: ["pre-push", "ci"],
    ciSkip: ["dependabot-actor-with-dedupe-fixer"],
    why: "each workspace's lockfile is deduplicated",
  },
  {
    // No CI context skips it: Dependabot's bumps are what it is for. On a run
    // Dependabot starts it can be red until `dependabot-dedupe.yml` pushes the
    // repair, and that push starts CI again.
    id: "lint:lockfile-downgrades",
    run: ["pnpm", "lint:lockfile-downgrades"],
    stages: ["pre-push", "ci"],
    why: "a direct dependency a lockfile resolves lower than at the merge base, under the same range",
  },
  {
    id: "lint:doc-dup",
    run: ["pnpm", "lint:doc-dup"],
    stages: ["pre-push", "ci"],
    ciSkip: ["dependabot-pr", "no-source"],
    why: "a docblock sentence that restates the package's own docs",
  },
  {
    // No CI context skips it: the fences compile against the installed
    // frameworks' types, so a diff of manifests and the lockfile alone can
    // break one.
    id: "lint:doc-code",
    run: ["pnpm", "lint:doc-code"],
    stages: ["pre-push", "ci"],
    why: "a TypeScript fence of a README that does not compile against the packages' src, or a doc-code marker that has outlived its reason",
  },
  {
    id: "lint:duplicates",
    run: ["pnpm", "lint:duplicates"],
    stages: ["pre-push", "ci"],
    ciSkip: ["dependabot-pr", "no-source"],
    why: "copy-paste above the jscpd threshold",
  },
  {
    // `scripts/scripts-tests.mjs` splits `scripts/tests/` by what a test reads.
    id: "node:scripts-guards",
    run: ["node", "scripts/scripts-tests.mjs", "guards"],
    stages: ["pre-push", "ci"],
    ciSkip: ["dependabot-pr", "no-source"],
    why: "the tests of scripts/ that TOOLING does not name: those that read package code, the file list, the history or the workspace, and a new one",
  },
  {
    // The turbo task `//#test:tooling`, run in a copy that holds its inputs
    // alone.
    id: "node:scripts-tooling",
    run: ["node", "scripts/scripts-tests.mjs", "tooling"],
    stages: ["pre-push", "ci"],
    ciSkip: ["dependabot-pr", "no-source"],
    why: "the tests of the repository's tooling, replayed from turbo's cache while their inputs are unchanged",
  },
  {
    // The tests of what decides the skips: the steps that answer `should_run`
    // and `no_source`, the table of the `no_source` predicate, and, in
    // `verify.test.mjs`, Repo Lints' bindings of the facts, its script,
    // `contextsOf` and `plan`. Repo Lints runs them in a step of its own,
    // outside `verify`, so no context, no `ciSkip` and no `plan` can skip
    // them; both groups above skip on contexts these tests hold. The step runs
    // this command under `sh`, behind `CLEAN_ENV` of `scripts/check-id.mjs`:
    // of what an earlier step writes to $GITHUB_ENV, PATH and HOME alone get in.
    id: "node:skip-facts",
    run: [
      "node",
      "--test",
      "scripts/tests/diff-carries-no-code.test.mjs",
      "scripts/tests/diff-carries-no-source.test.mjs",
      "scripts/tests/verify.test.mjs",
    ],
    stages: [],
    ciBy: ["ci.yml#repo-lints"],
    prePushExempt:
      "pre-push runs these tests in node:scripts-guards and node:scripts-tooling",
    why: "the check job's skip facts come from their predicates' exact answers, and Repo Lints' contexts from those facts alone",
  },
  {
    // Read by the whole task graph, so a diff of manifests alone or a bump of
    // ESLint can move what it answers: skipped in no CI context.
    id: "lint:reach",
    run: ["pnpm", "lint:reach"],
    stages: ["pre-push", "ci"],
    ciSkip: [],
    why: "every workspace package is linted, and every tracked code file by its own config",
  },

  // ── Turbo ──────────────────────────────────────────────────────────────────
  {
    // `lint` is named: it is a sibling task of `test`, not its dependency.
    id: "turbo:test+lint",
    run: ["pnpm", "turbo", "run", "test", "lint"],
    stages: ["pre-commit"],
    ciBy: [
      "ci.yml#pipeline-leaf",
      "ci.yml#pipeline-sharded",
      "ci.yml#base-lint",
    ],
    prePushExempt:
      "pre-push runs the same tasks through build, whose dependsOn in turbo.json names test and lint",
    why: "the tests and the lint of the affected tasks",
  },
  {
    id: "turbo:build+lint:package+lint:types",
    run: ["pnpm", "turbo", "run", "build", "lint:package", "lint:types"],
    stages: ["pre-push"],
    ciBy: [
      "ci.yml#pipeline-leaf",
      "ci.yml#base-bundle",
      "ci.yml#pipeline-sharded",
    ],
    why: "the packages build, and their artifacts pass publint and arethetypeswrong",
  },
  {
    id: "turbo:lint:bench",
    run: ["pnpm", "turbo", "run", "lint:bench", "--filter=router-benchmarks"],
    stages: ["pre-push"],
    ciBy: ["ci.yml#benchmarks-lint"],
    why: "tsc and ESLint over benchmarks/, the CodSpeed suites",
  },
  {
    // Not in the ci stage: CI runs it in its own job, on every pull request
    // that carries code, Dependabot's included, which meets no pre-push.
    // Every push runs it, whatever it changes: it is no turbo task, so it
    // replays nothing from the cache.
    id: "test:adapter-bench",
    run: ["pnpm", "test:adapter-bench"],
    stages: ["pre-push"],
    ciBy: ["ci.yml#adapter-bench"],
    why: "the six bundles of the adapter benchmark build, and each suite's self-check and benches run, as CodSpeed's run after the merge needs them to",
  },

  // ── Heavy linters and external tools ───────────────────────────────────────
  {
    id: "lint:cross-router",
    run: ["pnpm", "lint:cross-router"],
    stages: ["pre-push"],
    ciBy: ["ci.yml#cross-router-lint"],
    why: "installs cross-router-bench/, a workspace of its own, then ESLint over it, the census of what its config reaches, and the board's texts against its data",
  },
  {
    // Not in the ci stage, which Repo Lints runs on every pull request: CI
    // runs it in its own job, on a pull request that changes a lockfile or a
    // pnpm-workspace.yaml of any workspace, the diff a Dependabot bump makes
    // without meeting pre-push. A pull request that changes neither does not
    // install the workspaces of their own to judge it. Its script installs
    // them first, as lint:cross-router installs cross-router-bench: the
    // ranges it reads are in each workspace's node_modules. ⚠ That install
    // puts examples that `scripts/checkout-tarballs.mjs` set up from this
    // checkout's tarballs back on the npm versions, and at
    // `--config.modules-cache-max-age=0` removes the tarballs' directories,
    // which pnpm would keep and the check would refuse.
    id: "lint:overrides",
    run: ["pnpm", "lint:overrides"],
    stages: ["pre-push"],
    ciBy: ["ci.yml#overrides-lint"],
    why: "each workspace's overrides narrow a range they rewrite, admit no version below a parent's minimum, and name edges the tree has (scripts/overrides.mjs)",
  },
  {
    // CI and post-merge exclude it by design: heap thresholds flake under a
    // concurrent build.
    id: "test:stress",
    run: ["pnpm", "test:stress"],
    stages: ["pre-push"],
    why: "heap and timing stress suites at --concurrency=1, their only gate",
  },
  {
    id: "lint:unused",
    run: ["pnpm", "lint:unused"],
    stages: ["pre-push", "ci"],
    why: "unused files, exports and dependencies (knip)",
  },
  {
    // An advisory window reddens it on any pull request, and the release would
    // stall on an advisory the release PR did not bring.
    id: "lint:audit",
    run: ["pnpm", "lint:audit"],
    stages: ["pre-push", "ci"],
    tools: ["osv-scanner"],
    ciSkip: ["release-pr"],
    why: "known vulnerabilities in every lockfile (osv-scanner)",
  },
  {
    // Without a semgrep binary, check-semgrep.sh runs it through uvx.
    id: "lint:security",
    run: ["pnpm", "lint:security"],
    stages: ["pre-push", "ci"],
    tools: [["semgrep", "uvx"]],
    ciSkip: ["dependabot-pr", "no-source"],
    why: "new SAST findings on the branch against .semgrep/rules.yml and p/javascript",
  },
  {
    // No skip: a diff without source can change this command itself, in
    // `package.json`.
    id: "lint:workflow-security",
    run: ["pnpm", "lint:workflow-security"],
    stages: ["pre-push", "ci"],
    tools: ["uvx"],
    why: "security findings in the workflows, the setup action and dependabot.yml, against .github/zizmor.yml (zizmor)",
  },
  {
    // Skipped on a Dependabot PR for a package, which changes no workflow; a
    // Dependabot PR for a GitHub Action does, and gets no `dependabot-pr`.
    // Without shellcheck on PATH actionlint drops its shell checks silently,
    // hence the second tool.
    id: "lint:workflows",
    run: ["pnpm", "lint:workflows"],
    stages: ["pre-push", "ci"],
    tools: ["actionlint", "shellcheck"],
    ciSkip: ["dependabot-pr"],
    why: "workflow errors: expressions, always-true `if:`, untrusted input in `run:`, shell bugs (actionlint)",
  },
  {
    // No skip: a diff of package.json alone carries this command, the scripts
    // it reads and the pins of its two tools.
    id: "lint:shell",
    run: ["pnpm", "lint:shell"],
    stages: ["pre-push", "ci"],
    tools: ["shellcheck", "actionlint"],
    why: "shell bugs outside a workflow's `run:`: in the shell files, the steps of the composite actions and the package.json scripts (shellcheck)",
  },
  {
    id: "lint:prose",
    run: ["pnpm", "lint:prose"],
    stages: ["pre-push"],
    ciBy: ["ci.yml#prose-lint"],
    tools: ["vale"],
    why: "historiography in the Markdown corpus (Vale)",
  },
];
