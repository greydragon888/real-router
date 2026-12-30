<div>
  <h1>Motion Animations</h1>
  <p>
    Router-coordinated recipe via Svelte's built-in
    <code>transition:</code> directives —
    <a href="https://svelte.dev/docs/svelte/transition">first-class
    Svelte primitives</a>, no external library. The
    <code>&lbrace;#if !exit.isLeaving&rbrace;</code> block in
    <code>TransitionHost.svelte</code> wraps a single page-level
    <code>&lt;div&gt;</code> with <code>in:fly</code> and
    <code>out:fly</code> transitions; it closes while the router
    leaves the page, and that starts the out transition. The handler
    of <code>useRouteExit</code> (from <code>@real-router/svelte</code>)
    returns a Promise resolved when the element's
    <code>onoutroend</code> fires — URL and UI stay in lock-step, same
    semantics as the other three examples.
  </p>

  <h2>Scenarios to try</h2>
  <ol>
    <li>
      <strong>Cross-route fade + slide</strong>: click <em>About</em>.
      The page-level <code>&lt;div&gt;</code> slides out left
      (<code>{`out:fly={{ x: -20, duration: 900 }}`}</code>), the new
      one slides in from right. Sequential — the router moves in
      between, once the old page has gone.
    </li>
    <li>
      <strong>Skip on initial</strong>: reload this page — the heading
      is visible immediately. The transitions are local, Svelte's
      default, so they do not play when the app first shows the page —
      equivalent to motion-react's
      <!-- eslint-disable-next-line unicorn/no-incorrect-template-string-interpolation -- the literal prints Svelte markup, braces included -->
      <code>{`initial={false}`}</code>.
    </li>
    <li>
      <strong>Skip same-route</strong>: click <em>Home</em> while on
      Home — the router rejects with <code>SAME_STATES</code> before
      re-render; <code>isLeaving</code> stays <code>false</code>, so the
      <code>&lbrace;#if&rbrace;</code> does not close.
    </li>
    <li>
      <strong>Reduced motion</strong>: with
      <code>prefers-reduced-motion: reduce</code>, the transition
      durations on transform animations should be respected — Svelte's
      transitions honor the media query when used with
      <code>reduceMotion: "user"</code> patterns. Implementation
      detail of the chosen transition function.
    </li>
    <li>
      <strong>Abort safety (rapid clicks)</strong>: click sidebar
      links rapid-fire — each click calls off the navigation before it,
      the page leaves once, and only the last route enters.
    </li>
  </ol>

  <h2>Differences from motion-react</h2>
  <p>
    motion-react ships <code>layoutId</code> for cross-component hero
    morphs and <code>&lt;motion.li layout&gt;</code> for automatic list
    reorder. Svelte's built-in transitions are
    <strong>per-element entry/exit</strong> only — they do not pair
    elements across the route boundary or animate position changes
    automatically. For those scenarios, see
    <code>route-animations/</code>'s <code>useHeroMorph</code> (~110
    LOC) and <code>useListFlip</code> (~230 LOC) — manual WAAPI
    inverse-FLIP.
  </p>
  <p>
    What this example demonstrates uniquely:
    <strong>library-free, router-coordinated entry/exit</strong>. The
    router stays blocked on the page-level exit Promise (resolved by
    <code>onoutroend</code>), so URL and UI stay in lock-step — same
    semantics as <code>route-animations/</code> and
    <code>page-animations/</code>, but expressed through Svelte's
    declarative transition directives instead of CSS keyframes +
    <code>animationend</code> bookkeeping or an external animation
    library.
  </p>

  <p>
    See <em>About</em> for the side-by-side comparison with all four
    approaches and when each is the right call.
  </p>
</div>
