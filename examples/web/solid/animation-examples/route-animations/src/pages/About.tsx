import type { JSX } from "@solidjs/web";

export function About(): JSX.Element {
  return (
    <div data-route-root data-route-anim="fade">
      <h1>CSS-classes recipe vs View Transitions</h1>
      <p>
        This monorepo ships four first-class examples of route animations. This
        page compares two of them, and the decision tree below covers all four —
        pick by browser support, the kind of animation you need, and how much
        custom JS you're willing to write.
      </p>

      <h2>What the recipe gives you for free</h2>
      <ul>
        <li>
          <strong>Cross-browser</strong>: works in every browser that runs CSS
          animations. View Transitions silently degrades to no animation in
          older Firefox / Safari; this recipe does not.
        </li>
        <li>
          <strong>Sequential by default</strong>: the router blocks on the
          Promise returned from <code>subscribeLeave</code>, so the exit
          animation completes before the next page mounts. VT always gives you
          parallel crossfade.
        </li>
        <li>
          <strong>Per-route customisation</strong>: each page picks its own
          animation via <code>data-route-anim</code>. Different durations,
          different keyframes, no central knob to tune.
        </li>
        <li>
          <strong>No rendering suppression</strong>: VT freezes the document
          during playback (real DOM is unhittable, clicks land on the overlay).
          CSS animations leave the DOM live throughout.
        </li>
      </ul>

      <h2>What you give up vs View Transitions</h2>
      <ul>
        <li>
          <strong>Hero morph</strong>: VT pairs matching{" "}
          <code>view-transition-name</code> values and FLIPs them between the
          old and new snapshots automatically. The recipe approximates this by
          measuring <code>getBoundingClientRect()</code> on leave + applying an
          inverse-FLIP transform via the Web Animations API after the
          destination mounts. It works (see <em>Products</em> →{" "}
          <em>ProductDetail</em>) but pays ~110 lines of{" "}
          <code>useHeroMorph</code> for what VT does in two CSS rules.
        </li>
        <li>
          <strong>Persistent shell "free crossfade"</strong>: VT does a
          pixel-level crossfade between snapshots, so identical regions (e.g. a
          header that does not change) are visually static. With CSS recipes,
          everything inside the leaving root fades — there is no concept of
          "identical region stays static" because we never compare old and new
          DOM. To approximate persistence, you would have to mount the
          persistent content above the animation root, but cross-route shared
          content is then outside the leave-window entirely.
        </li>
        <li>
          <strong>Crossfade between routes</strong>: the recipe is sequential. A
          true crossfade (old fading out while new fades in, both visible
          mid-animation) needs both DOM trees mounted simultaneously, which
          would require coordinating with the framework adapter. VT gives this
          for free via DOM snapshots.
        </li>
      </ul>

      <h2>Decision tree</h2>
      <ul>
        <li>
          Need hero morph or persistent-shell crossfade in modern browsers? Use{" "}
          <code>view-transitions/</code>.
        </li>
        <li>
          Need Firefox 143- support, custom timing per route, full hero/list
          FLIP control with router-coordinated URL+UI sync, no rendering
          suppression? Use this recipe.
        </li>
        <li>
          Need simple entry/exit per page without cross-page coordination? Use{" "}
          <code>page-animations/</code>.
        </li>
        <li>
          Want one transition for every page from a small library (~4 KB), with
          router-coordinated semantics and no hero morph or list FLIP? Use{" "}
          <code>motion-animations/</code>.
        </li>
      </ul>

      <h2>The recipe internals</h2>
      <p>
        Three thin hooks own the app's animation behavior, each calling{" "}
        <code>useRouteExit</code> from <code>@real-router/solid</code> once with
        its own recipe:
      </p>
      <ul>
        <li>
          <code>usePageAnimator</code> (~50 LOC) — page-level fade/slide on
          cross-route nav. Adds <code>.leaving</code> to the active{" "}
          <code>[data-route-root]</code>, awaits its{" "}
          <code>getAnimations() + .finished</code> promises, strips the class.
        </li>
        <li>
          <code>useHeroMorph</code> (~110 LOC) — captures the source thumb rect
          on <code>useRouteExit</code>, plays an inverse-FLIP transform on the
          destination cover after commit (via <code>navigator.subscribe</code>)
          using the Web Animations API.
        </li>
        <li>
          <code>useListFlip</code> (~230 LOC) — same-route reorder + ghost
          exits. Captures rects + clones unmount-bound items, replays inverse
          translates on survivors, fades clones for removed items.
        </li>
      </ul>
      <p>
        <code>createDirectionTracker(router)</code> from{" "}
        <code>@real-router/solid</code> is wired in <code>main.tsx</code> before{" "}
        <code>router.usePlugin(browserPluginFactory())</code>; it writes{" "}
        <code>data-nav-direction="forward" | "back"</code> on{" "}
        <code>&lt;html&gt;</code> for direction-aware slide keyframes.
      </p>
      <p>
        Routing-side coordination — abort signal pre-check, same-route skip — is
        delegated entirely to the <code>useRouteExit</code> hook. The hooks
        themselves only own the DOM-side recipes (style flush, element-scoped{" "}
        <code>getAnimations()</code>, reduced-motion fast-path).
      </p>
      <p>
        <strong>Solid handler-reactivity:</strong> components run once at mount,
        so handler bodies are captured in closure. Cross-handler state (
        <code>useHeroMorph</code>'s <code>pendingHero</code>,{" "}
        <code>useListFlip</code>'s <code>pendingFlips</code>) lives as plain{" "}
        <code>let</code> variables in the hook body — equivalent role to React's{" "}
        <code>useRef</code>, simpler ergonomics.
      </p>
    </div>
  );
}
