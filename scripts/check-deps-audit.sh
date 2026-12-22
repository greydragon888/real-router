#!/bin/bash

# Vulnerability scan over every pnpm-lock.yaml and Cargo.lock git lists, via
# osv-scanner. Mirrors the GHSA database used by GitHub Dependency Review; its
# entry in scripts/checks.mjs says where it runs.
#
# osv-scanner is the `osv-scanner` entry of toolchain/repo/package.json, an `aqua:`
# devDependency: `pnpm install` links the pinned release into node_modules/.bin,
# which `pnpm lint:audit` puts first on PATH. Without it the script skips —
# keeps the hook non-blocking for fresh clones. A scanner below
# OSV_SCANNER_FLOOR fails instead.
#
# Usage: ./scripts/check-deps-audit.sh

set -e

if ! command -v osv-scanner >/dev/null 2>&1; then
  echo "⚠️  osv-scanner not found — skipping dependency audit."
  echo "    Install with: pnpm install (package.json pins it)"
  echo "    (Hook stays non-blocking; CI Dependency Review still runs.)"
  exit 0
fi

# ⚠ A floor, not an exact pin. A pnpm 12 lockfile written with the version
# switch on holds two YAML documents, the first listing pnpm's own binaries,
# and osv-scanner before 2.6.0 reads only the first: it prints `No issues found`
# and exits 0 without seeing the dependency tree. This repository's lockfiles
# are one document (`pmOnFail: ignore` turns the switch off), so the floor
# guards a lockfile written without that setting. 2.6.0 is the first release
# built on the osv-scalibr fix
# (google/osv-scalibr#2385). The failure lives below the floor, and an exact
# pin would also fail every push after a `brew upgrade`.
OSV_SCANNER_FLOOR="2.6.0"

osv_version="$(osv-scanner --version 2>/dev/null |
  sed -n 's/^osv-scanner version: \([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*/\1/p')"
if [ -z "$osv_version" ]; then
  echo "❌ Could not read the osv-scanner version — the audit did NOT run."
  echo "   It must be $OSV_SCANNER_FLOOR or newer: run it as pnpm lint:audit after pnpm install"
  exit 3
fi
# The lower of the two, field by field as numbers: as strings, 2.16.0 sorts
# below 2.6.0.
lower="$(printf '%s\n%s\n' "$OSV_SCANNER_FLOOR" "$osv_version" |
  sort -t . -k 1,1n -k 2,2n -k 3,3n | head -n 1)"
if [ "$lower" != "$OSV_SCANNER_FLOOR" ]; then
  echo "❌ osv-scanner $osv_version is below $OSV_SCANNER_FLOOR — the audit did NOT run."
  echo "   Below it, a two-document pnpm 12 lockfile scans as pnpm alone and reads as clean."
  echo "   Run it as pnpm lint:audit after pnpm install."
  exit 3
fi

# Everything is resolved from the script's own location, never from cwd: the
# config path used to be the relative `scripts/osv-scanner.toml`, so invoking
# this from anywhere but the repo root silently dropped the whole allowlist
# (measured: 21 advisories, 42 rows) instead of failing.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Enumerate the lockfiles explicitly instead of walking the tree (#1992).
# `osv-scanner scan source --recursive .` resolves .gitignore by walking UP
# from the scan root and then tests the root against those rules — so a
# checkout that sits under an ignored ancestor path (every agent worktree, at
# .claude/worktrees/, matched by `/.claude/*`) is itself "ignored", the walk
# ends at one inode with zero extractions, and osv-scanner exits 128. Measured
# on 2.3.8 AND on 2.5.1; a real `.git` directory at the scan root does not stop
# it, so this is not about worktrees (upstream: google/osv-scanner#286, closed
# by a test-only workaround).
#
# ⚠ `--no-ignore` is NOT the alternative: it makes the walk pick up the
# lockfiles of OTHER worktrees under .claude/ plus vendored node_modules trees
# (45 extractions where 3 are ours, 13.5s), so the verdict starts depending on
# unrelated branches. Enumerating gives byte-identical coverage — the same 3
# extractions the healthy walk finds — in 33ms.
#
# The list is derived, never hardcoded: a fourth Tauri example would otherwise
# fall out of audit scope in silence. `--cached --others --exclude-standard` is
# exactly what the walk covered (tracked + untracked-but-not-ignored).
# workaround: revisit:2027-06-14
if git -C "$REPO_ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  lockfiles="$(git -C "$REPO_ROOT" ls-files --cached --others --exclude-standard -- \
    'pnpm-lock.yaml' ':(glob)**/pnpm-lock.yaml' 'Cargo.lock' ':(glob)**/Cargo.lock')"
else
  # Not a git checkout (release tarball, vendored copy) — git's index isn't
  # there to ask, so fall back to the filesystem.
  lockfiles="$(cd "$REPO_ROOT" && find . -name node_modules -prune -o \
    \( -name pnpm-lock.yaml -o -name Cargo.lock \) -print | sed 's|^\./||')"
fi

# ⚠ An empty set is "the audit did not run", never "the audit passed". Its own
# exit code, so it can never be mistaken for a finding either.
if [ -z "$lockfiles" ]; then
  echo "⚠️  No lockfiles found under $REPO_ROOT — the audit did NOT run."
  exit 2
fi

# Build `--lockfile <path>` per file. bash 3.2 (macOS) — no arrays, no process
# substitution; positional params are the portable list.
set --
OLDIFS=$IFS
IFS='
'
for f in $lockfiles; do set -- "$@" --lockfile "$f"; done
IFS=$OLDIFS

echo "🔒 auditing $(($# / 2)) lockfile(s)"

# Config (scripts/osv-scanner.toml) is the source of `allow-ghsas` in
# .github/dependency-review-config.yml, and adds RUSTSEC advisories, which
# GitHub Dependency Review does not read and osv-scanner does.
set +e
# --verbosity warn silences osv-scanner's per-ignore "<id> has been filtered out because:
# <reason>" info logging — one line per IgnoredVulns entry × each matching lockfile (~40 lines,
# doubled by the two identical Tauri desktop-example Cargo.lock files). The results table and
# exit code are result output, not logging, so real findings still surface at warn level.
(cd "$REPO_ROOT" && osv-scanner scan source --config="$SCRIPT_DIR/osv-scanner.toml" "$@" --verbosity warn)
exit_code=$?
set -e

# ⚠ Never collapse these. osv-scanner distinguishes its outcomes by exit code —
# 1 is "found something", 127/128 are "could not run" — and reporting a scan
# that never happened as a finding is only the loud half of that mistake: the
# quiet half (a no-op that reads as a pass) is what `--allow-no-lockfiles`
# would produce, and it is the failure mode this repo keeps finding in its own
# guards (#1838, #1913, #1992).
case $exit_code in
  0) ;;
  1)
    echo ""
    echo "❌ Vulnerabilities detected. Triage steps:"
    echo "   1. Bump the affected package (prefer patch/minor)."
    echo "   2. If unfixable & non-shipped (example/dev), add an entry to"
    echo "      scripts/osv-scanner.toml, then run node scripts/sync-config.mjs --write."
    ;;
  *)
    echo ""
    echo "⚠️  osv-scanner could not complete (exit $exit_code) — the audit did NOT run."
    echo "   This is not a clean result: nothing was checked against the GHSA database."
    ;;
esac

exit $exit_code
