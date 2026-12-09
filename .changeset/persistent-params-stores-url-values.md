---
"@real-router/persistent-params-plugin": minor
---

Store what a URL query carries for a tracked param, a bare key and a repeated key included, and refuse no value at navigation time (#3159)

A URL that holds a tracked param bare (`/list?lang`) or twice (`/list?lang=a&lang=b`) made `start()` reject with the plugin's `TypeError`, where the router without the plugin starts, and the same URL typed under `hash-plugin` failed with `Critical error in onPopState`. The same check refused a `null` or an array passed in code — `navigate()` rejected and `buildPath()` threw — and under `browser-plugin`, `hash-plugin` and `memory-plugin` a Back onto an entry recorded with one logged a listener error and published no `state.context.persistentParams`.

- No value is refused at navigation time: a tracked param's value commits exactly as it does without the plugin. A value the router itself refuses, such as a `Symbol`, fails as it fails there, and the stored value stays.
- What a query string carries is stored, and the following navigations carry it: a string, a finite number, a boolean, `null` (a bare key) and an array of them (a repeated key). An array is stored as a frozen copy, and each state the plugin injects it into gets an unfrozen copy of its own.
- A value no query string carries — a `Date`, an object, a function, a `bigint`, `NaN`, `±Infinity`, or an array holding `NaN` or `±Infinity` — commits, is not stored, and clears the stored value, as a commit without the param does. Such a value reaches `state.search` from code, from a route's codec or from a `search-schema-plugin` schema that coerces it.
- This reverses the rule, in force up to 0.10.0, that a tracked param's value is refused with a `TypeError` unless it is a string, a finite number or a boolean, after a removal as before one. The factory config is unchanged: a default is still a string, a finite number or a boolean.

**Breaking Change:** a `null`, an array, a `Date` or an object for a tracked param no longer makes `navigate()` reject or `buildPath()` throw the plugin's `TypeError`; an array the router itself refuses, such as one holding a `Date`, still fails with the router's own. `null` is stored and carried into every later navigation, printed as a bare key under the default `nullFormat`; `undefined` still removes. A `Date`, an object, `NaN` or `±Infinity` commits and clears the stored value. Every later `state.search[key]` and `state.context.persistentParams[key]` may hold `null` or an array.

**Migration:** handle `null` and arrays wherever a tracked param is read — `state.search`, `state.context.persistentParams`, route codecs and guards. To keep them out of the state, validate the query with `search-schema-plugin` registered after this plugin. To persist a date, keep it as text: a route codec that decodes a tracked param into a `Date` clears the stored value when its URL is entered, and a `search-schema-plugin` schema registered after this plugin that coerces it into a `Date` clears it on every commit, a default included.
