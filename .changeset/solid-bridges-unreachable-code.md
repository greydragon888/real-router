---
"@real-router/solid": patch
---

Remove unreachable code from the internal bridges behind the hooks (#3290)

- The signal and store bridges no longer read the source a second time after subscribing. Every source the hooks build notifies its listener of a snapshot its first subscribe changes, so that read never found a new one.
- The signal bridge no longer catches a throw from the source's snapshot read: the throw reaches the reactive owner, as one from `subscribe()` does. Of the sources the hooks build, only a `<Link>`'s active-state source can throw there, on arguments a validation check refuses, and with the check in place such a link already throws when it mounts.
