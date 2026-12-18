---
"@real-router/logger-plugin": patch
---

Remove the unused `isOpen()` method from the plugin's internal console-group manager (#3290)

Nothing changes for a consumer. The method was not exported and nothing in the plugin called it. `close()` also stops checking whether groups are enabled, because `open()` records an open group only when they are. Transitions open and close their console groups as in the released version.
