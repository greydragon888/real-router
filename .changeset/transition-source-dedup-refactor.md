---
"@real-router/sources": patch
---

Remove the unreachable same-paths dedup guard from `createTransitionSource` (#2893)

Nothing changes for a consumer. Every `TRANSITION_START` and `TRANSITION_LEAVE_APPROVE` already produced a new snapshot: core cancels a transition before it starts the one that supersedes it, and a leave approval carries the `toState` and `fromState` objects its start carried. The snapshot's `toRoute` and `fromRoute` are the event's own states, as in the released version.
