// @ts-nocheck — template source: the double-underscore META/SWEEP/GRID/DATA/VERSIONS tokens
// below are build-time placeholders that build-deck.mjs string-replaces before this becomes
// valid JS. The raw file is not standalone-valid and is in no tsconfig; IDE-only checking
// would flag those placeholders as undefined names (TS 2570).
// (Do NOT write the literal __token__ forms in this comment — build-deck's single-occurrence
//  string .replace() would consume them here and leave the real assignments unreplaced.)
  const GROUPS=[
    ["Per navigation",[
      ["nav-latency","Navigation latency","click → DOM committed"],
      ["param-nav","Param change","same-route param"],
      ["back-forward","Back / forward","history replay"],
      ["active-links","Active-link nav","links 4 → 256",1],
      ["nested-switch","Sibling switch","depth 1 → 32",1]]],
    ["At scale",[
      ["wide-config","Wide table match","routes 4 → 256",1],
      ["deep-config","Deep tree match","depth 3 → 90",1],
      ["search-param-scaling","Query-param scaling","params 1 → 256",1]]],
    ["Memory & startup",[
      ["table-heap","Route-table memory","256 routes"],
      ["nav-churn","Heap growth","200-nav run"],
      ["gc-per-nav","GC per navigation","256 ↔ 1 params"],
      ["cold-start","Cold start CPU","10 routes"],
      ["link-build","Link mounting","links 4 → 256",1]]],
  ];
  const SWEEP=__SWEEP__;
  const GRID=__GRID__;
  const RANK=["#2f3bd4","#7a84c0","#bcc2e0"];
  const SER={"real-router":"#2f3bd4","react-router":"#c07b2e","vue-router":"#c07b2e","solid-router":"#c07b2e","sv-router":"#c07b2e","angular-router":"#c07b2e","tanstack":"#8a93a3","mateo-router":"#8a93a3"};
  const PN_S=["nav-latency","param-nav","back-forward","active-links","nested-switch"];
  const MEM_S=["nav-churn","gc-per-nav","table-heap","cold-start","link-build"];
  const SCALE_S=["wide-config","deep-config","search-param-scaling"];
  const SCEN={
    "nav-latency":{t:"Navigation latency",c:"3 routes · 40 navs",u:"ms",kind:"bar",what:"A plain link click — from the click until the new route's DOM is committed (settled, pre-paint). The cost you feel on every navigation."},
    "param-nav":{t:"Param change",c:"1 param route · 20 navs",u:"ms",kind:"bar",what:"Navigating within the same route to a different parameter (/users/1 → /users/2). Not a route change — only the value changes."},
    "back-forward":{t:"Back / forward",c:"3 routes · 40 navs",u:"ms",kind:"bar",what:"Browser Back and Forward — replaying history entries through the router."},
    "nav-churn":{t:"Heap growth",c:"200-nav run",u:"KB",kind:"bar",say:["retains less than","retains more than"],what:"Total retained-heap growth over 200 rapid back-to-back navigations — warmup-dominated (caches and lazy structures filling in), not a per-navigation leak rate."},
    "gc-per-nav":{t:"GC per navigation",c:"256 ↔ 1 params",u:"KB",kind:"bar",say:["allocates less than","allocates more than"],what:"Steady-state toggling between a 256-parameter query URL and a 1-parameter one, reading every value — the average transient memory a router allocates per navigation (both directions counted), even the garbage it immediately throws away."},
    "active-links":{t:"Active-link navigation",c:"4 → 256 links",u:"ms",kind:"sweep",n:"links",p:[4,8,16,32,64,128,256],what:"A page of N links that each highlight when active — recomputing “is this link active?” across all N on every navigation, swept 4 → 256 links (log-uniform ×2)."},
    "nested-switch":{t:"Sibling switch",c:"depth 1 → 32",u:"ms",kind:"sweep",n:"levels",p:[1,2,4,8,16,32],what:"Switching sibling routes under a shared layout chain, swept 1 → 32 levels deep (log-uniform ×2) — what the swap costs as the nesting deepens."},
    "link-build":{t:"Link mounting",c:"4 → 256 links",u:"ms",kind:"sweep",n:"links",p:[4,8,16,32,64,128,256],what:"Mounting N Link components at once — building N hrefs and rendering, swept 4 → 256 links (log-uniform ×2)."},
    "cold-start":{t:"Cold start CPU",c:"10 routes",u:"ms",kind:"bar",say:["boots on less CPU than","boots on more CPU than"],what:"Boot script CPU — parsing the router bundle, building the route tree, first match — at a realistic small app of 10 routes. CPU only, first paint not included."},
    "table-heap":{t:"Route-table memory",c:"256 routes",u:"KB",kind:"bar",say:["takes less memory than","takes more memory than"],what:"The router's own route table at 256 routes, isolated: retained JS heap of the app at 256 routes minus the same app at 1 (forced GC). The framework shell and engine floor cancel out, leaving just the matcher's own data structure."},
    "wide-config":{t:"Wide table match",c:"4 → 256 routes",u:"ms",kind:"sweep",n:"routes",p:[4,16,64,256],what:"One URL matched against a wide config: N sibling routes side by side (breadth, vs deep nesting). The matcher alone, in isolation, no render (log-uniform ×4)."},
    "deep-config":{t:"Deep tree match",c:"depth 3 → 90",u:"ms",kind:"sweep",n:"levels",p:[3,30,60,90],what:"One URL matched against a deep config: a nested chain N levels deep (depth, vs wide siblings; linear steps). The matcher alone, in isolation; in the Angular cohort, the whole navigation in the browser, match and render."},
    "search-param-scaling":{t:"Query-param scaling",c:"1 → 256 params",u:"ms",kind:"sweep",n:"params",p:[1,2,4,8,16,32,64,128,256],what:"Reading a query string as its parameter count grows from 1 to 256 (log-uniform ×2) — every value is read. Measured as CPU of a single navigation, post-settle frame work included."},
  };
  // How real-router works, by hand. How it compares is written from the data (deck-render.js), so
  // a text here compares nothing, and names a rival only in a sentence that links to its evidence:
  // tests/deck-texts.test.mjs refuses both. Check a claim against the code before writing it.
  const HOW={
    "nav-latency":{_:"With no asynchronous guard in the way, a click runs the whole transition in one synchronous call: the new state is committed and its subscribers are told before navigate() returns."},
    "param-nav":{_:"The segment that carries the parameter is deactivated and activated again; the segments above it stay as they are. The view reads the new value from the new state."},
    "back-forward":{_:"Back and Forward run the same transition as a click. The target state is read from the history entry the browser returns to."},
    "nav-churn":{_:"Every navigation commits a new frozen state. The router keeps the current one and the one before it."},
    "gc-per-nav":{_:"A link hands over the parameter values themselves: they go into one frozen state object and the URL is built from them. Nothing is parsed back from the URL."},
    "nested-switch":{_:"The segments that differ are deactivated and activated; the layouts both routes share stay mounted."},
    "active-links":{_:"All links of a page share one subscription to the router. A navigation notifies the links whose active state changed."},
    "link-build":{_:"Each link builds its own href from the route table; the active state of all links hangs on one shared subscription.",svelte:"&lt;Link&gt; is a component that derives its href and its class; use:link puts the same navigation on a plain &lt;a&gt;."},
    "cold-start":{_:"The whole engine loads up front, and the route trie is built before the first match — a cost paid once per page load."},
    "table-heap":{_:"The routes live in a prefix trie, a node per URL segment, beside a map of the paths that carry no parameter. Both are built at start."},
    "wide-config":{_:"A path without parameters is one lookup in a map; a path with parameters walks the trie one segment at a time. Neither visits the sibling routes."},
    "deep-config":{_:"A path without parameters is one lookup in a map; a path with parameters walks the trie one segment at a time.",react:"A path without parameters is one lookup in a map; a path with parameters walks the trie one segment at a time. react-router re-scans the branches below the match on each navigation (<a href='https://github.com/remix-run/react-router/issues/15249'>react-router#15249</a>)."},
    "search-param-scaling":{_:"A link hands over the parameter values themselves: they go into one frozen state object, the URL is built from them in one pass, and the view reads plain properties."},
  };
  function how(sc,co){const h=HOW[sc]||{};return h[co]||h._||"";}
  const CO={
    react:{name:"React",matchup:"<b>real-router</b> vs react-router vs @tanstack/react-router"},
    vue:{name:"Vue",matchup:"<b>real-router</b> vs vue-router vs @tanstack/vue-router"},
    solid:{name:"Solid 1",matchup:"<b>real-router</b> vs @solidjs/router vs @tanstack/solid-router"},
    svelte:{name:"Svelte",matchup:"<b>real-router</b> vs sv-router vs mateo-router"},
    angular:{name:"Angular",matchup:"<b>real-router</b> vs @angular/router"},
  };
  // FIELD = the "routers under test" panel, shared by both shells via this splice:
  // [cohort, [[npmName, seedVersion], …]]. Versions here are SEED/FALLBACK only — the built
  // page shows VERSIONS[npmName] (measured at run time, folded into deck-data by deck-extract)
  // and falls back to the seed when a package has no stamped version yet. Keep the seeds
  // roughly current; the measured value is the source of truth.
  const FIELD=[["React",[["@real-router/react","0.29.5"],["react-router","8.2.0"],["@tanstack/react-router","1.170.17"]]],["Vue",[["@real-router/vue","0.18.1"],["vue-router","5.1.0"],["@tanstack/vue-router","1.170.16"]]],["Solid 1",[["@real-router/solid","0.18.1"],["@solidjs/router","0.16.1"],["@tanstack/solid-router","1.170.17"]]],["Svelte",[["@real-router/svelte","0.16.5"],["sv-router","0.17.0"],["@mateothegreat/svelte5-router","2.16.19"]]],["Angular",[["@real-router/angular","0.16.2"],["@angular/router","22.0.6"]]]];
  const COHORTS=[["react","React"],["vue","Vue"],["solid","Solid 1"],["svelte","Svelte"],["angular","Angular"]];
  const META=__META__;
  const DATA=__DATA__;
  const VERSIONS=__VERSIONS__;
