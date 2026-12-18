#!/usr/bin/env node
// dependabot-failures.mjs — the failures Dependabot handles in its npm runs
// that the baseline does not hold.
//
//   node scripts/dependabot-failures.mjs [--json <file>] [--repo <owner/name>]
//
// For each npm entry of `.github/dependabot.yml` (`ENTRIES`, which a test holds
// to the file) it reads the log of the entry's latest full run of "Dependabot
// Updates", and of the jobs that started with it to refresh the group pull
// requests the full run left to them. A failure is a line in which Dependabot
// names what it could not update:
//
//   Handled error whilst updating <dependency>: <error type> …
//   Handled error whilst processing job: <error type> …
//   Error processing <dependency> (<error class>)
//   pnpm trust downgrade detected for <dependency>@<version>, …
//
// A failure that no entry of `dependabot-failures-baseline.json` for its
// directory matches is new. The baseline is the check's first reading, and an
// entry only leaves it.
//
// The reading also names what it could not read, since each of these would
// otherwise pass as a week without a new failure: an entry whose latest full
// run is older than its interval and a day, a group the full run left to a
// separate job that no job refreshed, and a run whose summary counts more
// errors than its lines name or that failed without a summary.
//
// Dependabot does not update an `aqua:` dependency, a binary that pnpm takes
// from a GitHub release. Each one in a package.json git tracks is a finding
// once its repository's latest release differs from its version and is older
// than `COOLDOWN`, the wait Dependabot keeps before it proposes a release; a
// release that could not be read is a problem, as an unread log is.
//
// It prints the report as Markdown, and exits 0 whatever it finds. `--json`
// also writes `{ clean, markdown, keys }` for `dependabot-failures.yml`, which
// keeps the tracking issue: `keys` names each finding on a line of its own.
// The token comes from GITHUB_TOKEN or GH_TOKEN; the repository from `--repo`,
// GITHUB_REPOSITORY, or the `origin` remote.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";

import { withoutGitEnv } from "./git-env.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** The known failures, by directory: `{ dependency, type, reason }`. */
export const BASELINE = join(
  ROOT,
  "scripts",
  "dependabot-failures-baseline.json",
);

/** The npm entries of `.github/dependabot.yml`, each with its interval. */
export const ENTRIES = [
  { directory: "/", interval: "weekly" },
  { directory: "/examples", interval: "weekly" },
  { directory: "/cross-router-bench", interval: "monthly" },
];

const DAY = 86_400_000;

/** The age past which an entry's latest full run is stale: its interval and a day. */
export const MAX_AGE = { daily: 2 * DAY, weekly: 8 * DAY, monthly: 32 * DAY };

/** The cooldown of the root's entry in `.github/dependabot.yml`, which a test holds. */
export const COOLDOWN = 7 * DAY;

/** How far apart a full run and a refresh job of its batch may start. */
export const BATCH_WINDOW = 5 * 60_000;

/** How far back the runs are listed: past a monthly entry's latest full run. */
export const LISTED_DAYS = 40;

/** The path GitHub gives every run of "Dependabot Updates". */
export const DEPENDABOT_PATH = "dynamic/dependabot/dependabot-updates";

/** The subject of a failure of the whole job. */
export const JOB = "(job)";

/** The subject of a trust downgrade whose log line names no dependency. */
export const UNNAMED = "(unnamed)";

/** The root's full runs name it `/.`, its other jobs `/`. */
export const normalize = (directory) => (directory === "/." ? "/" : directory);

/**
 * The directory a run's title names, and whether the run is a full one:
 * `npm_and_yarn in <dir> - Update #N` is, `npm_and_yarn in <dir> for … ` is
 * not. GitHub cuts a long title short, so the second keeps no suffix.
 *
 * @param {string} title
 * @returns {{ directory: string, full: boolean } | undefined}
 */
