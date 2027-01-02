#!/usr/bin/env node
// run-examples.mjs — runs package scripts of the examples, several at a time,
// and prints one table.
//
//   node .claude/prompts/run-examples.mjs --root <checkout> --out <dir> --scripts build,build:app
//   node .claude/prompts/run-examples.mjs --root <checkout> --out <dir> --scripts test:e2e --jobs 4
//
//   --root     the checkout whose examples run, on the packages installed there:
//              `pnpm run use-checkout` in its `examples/` puts in its own
//   --out      a folder for the log of each run and for `results.json`
//   --scripts  names from the package.json of an example, separated by commas
//   --jobs     how many run at a time, 5 by default
//   --timeout  seconds for one run, 300 by default
//   --only     a regular expression for the paths to run: `web/react/` takes one
//              framework, and `react/` takes `preact/` too
//   --skip     a regular expression for the paths to leave out
//
// An example runs its scripts one at a time, in the order of `--scripts`: most
// browser suites serve the `dist` that `build` wrote. Two suites with the same
// port in their playwright.config.ts do not run together. Each run gets
// `CI=true`: without it a suite takes the server that already answers on its
// port, another checkout's too.
//
// Exit codes: 0 every run passed, 1 a run failed or ran out of time, 2 wrong
// arguments or a script that no chosen example has. SIGINT and SIGTERM end the
// runs with the script.
import { execFileSync, spawn } from "node:child_process";
import {
  createWriteStream,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";

const USAGE =
  "usage: run-examples.mjs --root <checkout> --out <dir> --scripts <a,b> [--jobs N] [--timeout S] [--only RE] [--skip RE]";

function refuse(message) {
  console.error(message);
  process.exit(2);
}

function readFlags() {
  try {
    const { values } = parseArgs({
      options: {
        root: { type: "string" },
        out: { type: "string" },
        scripts: { type: "string" },
        jobs: { type: "string", default: "5" },
        timeout: { type: "string", default: "300" },
        only: { type: "string", default: "." },
        skip: { type: "string", default: "^$" },
      },
    });

    return {
      ...values,
      only: new RegExp(values.only),
      skip: new RegExp(values.skip),
    };
  } catch (error) {
    return refuse(`${error.message}\n${USAGE}`);
  }
}

const { root, out, only, skip, ...flags } = readFlags();

if (
  !root ||
  !out ||
  !flags.scripts ||
  !(flags.jobs >= 1 && flags.timeout > 0)
) {
  refuse(USAGE);
}

const scripts = flags.scripts.split(",");
const read = (...names) => readFileSync(join(root, ...names), "utf8");

/** Every number of four or five digits in the config counts as a port. */
function portsOf(dir) {
  try {
    return read(dir, "playwright.config.ts").match(/\b[1-9]\d{3,4}\b/g) ?? [];
  } catch {
    return [];
  }
}

const examples = execFileSync(
  "git",
  ["-C", root, "ls-files", "examples/**/package.json"],
  { encoding: "utf8" },
)
  .trim()
  .split("\n")
  .map((manifest) => dirname(manifest))
  .filter((dir) => only.test(dir) && !skip.test(dir))
  .map((dir) => ({ dir, has: JSON.parse(read(dir, "package.json")).scripts }));

const queue = scripts.flatMap((script) =>
  examples
    .filter(({ has }) => has?.[script])
    .map(({ dir }) => ({
      script,
      dir,
      locks: [dir, ...(script === "test:e2e" ? portsOf(dir) : [])],
    })),
);
const idle = scripts.filter(
  (name) => !queue.some((run) => run.script === name),
);

if (idle.length > 0) {
  refuse(`no chosen example has the script: ${idle.join(", ")}`);
}

// Angular goes first: on average its builds and its tests take the longest.
const isSlow = (run) => Number(run.dir.includes("angular"));

queue.sort((a, b) => isSlow(b) - isSlow(a));
mkdirSync(out, { recursive: true });

const began = Date.now();
const busy = new Set();
const live = new Set();
const done = [];
let stopped = false;

/** Each run leads a process group of its own. */
function signalGroup(child, signal) {
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group has ended.
  }
}

/**
 * Ends a run. SIGINT comes first, because the server of a browser suite is in
 * another group: Playwright closes it on SIGINT and leaves it on SIGTERM.
 */
function stop(child) {
  signalGroup(child, "SIGINT");
  setTimeout(() => {
    if (live.has(child)) {
      signalGroup(child, "SIGKILL");
    }
  }, 10_000).unref();
}

function start(run, onEnd) {
  const name = `${run.script.replaceAll(":", "-")}__${run.dir.replaceAll("/", "__")}`;
  const log = join(out, `${name}.log`);
  const sink = createWriteStream(log);
  const startedAt = Date.now();
  const child = spawn("nice", ["-n", "10", "pnpm", "run", run.script], {
    cwd: join(root, run.dir),
    detached: true,
    env: { ...process.env, CI: "true" },
  });
  const timer = setTimeout(() => {
    run.timedOut = true;
    stop(child);
  }, flags.timeout * 1000);

  child.stdout.pipe(sink, { end: false });
  child.stderr.pipe(sink, { end: false });
  live.add(child);
  run.locks.forEach((lock) => busy.add(lock));

  child.on("close", (rc) => {
    clearTimeout(timer);
    sink.end();
    live.delete(child);
    run.locks.forEach((lock) => busy.delete(lock));
    done.push({ ...run, rc, log, s: (Date.now() - startedAt) / 1000 });
    onEnd();
  });
}

/** The first run with its locks free and no earlier one of its example waiting. */
const nextIndex = () =>
  queue.findIndex(
    (run, index) =>
      run.locks.every((lock) => !busy.has(lock)) &&
      queue.findIndex(({ dir }) => dir === run.dir) === index,
  );

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopped = true;
    live.forEach((child) => stop(child));
  });
}

await new Promise((resolve) => {
  const fill = () => {
    while (!stopped && live.size < flags.jobs) {
      const index = nextIndex();

      if (index === -1) {
        break;
      }

      start(queue.splice(index, 1)[0], fill);
    }

    if (live.size === 0) {
      resolve();
    }
  };

  fill();
});

for (const script of scripts) {
  const runs = done
    .filter((run) => run.script === script)
    .sort((a, b) => b.s - a.s);
  const failed = runs.filter((run) => run.rc !== 0);
  const slowest = runs
    .slice(0, 2)
    .map((run) => `${run.dir.replace("examples/", "")} ${run.s.toFixed(0)}s`);

  console.log(
    `${script.padEnd(13)} ${runs.length - failed.length} of ${runs.length} passed; slowest ${slowest.join(", ")}`,
  );

  for (const run of failed) {
    const errors = stripVTControlCharacters(readFileSync(run.log, "utf8"))
      .split("\n")
      .filter((line) => /error|fail|✘|×|TS\d+/i.test(line))
      .slice(0, 5)
      .map((line) => `\n    ${line.trim().slice(0, 190)}`);

    console.log(
      `  FAILED rc=${run.rc}${run.timedOut ? " (timed out)" : ""} ${run.dir}${errors.join("")}`,
    );
  }
}

writeFileSync(join(out, "results.json"), JSON.stringify(done));
console.log(`wall ${((Date.now() - began) / 1000).toFixed(0)}s`);

if (stopped) {
  console.log(`stopped by a signal; ${queue.length} runs did not start`);
}

process.exitCode = stopped || done.some((run) => run.rc !== 0) ? 1 : 0;
