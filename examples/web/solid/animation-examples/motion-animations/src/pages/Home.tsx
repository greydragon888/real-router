import type { JSX } from "@solidjs/web";

export function Home(): JSX.Element {
  return (
    <div>
      <h1>Motion Animations</h1>
      <p>
        Router-coordinated recipe with <code>animate()</code> from{" "}
        <a href="https://motion.dev">
          <code>motion/mini</code>
        </a>
        . One hook, <code>usePageTransition</code>, moves the{" "}
        <code>&lt;div&gt;</code> around the <code>RouteView</code> in{" "}
        <code>App.tsx</code>. It starts the exit in <code>useRouteExit</code>{" "}
        (from <code>@real-router/solid</code>) and returns a Promise that the
        router waits for; <code>useRouteEnter</code> starts the entry of the
        next page. URL and UI stay in lock-step, same semantics as the other
        three examples.
      </p>

      <h2>Scenarios to try</h2>
      <ol>
        <li>
          <strong>Cross-route fade + slide</strong>: click <em>About</em>. This
          page fades and slides out, and only then does the next one slide in:
          the router does not commit before the exit has ended.
        </li>
        <li>
          <strong>Skip on initial</strong>: reload this page — the heading is
          visible immediately. <code>useRouteEnter</code> does not fire for the
          page the app opens on.
        </li>
        <li>
          <strong>Skip same-route</strong>: click <em>Home</em> while on Home —
          the router rejects with <code>SAME_STATES</code>, and neither hook
          fires.
        </li>
        <li>
          <strong>Reduced motion</strong>: with{" "}
          <code>prefers-reduced-motion: reduce</code>, the hook leaves the slide
          out and keeps the fade.
        </li>
        <li>
          <strong>Abort safety (rapid clicks)</strong>: click sidebar links
          rapid-fire — each click calls off the navigation before it, whose{" "}
          <code>signal</code> aborts. The exit goes on from where the page is,
          and only the last page enters.
        </li>
      </ol>

      <h2>Differences from the React example</h2>
      <p>
        The React example of the same name uses the components of{" "}
        <code>motion/react</code>: <code>layoutId</code> morphs the thumbnail of
        a product into its cover, and <code>&lt;motion.li layout&gt;</code>{" "}
        moves the cards to their new places after a sort. This example animates
        the page and nothing inside it.
      </p>
      <p>
        For those scenarios in Solid, the hand-rolled WAAPI approach from{" "}
        <code>route-animations/</code> (<code>useHeroMorph</code>,{" "}
        <code>useListFlip</code>) is the cross-browser, library-free path.
      </p>

      <p>
        See <em>About</em> for the side-by-side comparison with all four
        approaches and when each is the right call.
      </p>
    </div>
  );
}
