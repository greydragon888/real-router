#!/usr/bin/env bash
# Sample the runner cgroup's memory counters around a measured step (#2376).
#
# Why: hitting `memory.max` makes the kernel force-reclaim rather than kill, so
# `oom_kill` stays 0, the journal records nothing, and the unit's
# OOMScoreAdjust / OOMPolicy guards never fire — they guard the kill path, and
# there is no kill. Direct reclaim stalls the measured process and re-faults its
# file pages, which moves exactly the components a simulation run reports. The
# only trace is a counter, and until this script nobody read it.
#
# Measured 2026-09-16 on the runner: memory.events `max` 2208 over 5.5 days,
# `oom_kill` 0, MemoryPeak exactly MemoryMax + one page. cgroup v2 counts page
# cache against the limit and these suites read heavily, so the ceiling is
# reached by cache rather than by demand.
#
# Two things make a measurement suspect: one hit of that limit, or memory stalls
# over STALL_PERCENT of the step. ⚠ `max` counts the unit's own limit alone. The
# limit of the slice above it and a host short of memory show as stalls, and so
# does reading back pages that were evicted before the step began: the host
# lends its memory to production services and to other runners, so a few
# milliseconds of stall are what a healthy run looks like.
#
# Usage:
#   cgroup-sample.sh capture <snapshot-file>
#   cgroup-sample.sh report <before-file> <after-file> <label>
#
# bash 3.2 compatible (repo floor): no associative arrays, no ${v^^}, no mapfile.

set -euo pipefail

# The share of the step every task may spend stalled on memory.
STALL_PERCENT=1

die() {
  # A sampler that reports zeros when it cannot read is worse than no sampler:
  # the failure direction looks like good news. Fail the step instead.
  printf '::error title=cgroup sampler::%s\n' "$1" >&2
  exit 1
}

resolve_cgroup() {
  # cgroup v2: the unified hierarchy is the line whose first field is `0`. The
  # path is relative to the cgroup mount. Deriving it beats hardcoding the unit
  # name, which embeds this host's IP-derived hostname and would break silently
  # on any rename.
  [ -r /proc/self/cgroup ] || die "/proc/self/cgroup is not readable"

  suffix=$(awk -F: '$1 == "0" { print $3; exit }' /proc/self/cgroup)
  [ -n "$suffix" ] || die "no cgroup v2 (unified) entry in /proc/self/cgroup"

  path="/sys/fs/cgroup${suffix}"
  [ -d "$path" ] || die "resolved cgroup path does not exist: $path"
  [ -r "$path/memory.events" ] || die "cannot read $path/memory.events"
  [ -r "$path/memory.pressure" ] || die "cannot read $path/memory.pressure"
  [ -r "$path/memory.stat" ] || die "cannot read $path/memory.stat"

  printf '%s\n' "$path"
}

# count_field <file> <name> — a line "<name> <count>", the form of
# `memory.events`, of `memory.stat` and of `captured_at`.
count_field() {
  awk -v k="$2" '$1 == k { print $2; found = 1 } END { if (!found) print "" }' "$1"
}

# pressure_total <file> <some|full> — the `total=` microsecond counter.
pressure_total() {
  awk -v k="$2" '$1 == k { for (i = 2; i <= NF; i++) if ($i ~ /^total=/) { sub(/^total=/, "", $i); print $i; found = 1 } } END { if (!found) print "" }' "$1"
}

# compute <extractor> <key> — sets D_BEFORE / D_AFTER / D_DELTA.
#
# ⚠ Called PLAINLY, never inside $( ). `die` must run in the script's own shell:
# from a command substitution its `exit 1` leaves only the subshell, the caller
# carries on with an empty value, and the failure surfaces — if at all — as an
# unrelated `unbound variable` further down. Caught by this script's own
# malformed-input control.
D_BEFORE=""
D_AFTER=""
D_DELTA=""
compute() {
  D_BEFORE=$("$1" "$before" "$2")
  D_AFTER=$("$1" "$after" "$2")
  case "$D_BEFORE" in ''|*[!0-9]*) die "field '$2' missing or not a number in $before" ;; esac
  case "$D_AFTER" in ''|*[!0-9]*) die "field '$2' missing or not a number in $after" ;; esac
  D_DELTA=$((D_AFTER - D_BEFORE))
}

