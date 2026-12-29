#!/bin/bash
set -euo pipefail

# Smoke test: pack all public packages, install from tarballs into
# an isolated temp project, verify that every export resolves, check the
# loader errors of @real-router/ssr-utils in its builds and copies, check that
# the ES modules and the CommonJS files of core are one core, check that every
# CommonJS file runs as strict code, and run the legacy entries of
# @real-router/react on React 18.
#
# Catches:
# - Private packages leaking into dependencies (#413)
# - Source files shipped in tarball causing Vite resolve failures (#418)
# - Broken export paths, missing dist files
# - Conflicting Router declarations in the two history plugins (#3456)
# - Loader errors of @real-router/ssr-utils that go wrong in its builds and
#   copies or behind the SSR plugins' `./errors` (Phase 4)
# - Copies of @real-router/core that do not know each other's routers and
#   errors, or an output without the name of its sources (Phase 5)
# - A CommonJS file that `require()` runs as sloppy code (Phase 6)
# - A legacy entry of @real-router/react that needs React 19 (Phase 7)
#
# Usage: bash scripts/smoke-test-packages.sh

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Packages that cannot be imported in plain Node.js (`types` used to head this
# list; the package was folded into core as the /types subpath in wave-2):
# - solid: its JSX is compiled for the DOM, and Node takes Solid's server build
# - svelte: .svelte files require Svelte compiler
# - angular: needs @angular/compiler + DI context at import time
#            (e.g. PlatformLocation triggers JIT compilation of injectables)
SKIP_IMPORT="@real-router/solid @real-router/svelte @real-router/angular"

# Subpaths whose export map declares `require` but whose CJS entry cannot be
# loaded in practice. Keep this TINY and justified — like SKIP_IMPORT it is an
# escape hatch, and every entry here is a defect to fix upstream, not a rule.
#
# Currently EMPTY, and that is the point: its only entry was
# @real-router/react/ink, whose `require` condition could never load (it requires
# ink, which is ESM-only and has top-level await). The fix was to drop the condition —
# the subpath is now ESM-only, so this loop classifies it from the export map and
# skips its CJS pass without needing an exception (#1628). An empty list must
# match NOTHING; see the `grep -qxF` note at the call site.
SKIP_REQUIRE=""
TEMP_DIR="$(mktemp -d)"
TARBALLS_DIR="$TEMP_DIR/tarballs"
PROJECT_DIR="$TEMP_DIR/consumer"

cleanup() {
  rm -rf "$TEMP_DIR"
}
trap cleanup EXIT

mkdir -p "$TARBALLS_DIR" "$PROJECT_DIR"

echo "=== Phase 1: Pack all public packages ==="

# Collect public package names and pack them
PACKAGES=()
for pkg_json in "$REPO_ROOT"/packages/*/package.json; do
  # Skip private packages. Read the actual JSON field — `grep '"private"'`
  # also matched `"private": false` and any "private" substring elsewhere,
  # misclassifying a public package as private (#810 audit 3.4).
  if [ "$(node -p "require('$pkg_json').private === true" 2>/dev/null)" = "true" ]; then
    continue
  fi

  pkg_dir="$(dirname "$pkg_json")"
  pkg_name="$(node -e "console.log(require('$pkg_json').name)")"
  PACKAGES+=("$pkg_name")

  echo "  Packing $pkg_name..."
  (cd "$pkg_dir" && pnpm pack --pack-destination "$TARBALLS_DIR") > /dev/null 2>&1
done

# Fail loudly if nothing was packed. Doubles as bash-3.2 safety: expanding an
# EMPTY array with "${arr[@]}" under `set -u` is an "unbound variable" error on
# bash 3.2 (the CLAUDE.md lower bound for locally-run scripts; CI's bash 5 is
# unaffected) — past this guard every "${PACKAGES[@]}" expansion is non-empty.
# `${#arr[@]}` (length) is safe on empty arrays even on 3.2.
if [ "${#PACKAGES[@]}" -eq 0 ]; then
  echo "ERROR: no public packages found under packages/ — nothing to smoke-test"
  exit 1
fi

echo "  Packed ${#PACKAGES[@]} packages"

echo ""
echo "=== Phase 2: Create isolated consumer project ==="

# Minimal package.json
cat > "$PROJECT_DIR/package.json" << 'PKGJSON'
{
  "name": "smoke-test-consumer",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "dependencies": {}
}
PKGJSON

# Install all tarballs
echo "  Installing from tarballs..."
INSTALL_ARGS=()
for tarball in "$TARBALLS_DIR"/*.tgz; do
  INSTALL_ARGS+=("$tarball")
done

# Same guard pair as PACKAGES above: an empty tarball set means the pack phase
# silently produced nothing (would reach `npm install` as a literal unmatched
# glob), and a non-empty guarantee keeps "${INSTALL_ARGS[@]}" bash-3.2-safe.
if [ "${#INSTALL_ARGS[@]}" -eq 0 ]; then
  echo "ERROR: no tarballs in $TARBALLS_DIR — pack phase produced nothing"
  exit 1
fi

# Optional peer deps are not auto-installed by npm — add them explicitly so
# their subpath entries can be imported by Phase 3. A real consumer using
# `@real-router/react/ink` would install `ink` themselves.
OPTIONAL_PEERS=(
  "ink@^8.0.0"
)

# Install with --install-strategy=hoisted to simulate flat npm layout
# Use npm (not pnpm) to simulate real consumer experience.
#
# `--strict-allow-scripts=true` pins the npm-12 posture as a TESTED INVARIANT
# rather than a lucky property of today's tree. npm 12 (already `latest`) makes
# dependency lifecycle scripts opt-in: unapproved `preinstall`/`install`/
# `postinstall` and implicit node-gyp builds are skipped with a warning and the
# install still SUCCEEDS. That permissive default is exactly what would let an
# install script silently appear in a published package's tree and only surface
# as breakage on a consumer's machine. The strict flag turns the same situation
# into a red CI run here. Verified against the real npm@12.0.2 that the current
# tree (local tarballs + the optional `ink` peer) passes both with v12 defaults
# and with this flag; npm silently ignores unknown flags, so on an older bundled
# npm (< 11.16) this degrades to a no-op rather than failing. See #1596 item 6.
#
# The output goes to a log. On a failure the script prints its `npm error`
# lines: they name the package or version npm could not fetch, and the last
# lines of the output do not.
INSTALL_LOG="$TEMP_DIR/npm-install.log"
npm_install_in() {
  local project="$1"
  shift
  if ! (cd "$project" && npm install --install-strategy=hoisted --strict-allow-scripts=true "$@") > "$INSTALL_LOG" 2>&1; then
    echo "ERROR: npm install failed"
    grep -E '^npm (error|ERR!)' "$INSTALL_LOG" || cat "$INSTALL_LOG"
    exit 1
  fi
  tail -3 "$INSTALL_LOG"
}
npm_install_in "$PROJECT_DIR" "${INSTALL_ARGS[@]}" "${OPTIONAL_PEERS[@]}"

# An application and its tests can use different history plugins in one
# program. Import memory first: the reverse order alone misses #3456.
echo "  Checking the history plugins together in ES modules and CommonJS..."
(
  cd "$PROJECT_DIR"
  cat > history.mts <<'TS'
import "@real-router/memory-plugin";
import "@real-router/navigation-plugin";
import type { Router } from "@real-router/core";

declare const router: Router;
const back: boolean = router.canGoBack();
const forward: boolean = router.canGoForward();
TS
  cp history.mts history.cts
  "$REPO_ROOT/node_modules/.bin/tsc" --noEmit --strict --module nodenext --target es2022 history.mts history.cts
)

echo ""
echo "=== Phase 3: Verify all exports resolve ==="

FAILED=0
PASSED=0

for pkg_name in "${PACKAGES[@]}"; do
  # Skip packages that can't be imported in Node.js
  if grep -qw "$pkg_name" <<<"$SKIP_IMPORT"; then
    # Still verify the package was installed
    if [ -d "$PROJECT_DIR/node_modules/$pkg_name" ]; then
      PASSED=$((PASSED + 1))
      continue
    else
      echo "  FAIL: $pkg_name — not installed"
      FAILED=$((FAILED + 1))
      continue
    fi
  fi

  # Get all export subpaths from package.json
  pkg_json="$PROJECT_DIR/node_modules/$pkg_name/package.json"

  if [ ! -f "$pkg_json" ]; then
    echo "  FAIL: $pkg_name — not installed"
    FAILED=$((FAILED + 1))
    continue
  fi

  # Extract export subpaths, tagging each with whether its entry declares a
  # `require` condition. Both halves of a dual build must be exercised: the ESM
  # side alone never loads dist/cjs, so a broken CJS bundle (bad interop, missing
  # file, syntax error from the second tsdown format) shipped green — publint
  # only reads the manifest and attw only resolves TYPES under `require`, neither
  # executes the CJS entry. The tag keeps that honest: angular ships FESM2022 and
  # svelte ships svelte-package output, both a single ESM `default`, so a blind
  # require() on them would be a false red rather than a finding. (Audit §4.6.)
  entries=$(node -e "
    const pkg = require('$pkg_json');
    const exports = pkg.exports || {};
    // A 'require' condition anywhere except inside 'types' (which resolves .d.ts,
    // not runtime code) means the entry has a real CJS build.
    const hasRequire = (value) =>
      typeof value === 'object' && value !== null &&
      Object.entries(value).some(([key, sub]) => key === 'require' || (key !== 'types' && hasRequire(sub)));
    for (const [key, value] of Object.entries(exports)) {
      const spec = key === '.' ? pkg.name : pkg.name + '/' + key.slice(2);
      console.log(spec + ' ' + (hasRequire(value) ? 'dual' : 'esm-only'));
    }
  " 2>/dev/null || echo "$pkg_name esm-only")

  while read -r subpath kind; do
    [ -z "$subpath" ] && continue

    # ESM side (must run from the consumer project dir so resolution is a real
    # consumer's resolution, not the workspace's).
    result=$(cd "$PROJECT_DIR" && node --input-type=module -e "
      import('$subpath')
        .then(() => console.log('OK'))
        .catch(e => { console.log('FAIL: ' + e.message.split('\n')[0]); process.exit(1); });
    " 2>&1) || true

    if grep -q "^OK" <<<"$result"; then
      PASSED=$((PASSED + 1))
    else
      echo "  FAIL: $subpath (esm) — $result"
      FAILED=$((FAILED + 1))
    fi

    # CJS side, only where the export map actually declares `require` and the
    # subpath is not a documented exception. `grep -qxF` over the lines `printf`
    # prints (whole-line, fixed-string) rather than `grep -qw`: an empty exception list must match
    # NOTHING, and a bare `grep -qw ""` would match every subpath and silently
    # disable the whole CJS check.
    # shellcheck disable=SC2086
    if [ "$kind" = "dual" ] && ! grep -qxF "$subpath" < <(printf '%s\n' $SKIP_REQUIRE); then
      result=$(cd "$PROJECT_DIR" && node -e "
        try { require('$subpath'); console.log('OK'); }
        catch (e) { console.log('FAIL: ' + e.message.split('\n')[0]); process.exit(1); }
      " 2>&1) || true

      if grep -q "^OK" <<<"$result"; then
        PASSED=$((PASSED + 1))
      else
        echo "  FAIL: $subpath (cjs) — $result"
        FAILED=$((FAILED + 1))
      fi
    fi
  done <<< "$entries"
done

echo ""
echo "=== Results ==="
echo "  Passed: $PASSED"
echo "  Failed: $FAILED"

if [ "$FAILED" -gt 0 ]; then
  echo ""
  echo "Smoke test FAILED — $FAILED export(s) could not be resolved"
  exit 1
fi

echo ""
echo "All $PASSED exports resolve correctly from consumer perspective"

echo ""
echo "=== Phase 4: Loader errors of ssr-utils in its builds and copies ==="

# @real-router/ssr-utils exports the loader errors and withTimeout, and the
# `./errors` subpath of each SSR plugin re-exports them. `import` and `require`
# load two builds of the package, and an application whose own ssr-utils
# leaves a plugin's range gives the plugin a copy of its own, which npm puts
# under the plugin. The copy here sits there too, so the six places below hold
# four different classes of each: two builds of two copies.
SECOND_COPY="$PROJECT_DIR/node_modules/@real-router/ssr-data-plugin/node_modules/@real-router/ssr-utils"
mkdir -p "$(dirname "$SECOND_COPY")"
cp -R "$PROJECT_DIR/node_modules/@real-router/ssr-utils" "$SECOND_COPY"

# The check is `loaderErrorFailures` in `scripts/loader-error-identity.mjs`,
# whose docblock lists what it holds.
if ! (cd "$PROJECT_DIR" && CHECK="$REPO_ROOT/scripts/loader-error-identity.mjs" node --input-type=module -e "
  import { createRequire } from 'node:module';
  import { pathToFileURL } from 'node:url';

  const { loaderErrorFailures } = await import(pathToFileURL(process.env.CHECK).href);
  const require = createRequire(process.cwd() + '/');
  const places = [];
  for (const spec of [
    '@real-router/ssr-utils',
    '@real-router/rsc-server-plugin/errors',
    '@real-router/ssr-data-plugin/errors',
  ]) {
    places.push({ label: spec + ' (import)', module: await import(spec) });
    places.push({ label: spec + ' (require)', module: require(spec) });
  }
  const failures = await loaderErrorFailures(places, { distinct: 4 });
  for (const failure of failures) {
    console.log('  FAIL: ' + failure);
  }
  if (failures.length > 0) {
    process.exit(1);
  }
  console.log('  ' + places.length + ' places: instanceof holds for every loader error');
"); then
  echo ""
  echo "Smoke test FAILED — the loader errors of ssr-utils failed Phase 4"
  exit 1
fi

echo ""
echo "=== Phase 5: The ES modules and the CommonJS files of core are one core ==="

# `import` and `require` load two copies of core. They share what core knows by
# identity under the name of their build, which the bundler writes in
# (`packages/core/scripts/build-name.mjs`): a vitest run loads `src`, where
# there is none, and cannot see it missing or wrong. This phase looks for the
# name of the sources in both outputs, and hands a router and the errors of each
# copy to the doors of both. A copy renamed to another build is the CONTROL: it
# refuses the router and takes none of the errors for its own.
if ! (cd "$PROJECT_DIR" && SOURCES="$REPO_ROOT/packages/core" node --input-type=module -e "
  import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
  import { createRequire } from 'node:module';
  import { join } from 'node:path';
  import { pathToFileURL } from 'node:url';

  const { buildName } = await import(pathToFileURL(join(process.env.SOURCES, 'scripts/build-name.mjs')).href);
  const require = createRequire(process.cwd() + '/');
  const CORE = 'node_modules/@real-router/core';
  const name = buildName(process.env.SOURCES);
  const failures = [];

  for (const dir of ['dist/esm', 'dist/cjs']) {
    const files = readdirSync(join(CORE, dir)).filter((file) => file.endsWith('js'));
    if (!files.some((file) => readFileSync(join(CORE, dir, file), 'utf8').includes(name))) {
      failures.push('no file of ' + dir + ' carries the name of the sources, ' + name);
    }
  }

  const RENAMED = 'renamed-core';
  cpSync(join(CORE, 'dist/esm'), RENAMED, { recursive: true });
  for (const file of readdirSync(RENAMED).filter((file) => file.endsWith('.mjs'))) {
    const code = readFileSync(join(RENAMED, file), 'utf8');
    writeFileSync(join(RENAMED, file), code.replaceAll(name, '0.0.0+renamed'));
  }

  const ENTRIES = ['index', 'api', 'utils'];
  const load = async (take) => Object.assign({}, ...(await Promise.all(ENTRIES.map(take))));
  const spec = (entry) => '@real-router/core' + (entry === 'index' ? '' : '/' + entry);
  const copies = {
    import: await load((entry) => import(spec(entry))),
    require: await load(async (entry) => require(spec(entry))),
  };
  const renamed = await load((entry) => import(pathToFileURL(join(RENAMED, entry + '.mjs')).href));

  if (copies.import.createRouter === copies.require.createRouter) {
    failures.push('import and require load one copy, so nothing here is compared');
  }

  for (const [of, copy] of Object.entries(copies)) {
    const router = copy.createRouter([{ name: 'home', path: '/' }]);
    await router.start('/');
    const expected = new copy.RouterError(copy.errorCodes.TRANSITION_CANCELLED);
    const other = new copy.RouterError(copy.errorCodes.TRANSITION_ERR);

    for (const [by, door] of Object.entries(copies)) {
      const say = (what) => failures.push(what + ' (made by ' + of + ', asked of ' + by + ')');
      try {
        if (door.getPluginApi(router).matchPath('/')?.name !== 'home') {
          say('getPluginApi answers for another router');
        }
      } catch (error) {
        say('getPluginApi refuses the router: ' + error.message);
      }
      if (!(router instanceof door.Router)) say('the router is no Router');
      if (!(expected instanceof door.RouterError)) say('the error is no RouterError');
      if (!door.isExpectedRejection(expected)) say('isExpectedRejection does not know an expected code');
      if (door.isExpectedRejection(other)) say('isExpectedRejection takes another code for an expected one');
    }

    let refusal = 'none';
    try {
      renamed.getPluginApi(router);
    } catch (error) {
      refusal = error.message;
    }
    if (!refusal.includes(name + ' built it, and this copy is 0.0.0+renamed')) {
      failures.push('CONTROL: another build does not refuse the router of ' + of + ' by both names: ' + refusal);
    }
    if (renamed.isExpectedRejection(expected)) {
      failures.push('CONTROL: another build takes the error of ' + of + ' for its own');
    }
  }

  for (const failure of failures) {
    console.log('  FAIL: ' + failure);
  }
  if (failures.length > 0) {
    process.exit(1);
  }
  console.log('  import and require are one core, ' + name);
"); then
  echo ""
  echo "Smoke test FAILED — two copies of core do not know each other (Phase 5)"
  exit 1
fi

echo ""
echo "=== Phase 6: Every CommonJS file runs as strict code ==="

# An ES module is strict whatever it holds; a CommonJS file only under a
# "use strict" directive, so the two builds of a package can follow different
# rules. The bundlers check their own output; this phase reads every installed
# package, whatever built it. The check is `commonJsFailures` in
# `tsdown.base.cjs-strict.mjs`, whose docblock lists what it reports.
if ! (cd "$PROJECT_DIR" && CHECK="$REPO_ROOT/tsdown.base.cjs-strict.mjs" node --input-type=module -e "
  import { pathToFileURL } from 'node:url';

  const { commonJsFailures } = await import(pathToFileURL(process.env.CHECK).href);
  const { checked, failures } = commonJsFailures('node_modules/@real-router');
  for (const failure of failures) {
    console.log('  FAIL: ' + failure);
  }
  if (failures.length > 0) {
    process.exit(1);
  }
  console.log('  ' + checked + ' CommonJS files, every one strict code');
"); then
  echo ""
  echo "Smoke test FAILED — a CommonJS file is not strict code (Phase 6)"
  exit 1
fi

echo ""
echo "=== Phase 7: The legacy entries of @real-router/react on React 18 ==="

# `/legacy` and `/legacy/ssr` promise React 18, and every other check runs them
# on 19. This one takes the floor of the peer range. Loading finds an import of
# a name React 18 lacks, through `import` alone: under `require` the name is
# `undefined`, and the entry loads. Rendering finds a React 19 form, such as
# `<Context value>`. The main entry, which needs 19.2, is the CONTROL: it must
# not load.
REACT_18_DIR="$TEMP_DIR/react-18"
mkdir -p "$REACT_18_DIR"
echo '{ "private": true }' > "$REACT_18_DIR/package.json"
npm_install_in "$REACT_18_DIR" react@18.0.0 react-dom@18.0.0
cp -R "$PROJECT_DIR/node_modules/@real-router" "$REACT_18_DIR/node_modules/"

if ! (cd "$REACT_18_DIR" && node --input-type=module -e "
  import { createElement, version } from 'react';
  import { renderToString } from 'react-dom/server';
  import { createRouter } from '@real-router/core';

  const { Link, RouterProvider, useRoute } = await import('@real-router/react/legacy');
  await import('@real-router/react/legacy/ssr');

  const router = createRouter([{ name: 'home', path: '/' }]);
  await router.start('/');
  const Page = () => createElement(Link, { routeName: useRoute().route.name }, 'Home');
  const html = renderToString(createElement(RouterProvider, { router }, createElement(Page)));
  if (!html.endsWith('>Home</a>')) {
    throw new Error('/legacy rendered ' + html);
  }

  const mainLoads = await import('@real-router/react').then(() => true, () => false);
  if (mainLoads) {
    throw new Error('CONTROL: the main entry loads on React ' + version);
  }
  console.log('  /legacy renders and /legacy/ssr loads on React ' + version);
"); then
  echo ""
  echo "Smoke test FAILED — a legacy entry of react failed on React 18 (Phase 7)"
  exit 1
fi
