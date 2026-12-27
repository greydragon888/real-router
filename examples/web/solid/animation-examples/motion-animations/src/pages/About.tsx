import type { JSX } from "@solidjs/web";

export function About(): JSX.Element {
  return (
    <div>
      <h1>Four approaches, side by side</h1>
      <p>
        This monorepo ships four first-class examples of router-coordinated
        animations. They cover overlapping ground but emphasise different
        trade-offs.
      </p>

      <h2>view-transitions/</h2>
      <p>
        Browser-driven via <code>document.startViewTransition</code>.
        Pixel-level snapshots of old and new DOM, automatic FLIP for named
        regions, automatic crossfade for everything else. Smallest code, biggest
        browser support gap (Firefox 143- has no API). Hero morphs and
        persistent-shell crossfades come free.
      </p>

      <h2>route-animations/</h2>
      <p>
        Centralised via three thin hooks (<code>usePageAnimator</code>,{" "}
        <code>useHeroMorph</code>, <code>useListFlip</code>) called once at the
        top of <code>App</code>. Each hook wraps <code>useRouteExit</code> from{" "}
        <code>@real-router/solid</code> with its own DOM recipe; pages stay
        declarative — they only mark <code>[data-route-root]</code> /{" "}
        <code>[data-flip-key]</code> attributes. Cross-route coordination (hero
        rects, list FLIP, ghost clones) lives in plain <code>let</code>{" "}
        variables inside the hooks.
      </p>

      <h2>page-animations/</h2>
      <p>
        Distributed via <code>useRouteAnimation(() ={">"} ref, …)</code> per
        page. Each page calls the hook in its own component; the hook itself is
        built on <code>useRouteExit</code> + <code>useRouteEnter</code> from{" "}
        <code>@real-router/solid</code>. Encapsulated, simpler mental model,
        less boilerplate per new page once the hook exists. Cross-page
        coordination needs shared state because each component's hook only sees
        its own lifecycle.
      </p>

      <h2>motion-animations/ (this example)</h2>
      <p>
        Router-coordinated via <code>animate()</code> from{" "}
        <a href="https://motion.dev">
          <code>motion/mini</code>
        </a>
        . One hook, called in <code>App</code>, moves the{" "}
        <code>&lt;div&gt;</code> around the <code>RouteView</code>:{" "}
        <code>useRouteExit</code> starts the exit and returns the Promise that
        the router waits for, <code>useRouteEnter</code> starts the entry. URL
        and UI stay in lock-step like the other three examples.
      </p>
      <p>
        <strong>Difference from the React example:</strong> that one also uses{" "}
        <code>layoutId</code> and <code>&lt;motion.li layout&gt;</code> of{" "}
        <code>motion/react</code>, for the hero morph and the list reorder. This
        one animates the page alone. For those scenarios in Solid, see{" "}
        <code>route-animations/</code> for the hand-rolled WAAPI recipes (
        <code>useHeroMorph</code> ≈ 110 LOC, <code>useListFlip</code> ≈ 230
        LOC).
      </p>

      <h2>Decision tree</h2>
      <ul>
        <li>
          Hero morph or persistent-shell static regions, modern browsers? →{" "}
          <code>view-transitions/</code> (cheapest code).
        </li>
        <li>
          Cross-browser, custom timing per route, hero morph, <em>and</em> list
          FLIP with ghosts, full router coordination? →{" "}
          <code>route-animations/</code>.
        </li>
        <li>
          Cross-browser, simple entry / exit per page, no hero morph, no
          coordinated reorder, encapsulation? → <code>page-animations/</code>.
        </li>
        <li>
          Cross-browser, one library-driven transition for every page, willing
          to add a small dependency, no hero morph, no list FLIP? →{" "}
          <code>motion-animations/</code> (this).
        </li>
      </ul>

      <h2>What this example demonstrates uniquely</h2>
      <p>
        <strong>
          Library-driven entry/exit with router-coordinated semantics.
        </strong>{" "}
        The router stays blocked on the page-level exit Promise, so URL and UI
        stay in lock-step — same semantics as <code>route-animations/</code> and{" "}
        <code>page-animations/</code>, but the entry and the exit are one
        library call each instead of hand-rolled CSS keyframes +{" "}
        <code>animationend</code> bookkeeping.
      </p>

      <h2>The wiring</h2>
      <p>
        See <code>src/App.tsx</code> and <code>src/use-page-transition.ts</code>
        . The handler of <code>useRouteExit</code> from{" "}
        <code>@real-router/solid</code> returns a Promise that resolves when the
        exit has played. On rapid navigation the abort signal resolves it early,
        so the router pipeline drains cleanly. The handler of{" "}
        <code>useRouteEnter</code> plays the entry of each page that a
        navigation opens.
      </p>
    </div>
  );
}