case "${1:-}" in
  capture)
    [ $# -eq 2 ] || die "usage: $0 capture <snapshot-file>"
    cg=$(resolve_cgroup)
    {
      printf '# cgroup %s\n' "$cg"
      printf 'captured_at %s\n' "$(date +%s)"
      cat "$cg/memory.events"
      cat "$cg/memory.pressure"
      cat "$cg/memory.stat"
    } > "$2"
    printf 'cgroup sampler: captured %s from %s\n' "$2" "$cg"
    ;;

  report)
    [ $# -eq 4 ] || die "usage: $0 report <before-file> <after-file> <label>"
    before=$2
    after=$3
    label=$4
    [ -r "$before" ] || die "before-snapshot not readable: $before"
    [ -r "$after" ] || die "after-snapshot not readable: $after"

    compute count_field captured_at
    seconds=$D_DELTA
    # The clock counts whole seconds, and a step that fails at once takes none.
    [ "$seconds" -gt 0 ] || seconds=1
    compute count_field max
    max_d=$D_DELTA
    compute count_field high
    high_d=$D_DELTA
    compute count_field oom
    oom_d=$D_DELTA
    compute count_field oom_kill
    kill_d=$D_DELTA
    compute pressure_total some
    some_d=$D_DELTA
    compute pressure_total full
    full_d=$D_DELTA
    compute count_field pgscan_direct
    direct_d=$D_DELTA
    compute count_field pgscan_kswapd
    kswapd_d=$D_DELTA
    compute count_field workingset_refault_file
    file_d=$D_DELTA
    compute count_field workingset_refault_anon
    anon_d=$D_DELTA

    share=$(awk -v us="$full_d" -v s="$seconds" 'BEGIN { printf "%.2f", us / (s * 10000) }')
    counters="memory.events max +$max_d, memory.pressure full +$full_d us of $seconds s ($share %), pgscan direct +$direct_d kswapd +$kswapd_d, workingset_refault file +$file_d anon +$anon_d"
    # The log keeps the counters of every run; the summary has no API.
    printf 'cgroup sampler: %s: %s\n' "$label" "$counters"

    verdict=""
    if [ "$max_d" -gt 0 ]; then
      verdict="the job hit its memory limit"
    elif [ "$full_d" -gt $((seconds * STALL_PERCENT * 10000)) ]; then
      verdict="memory stalls took more than $STALL_PERCENT % of the step"
    fi

    summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
    # shellcheck disable=SC2016 # the backticks below are MARKDOWN for the job
    # summary and `%s` is printf's; neither is a shell expansion, so single
    # quotes are what keeps them literal.
    {
      printf '### cgroup memory during `%s`\n\n' "$label"
      printf '| counter | delta over the step |\n'
      printf '| --- | ---: |\n'
      printf '| `memory.events max` — times pushed to `memory.max` | **%s** |\n' "$max_d"
      printf '| `memory.events high` | %s |\n' "$high_d"
      printf '| `memory.events oom` / `oom_kill` | %s / %s |\n' "$oom_d" "$kill_d"
      printf '| `memory.pressure some` (µs stalled) | %s |\n' "$some_d"
      printf '| `memory.pressure full` (µs, all tasks stalled) | %s |\n' "$full_d"
      printf '| `pgscan_direct` / `pgscan_kswapd` — pages scanned for eviction | %s / %s |\n' "$direct_d" "$kswapd_d"
      printf '| `workingset_refault_file` / `_anon` — evicted pages read back | %s / %s |\n' "$file_d" "$anon_d"
      printf '\n'
      if [ "$max_d" -gt 0 ]; then
        printf '> ⚠ **This job reclaimed under its cgroup ceiling.** Direct reclaim stalls the\n'
        printf '> measured process and re-faults its file pages, so treat this run as suspect\n'
        printf '> and do not let it seed a baseline without a second measurement (#2375).\n'
      elif [ -n "$verdict" ]; then
        printf '> ⚠ **Memory stalls took %s %% of the step**, and the job never reached its own\n' "$share"
        printf '> limit, so the cause is outside it, on the host. Treat this run as suspect and\n'
        printf '> do not let it seed a baseline without a second measurement (#2375).\n'
      else
        printf '> The job never reached its memory limit, and memory stalls took %s %% of the step.\n' "$share"
      fi
    } >> "$summary"

    if [ -n "$verdict" ]; then
      printf '::warning title=memory during %s::%s — this measurement is suspect (#2375): %s\n' \
        "$label" "$verdict" "$counters"
    fi
    ;;

  *)
    die "usage: $0 capture <file> | report <before> <after> <label>"
    ;;
esac