export function parseTitle(title) {
  const match = /^npm_and_yarn in (\S+)(?: - Update #\d+$| for )/u.exec(title);
  if (!match) return undefined;
  return {
    directory: normalize(match[1]),
    full: !match[0].endsWith(" for "),
  };
}

/**
 * What a job log of "Dependabot Updates" says: the job its definition names,
 * the groups a full run left to separate jobs, the failures it names, the
 * errors its summary counts (`null` without a summary), and how many of its
 * lines name an error the summary counts.
 *
 * @param {string} text
 */
export function readLog(text) {
  const definition = /Job definition: (\{.*)$/mu.exec(text);
  let job;
  try {
    job = definition ? JSON.parse(definition[1]).job : undefined;
  } catch {
    job = undefined;
  }
  const source = job?.source ?? {};

  const failures = [];
  let named = 0;
  for (const [, dependency, type, detail] of text.matchAll(
    /<job_\d+> Handled error whilst updating (.+?): ([a-z_]+)(.*)$/gmu,
  )) {
    failures.push({ dependency, type, detail: detail.trim() });
    named += 1;
  }
  for (const [, type, detail] of text.matchAll(
    /<job_\d+> Handled error whilst processing job: ([a-z_]+)(.*)$/gmu,
  )) {
    failures.push({ dependency: JOB, type, detail: detail.trim() });
    named += 1;
  }
  for (const [, dependency, kind] of text.matchAll(
    /<job_\d+> Error processing (.+?) \(([\w:]+)\)$/gmu,
  )) {
    failures.push({ dependency, type: "unknown_error", detail: kind });
    named += 1;
  }
  const refused = [
    ...text.matchAll(
      /pnpm trust downgrade detected for (\S+)@([^@\s,]+), trying older versions/gu,
    ),
  ];
  for (const [, dependency, version] of refused) {
    failures.push({ dependency, type: "trust_downgrade", detail: version });
  }
  if (
    refused.length === 0 &&
    /pnpm trust downgrade detected (?:during|in) /u.test(text)
  ) {
    failures.push({ dependency: UNNAMED, type: "trust_downgrade", detail: "" });
  }

  const summary =
    /Dependabot encountered '(\d+)' error\(s\) during execution/u.exec(text);

  return {
    command: job?.command,
    directory: normalize(source.directory ?? source.directories?.[0]),
    group: job?.["dependency-group-to-refresh"] ?? null,
    deferred: [
      ...new Set(
        Array.from(
          text.matchAll(
            /Detected existing pull request # for the dependency group '([^']+)'/gu,
          ),
          (match) => match[1],
        ),
      ),
    ],
    failures,
    recorded: summary ? Number(summary[1]) : null,
    named,
  };
}

/**
 * Reads one run, and adds to `problems` what keeps its log from being read
 * whole.
 *
 * @param {{ id: number, conclusion: string | null }} run
 * @param {(run: object) => Promise<string>} logOf
 * @param {object[]} problems
 */
async function readRun(run, logOf, problems) {
  let text;
  try {
    text = await logOf(run);
  } catch (error) {
    problems.push({
      key: `unread ${String(run.id)}`,
      text: `the log could not be read: ${String(error?.message ?? error)}`,
      run,
    });
    return undefined;
  }

  const log = readLog(text);
  if (log.command === undefined) {
    problems.push({
      key: `unread ${String(run.id)}`,
      text: "the log names no job definition",
      run,
    });
  }
  if (run.conclusion !== "success" && run.conclusion !== "failure") {
    problems.push({
      key: `unread ${String(run.id)}`,
      text: `the run ended \`${String(run.conclusion)}\``,
      run,
    });
  } else if (run.conclusion === "failure" && log.recorded === null) {
    problems.push({
      key: `unread ${String(run.id)}`,
      text: "the run failed without a summary of its errors",
      run,
    });
  }
  // A log without a summary counts no error: `null > n` is false.
  if (log.recorded > log.named) {
    problems.push({
      key: `unread ${String(run.id)}`,
      text: `its summary counts ${String(log.recorded)} error(s), and ${String(log.named)} line(s) name one`,
      run,
    });
  }
  return log;
}

/**
 * The reading of one entry: the runs it read, the failures they name, and
 * what it could not read.
 *
 * @param {{ directory: string, interval: string }} entry
 * @param {{ id: number, title: string, createdAt: number, conclusion: string | null, url: string }[]} runs
 *   completed runs of "Dependabot Updates", in any order
 * @param {(run: object) => Promise<string>} logOf
 * @param {number} now
 */
export async function readEntry(entry, runs, logOf, now) {
  const problems = [];
  const read = [];
  const failures = [];

  const mine = runs.filter(
    (run) => parseTitle(run.title)?.directory === entry.directory,
  );
  const full = mine
    .filter((run) => parseTitle(run.title).full)
    .toSorted((a, b) => b.createdAt - a.createdAt)[0];

  if (full === undefined) {
    problems.push({
      key: "no full run",
      text: `no full run in the last ${String(LISTED_DAYS)} days`,
    });
    return { entry, read, failures, problems };
  }

  if (now - full.createdAt > MAX_AGE[entry.interval]) {
    problems.push({
      key: "stale",
      text: `the latest full run is older than its ${entry.interval} interval and a day`,
      run: full,
    });
  }

  const log = await readRun(full, logOf, problems);
  if (log === undefined) return { entry, read, failures, problems };
  if (log.command !== "version" || log.directory !== entry.directory) {
    problems.push({
      key: `unread ${String(full.id)}`,
      text: `its title names a full run of \`${entry.directory}\`, and its log a \`${String(log.command)}\` job of \`${String(log.directory)}\``,
      run: full,
    });
  }
  read.push({ run: full, job: "full run" });
  for (const failure of log.failures) failures.push({ ...failure, run: full });

  const refreshed = new Set();
  for (const run of mine) {
    if (parseTitle(run.title).full) continue;
    if (Math.abs(run.createdAt - full.createdAt) > BATCH_WINDOW) continue;

    const ignored = [];
    const job = await readRun(run, logOf, ignored);
    if (job === undefined || !log.deferred.includes(job.group)) continue;

    problems.push(...ignored);
    refreshed.add(job.group);
    read.push({ run, job: `refresh of \`${job.group}\`` });
    for (const failure of job.failures) failures.push({ ...failure, run });
  }

  for (const group of log.deferred) {
    if (refreshed.has(group)) continue;
    problems.push({
      key: `unread group ${group}`,
      text: `the full run left the group \`${group}\` to a separate job, and no job of its batch refreshed it`,
      run: full,
    });
  }

  return { entry, read, failures, problems };
}

/** The key of a failure within its directory. */
const keyOf = (failure) => `${failure.dependency}: ${failure.type}`;

/**
 * The repository and version an `aqua:` specifier names, or undefined for a
 * form this reader does not take.
 *
 * @param {string} specifier
 */
export function parseAqua(specifier) {
  const match = /^aqua:([\w.-]+)\/([\w.-]+)@([\w.+-]+)$/u.exec(specifier);
  return match
    ? { owner: match[1], repo: match[2], version: match[3] }
    : undefined;
}

/**
 * The `aqua:` dependencies of the package.json files git tracks under `root`,
 * each with the directory its Dependabot entry would name.
 *
 * @param {string} root
 */
export function aquaDependencies(root) {
  const files = execFileSync("git", ["ls-files", "-z", "--", "*package.json"], {
    cwd: root,
    encoding: "utf8",
    env: withoutGitEnv(process.env),
  })
    .split("\0")
    .filter(
      (file) => file === "package.json" || file.endsWith("/package.json"),
    );
  const found = [];
  for (const file of files) {
    const manifest = JSON.parse(readFileSync(join(root, file), "utf8"));
    const directory = `/${dirname(file)}`.replace(/^\/\.$/u, "/");
    for (const field of [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
    ]) {
      for (const [name, specifier] of Object.entries(manifest[field] ?? {})) {
        if (String(specifier).startsWith("aqua:")) {
          found.push({ directory, name, specifier: String(specifier) });
        }
      }
    }
  }
  return found;
}

/**
 * Each `aqua:` dependency against its repository's latest release: the ones
 * behind a release older than `COOLDOWN`, and the ones that could not be read.
 *
 * @param {ReturnType<typeof aquaDependencies>} dependencies
 * @param {(owner: string, repo: string) => Promise<{ tag_name: string, published_at: string, html_url: string }>} latestOf
 * @param {number} now
 */
export async function readPins(dependencies, latestOf, now) {
  const behind = [];
  const problems = [];
  for (const dependency of dependencies) {
    const { directory, name, specifier } = dependency;
    const unread = (text) =>
      problems.push({ directory, key: `unread aqua ${name}`, text });
    const pin = parseAqua(specifier);
    if (pin === undefined) {
      unread(
        `${code(name)}: the specifier ${code(specifier)} is not \`aqua:<owner>/<repo>@<version>\``,
      );
      continue;
    }
    let release;
    try {
      release = await latestOf(pin.owner, pin.repo);
    } catch (error) {
      unread(
        `${code(name)}: the latest release of ${code(`${pin.owner}/${pin.repo}`)} could not be read: ${String(error?.message ?? error)}`,
      );
      continue;
    }
    const latest = String(release.tag_name).replace(/^v/u, "");
    const published = Date.parse(release.published_at);
    if (Number.isNaN(published)) {
      unread(
        `${code(name)}: the latest release of ${code(`${pin.owner}/${pin.repo}`)} names no date`,
      );
      continue;
    }
    if (latest !== pin.version && now - published >= COOLDOWN) {
      behind.push({
        directory,
        name,
        version: pin.version,
        latest,
        published,
        url: release.html_url,
      });
    }
  }
  return { read: dependencies, behind, problems };
}

/** The key of a pin behind its latest release, within its directory. */
const pinKeyOf = (pin) =>
  `${pin.name}: aqua ${pin.version} behind ${pin.latest}`;

const NO_PINS = { read: [], behind: [], problems: [] };

/**
 * The failures no baseline entry of their directory matches, the baseline
 * entries no failure matched, the pins behind their latest release, and what
 * could not be read.
 *
 * @param {Awaited<ReturnType<typeof readEntry>>[]} readings
 * @param {Record<string, { dependency: string, type: string, reason: string }[]>} baseline
 * @param {Awaited<ReturnType<typeof readPins>>} [pins]
 */
export function assess(readings, baseline, pins = NO_PINS) {
  const findings = [];
  const gone = [];
  const problems = [];

  for (const reading of readings) {
    const { directory } = reading.entry;
    const known = baseline[directory] ?? [];
    const matched = new Set();
    const seen = new Set();

    for (const failure of reading.failures) {
      if (seen.has(keyOf(failure))) continue;
      seen.add(keyOf(failure));

      const entry = known.find(
        (candidate) =>
          candidate.type === failure.type &&
          matchesGlob(failure.dependency, candidate.dependency),
      );
      if (entry) matched.add(entry);
      else findings.push({ directory, ...failure });
    }
    for (const entry of known) {
      if (!matched.has(entry)) gone.push({ directory, ...entry });
    }
    for (const problem of reading.problems) {
      problems.push({ directory, ...problem });
    }
  }

  problems.push(...pins.problems);

  const order = (a, b) =>
    `${a.directory} ${keyOf(a)}`.localeCompare(`${b.directory} ${keyOf(b)}`);
  return {
    readings,
    findings: findings.toSorted(order),
    gone: gone.toSorted(order),
    pins: pins.read,
    behind: pins.behind.toSorted((a, b) =>
      `${a.directory} ${a.name}`.localeCompare(`${b.directory} ${b.name}`),
    ),
    problems,
    clean:
      findings.length === 0 &&
      pins.behind.length === 0 &&
      problems.length === 0,
  };
}

/** One line per finding and per problem, for the tracking issue to compare. */
export const keysOf = (assessment) => [
  ...new Set([
    ...assessment.findings.map(
      (finding) => `${finding.directory} ${keyOf(finding)}`,
    ),
    ...assessment.behind.map((pin) => `${pin.directory} ${pinKeyOf(pin)}`),
    ...assessment.problems.map(
      (problem) => `${problem.directory} ${problem.key}`,
    ),
  ]),
];

const runLink = (run) => `[run ${String(run.id)}](${run.url})`;

/** A code span: a name or a message in one cannot mention anyone. */
const code = (text) => `\`${String(text).replaceAll("`", "'")}\``;
const day = (time) => new Date(time).toISOString().slice(0, 10);

/**
 * The report as Markdown.
 *
 * @param {ReturnType<typeof assess>} assessment
 */
export function render(assessment) {
  const lines = [];

  if (assessment.findings.length === 0) {
    lines.push("**No failure outside the baseline.**");
  } else {
    lines.push(
      "**Dependabot handled a failure the baseline does not hold.** Each line names the entry of `.github/dependabot.yml`, the dependency and the error type, and the run whose log names it. Fix it at its cause, or move the dependency on in `dependabot.yml`; the baseline takes no new entry.",
      "",
    );
    for (const finding of assessment.findings) {
      const detail = finding.detail ? ` ${code(finding.detail)}` : "";
      lines.push(
        `- ${code(finding.directory)} · ${code(finding.dependency)} — ${code(finding.type)}${detail} · ${runLink(finding.run)}`,
      );
    }
  }

  if (assessment.behind.length > 0) {
    lines.push(
      "",
      "**Behind their latest release.** Dependabot does not update an `aqua:` dependency, and each of these has a release older than its cooldown. Move the version in the package.json and install, which records the release's binaries in the lockfile:",
      "",
    );
    for (const pin of assessment.behind) {
      lines.push(
        `- ${code(pin.directory)} · ${code(pin.name)} ${code(pin.version)} — ${code(pin.latest)} of ${day(pin.published)} · [release](${pin.url})`,
      );
    }
  }

  if (assessment.problems.length > 0) {
    lines.push(
      "",
      "**Not read.** Each of these would pass as a week without a new failure:",
      "",
    );
    for (const problem of assessment.problems) {
      const where = problem.run ? ` · ${runLink(problem.run)}` : "";
      lines.push(`- ${code(problem.directory)}: ${problem.text}${where}`);
    }
  }

  lines.push("", "**Read:**", "");
  for (const reading of assessment.readings) {
    const runs = reading.read.map(
      ({ run, job }) => `${job} ${runLink(run)} of ${day(run.createdAt)}`,
    );
    lines.push(
      `- ${code(reading.entry.directory)}: ${runs.length > 0 ? runs.join(", ") : "nothing"}`,
    );
  }
  const pins = assessment.pins.map(
    (pin) =>
      `${code(pin.name)} ${code(pin.specifier.slice(pin.specifier.lastIndexOf("@") + 1))}`,
  );
  lines.push(
    `- \`aqua:\` dependencies: ${pins.length > 0 ? pins.join(", ") : "none"}`,
  );

  if (assessment.gone.length > 0) {
    lines.push(
      "",
      "**Baselined, and not in this reading.** An entry leaves the baseline once its failure is gone for good:",
      "",
    );
    for (const entry of assessment.gone) {
      lines.push(
        `- ${code(entry.directory)} · ${code(entry.dependency)} — ${code(entry.type)}`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

/** One GitHub API read; throws on anything but a 2xx answer. */
async function api(fetchImpl, url, token, as = "json") {
  const response = await fetchImpl(url, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "dependabot-failures",
      "x-github-api-version": "2022-11-28",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${String(response.status)}`);
  }
  return as === "json" ? response.json() : response.text();
}

/**
 * The completed runs of "Dependabot Updates" started since `since`.
 *
 * @param {typeof fetch} fetchImpl
 */
export async function listRuns(fetchImpl, repo, token, since) {
  const runs = [];
  for (let page = 1; page <= 20; page += 1) {
    const query = new URLSearchParams({
      event: "dynamic",
      status: "completed",
      created: `>=${since}`,
      per_page: "100",
      page: String(page),
    });
    const body = await api(
      fetchImpl,
      `https://api.github.com/repos/${repo}/actions/runs?${query}`,
      token,
    );
    for (const run of body.workflow_runs) {
      if (run.path !== DEPENDABOT_PATH) continue;
      runs.push({
        id: run.id,
        title: run.display_title,
        createdAt: Date.parse(run.created_at),
        conclusion: run.conclusion,
        url: run.html_url,
      });
    }
    if (body.workflow_runs.length < 100) return runs;
  }
  throw new Error("more than 20 pages of runs: the listing was cut short");
}

/** The text of every job of a run. */
async function logOfRun(fetchImpl, repo, token, run) {
  const body = await api(
    fetchImpl,
    `https://api.github.com/repos/${repo}/actions/runs/${String(run.id)}/jobs?per_page=100`,
    token,
  );
  if (body.jobs.length === 0) throw new Error("the run has no job");
  const texts = [];
  for (const job of body.jobs) {
    texts.push(
      await api(
        fetchImpl,
        `https://api.github.com/repos/${repo}/actions/jobs/${String(job.id)}/logs`,
        token,
        "text",
      ),
    );
  }
  return texts.join("\n");
}

/**
 * The `owner/name` of a GitHub remote URL, SSH or HTTPS.
 *
 * @param {string} url
 */
export function repositoryOfRemote(url) {
  const match = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\s*$/u.exec(url);
  if (!match) throw new Error(`not a GitHub remote: ${url.trim()}`);
  return match[1];
}

/** The repository: `--repo`, GITHUB_REPOSITORY, or the `origin` remote. */
function repositoryOf(flag, env) {
  if (flag) return flag;
  if (env.GITHUB_REPOSITORY) return env.GITHUB_REPOSITORY;
  return repositoryOfRemote(
    execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: ROOT,
      encoding: "utf8",
    }),
  );
}

const USAGE =
  "usage: dependabot-failures.mjs [--json <file>] [--repo <owner/name>]\n";

/**
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, fetchImpl?: typeof fetch, now?: number, out?: (text: string) => void, root?: string }} [io]
 * @returns {Promise<number>} the exit code
 */
export async function main(argv, io = {}) {
  const {
    env = process.env,
    fetchImpl = fetch,
    now = Date.now(),
    out = (text) => process.stdout.write(text),
    root = ROOT,
  } = io;

  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if ((flag === "--json" || flag === "--repo") && value !== undefined) {
      options[flag.slice(2)] = value;
      index += 1;
    } else {
      process.stderr.write(USAGE);
      return 2;
    }
  }

  const repo = repositoryOf(options.repo, env);
  const token = env.GITHUB_TOKEN ?? env.GH_TOKEN;
  const since = day(now - LISTED_DAYS * DAY);
  const runs = await listRuns(fetchImpl, repo, token, since);
  const logOf = (run) => logOfRun(fetchImpl, repo, token, run);

  const readings = [];
  for (const entry of ENTRIES) {
    readings.push(await readEntry(entry, runs, logOf, now));
  }
  const pins = await readPins(
    aquaDependencies(root),
    (owner, repo) =>
      api(
        fetchImpl,
        `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
        token,
      ),
    now,
  );
  const assessment = assess(
    readings,
    JSON.parse(readFileSync(BASELINE, "utf8")),
    pins,
  );
  const markdown = render(assessment);

  out(markdown);
  if (options.json !== undefined) {
    writeFileSync(
      options.json,
      `${JSON.stringify(
        { clean: assessment.clean, markdown, keys: keysOf(assessment) },
        undefined,
        2,
      )}\n`,
    );
  }
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
