// Where the packages outside core call the application's code, and what
// becomes of the value each call returns (#3117, class D of #3109). The census
// of core's calls (`app-code-call-census-2786.test.ts`) answers the same
// question inside core; the two share its machinery, the result walk among it,
// through `app-code-call-census/helpers.ts`.
//
// The set is what git tracks under `packages/*/src` (core's excluded) and
// `shared/`, symlinks left out, so a shared file counts once: under the package
// `SHARED_HOME` names, by that package's tsconfig. A tracked file there that is
// not of a type `CODE_EXTENSIONS` lists is of one `NOT_CODE` names. A place is
// found by two hands:
// - the type checker: a call whose callee's type is a callable position of what
//   the application hands the package — read from the types of its export map,
//   from the surfaces it hands back and from its augmentation of the
//   interfaces the application writes — or a call through a declaration a
//   value of the application travels through (`TRANSPORTS`), a dependency's
//   among them. Every other call resolves to the package's own code, to
//   core's, or to a dependency's, so a call through a declaration no ledger
//   names is red;
// - a token scan: a call whose callee's name is one `TOKEN_NAMES` lists, read
//   from the syntax alone. It is the only hand that reads a `.svelte`
//   component, whose script no program holds.
// The two hands differ by a pinned list.
//
// Every place carries a verdict in the vocabulary of core's census: what the
// result walk derives — `consumed`, `awaited`, `returned` — or an
// `unsupported` reason `RESULT_UNSUPPORTED` gives. A `consumed` or `awaited`
// verdict names the cell its rejection lands in, and every reason but a typed
// value has a predicate that it applies to the place (`APPLIES`). A typed value
// is the checker's own verdict, that the slot's type admits no thenable; under
// any other reason the walk reaches no holder. A held place is called through
// no signature that returns `void`, and a holder that knows a promise by its
// shape (`SHAPE_HOLDERS`) takes the adopter's value. A token sample holds the
// walk's reach: every `adoptThenable` call the syntax finds is one a walk
// reaches, or adopts a thenable the application hands over inside a value.
//
// ⚠ A call in a `.svelte` component's markup — `{@render children()}` — is out
// of reach of both hands: the token scan reads its scripts alone.
//
// ⚠ A value of the application handed on under a declaration `HOPS` takes for
// the package's own is out of reach of the type checker: the hop's prefix
// accounts for the call. The token scan sees it under a name `TOKEN_NAMES`
// lists, and the token sample sees its adoption; a call under another name
// whose result is dropped is held by nothing.
//
// ⚠ A slot a value reaches through a relay of `sources` is typed at the relay:
// `notifyIsolated` takes `() => unknown`, so a new surface that declares its
// listener `=> void` and hands it on passes the `void` check. The surfaces of
// today are pinned by `listener-thenable-3117.test.ts`.
//
// ⚠ A default of the same shape as the application's function —
// `options.serialize ?? JSON.stringify` — reduces the union to the default's
// type, and the call reads as the dependency's. An annotation keeps the
// application's type; the token scan finds the call without one.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readlinkSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  byText,
  callsThen,
  census,
  deriveKinds,
  deriveResults,
  endsOf,
  isAdopted,
  isCall,
  isHeld,
  KindWalker,
  languageService,
  ownerOf,
  PlaceCollector,
  relativeTo,
  signOf,
  walk,
} from "./app-code-call-census/helpers";
import { cellTitlesOf } from "./helpers";

import type { Kinds, Layout } from "./app-code-call-census/helpers";

const ROOT = path.resolve(__dirname, "../../../..");

/** The package whose program checks a shared directory, and collects it. */
const SHARED_HOME: Readonly<Record<string, string>> = {
  "browser-env": "browser-plugin",
  "dom-utils": "react",
  ssr: "ssr-data-plugin",
};

// ---------------------------------------------------------------------------
// The code
// ---------------------------------------------------------------------------

/** The extensions of a file the census reads; a `.svelte` one by its script. */
const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".svelte"]);

/** What else the roots hold, by extension, and why the census does not read it. */
const NOT_CODE: Readonly<Record<string, string>> = {
  ".json":
    "data, which calls nothing: `shared/package.json` is the workspace entry",
  ".md": "a document",
};

/** The files of `unread` whose type `NOT_CODE` does not name. */
const unnamed = (unread: readonly string[]): string[] =>
  unread.filter((file) => !Object.hasOwn(NOT_CODE, path.extname(file)));

interface Tracked {
  /** The code files, repo-relative. */
  readonly code: readonly string[];
  /** The other files under the roots, symlinks aside. */
  readonly unread: readonly string[];
  /** A package → the shared directories its symlinks point at. */
  readonly links: ReadonlyMap<string, readonly string[]>;
}

function tracked(): Tracked {
  const command = ["ls-files", "-s", "-z", "packages", "shared"];
  // The set is what is TRACKED, and asking the version control tool through
  // PATH is how the other tracked-file censuses here learn it.
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- see the two lines above
  const lines = execFileSync("git", command, { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((line) => line !== "");
  const code: string[] = [];
  const unread: string[] = [];
  const links = new Map<string, string[]>();

  for (const line of lines) {
    const file = line.slice(line.indexOf("\t") + 1);
    const package_ = /^packages\/([^/]+)\/src\//u.exec(file)?.[1];

    if (line.startsWith("120000 ")) {
      if (package_ !== undefined) {
        const link = path.join(ROOT, file);

        links.set(package_, [
          ...(links.get(package_) ?? []),
          relativeTo(
            ROOT,
            path.resolve(path.dirname(link), readlinkSync(link)),
          ),
        ]);
      }
    } else if (
      (package_ !== undefined && package_ !== "core") ||
      file.startsWith("shared/")
    ) {
      (CODE_EXTENSIONS.has(path.extname(file)) ? code : unread).push(file);
    }
  }

  return { code, unread, links };
}

/** The package a file is collected under. */
function homeOf(file: string): string {
  const shared = /^shared\/([^/]+)\//u.exec(file)?.[1];

  if (shared !== undefined) {
    const home = SHARED_HOME[shared];

    if (home === undefined) {
      throw new Error(`no home for shared/${shared}`);
    }

    return home;
  }

  return /^packages\/([^/]+)\//u.exec(file)?.[1] ?? "";
}

/** The modules of a package's export map, by the condition that names their source. */
function exportEntries(package_: string): string[] {
  const directory = path.join(ROOT, "packages", package_);
  const entries = new Set<string>();
  const visit = (value: unknown): void => {
    if (value === null || typeof value !== "object") {
      return;
    }

    for (const [key, inner] of Object.entries(value)) {
      if (key === "@real-router/internal-source" && typeof inner === "string") {
        entries.add(relativeTo(ROOT, path.join(directory, inner)));
      } else {
        visit(inner);
      }
    }
  };

  visit(
    (
      JSON.parse(
        readFileSync(path.join(directory, "package.json"), "utf8"),
      ) as { exports?: unknown }
    ).exports,
  );

  return [...entries];
}

/** A component's `<script>` blocks, the rest blanked so offsets hold. */
function svelteScript(text: string): string {
  let out = "";
  let last = 0;

  for (const match of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gu)) {
    const body = match[1] ?? "";
    const start = match.index + match[0].indexOf(">") + 1;

    out += text.slice(last, start).replaceAll(/[^\n]/gu, " ") + body;
    last = start + body.length;
  }

  return out + text.slice(last).replaceAll(/[^\n]/gu, " ");
}

// ---------------------------------------------------------------------------
// The ledgers
// ---------------------------------------------------------------------------

/** The objects a package hands back whose methods take the application's functions. */
const SURFACES: ReadonlyMap<string, readonly (readonly [string, string])[]> =
  new Map([
    [
      "sources",
      [
        ["RouterSource", "packages/sources/src/index.ts"],
        ["ActiveNameSelector", "packages/sources/src/index.ts"],
      ],
    ],
    ["rx", [["RxObservable", "packages/rx/src/index.ts"]]],
  ]);

/** The interfaces of core the application writes, which a package augments. */
const APPLICATION_INTERFACES = new Set([
  "NavigationOptions",
  "Route",
  "RouteConfigUpdate",
]);

const BROWSER_OPTION = "the `browser` option";

/** Declarations of a package a value of the application travels through. */
const TRANSPORTS = new Map<string, string>([
  [
    "@angular/core/types/_api-chunk.d.ts › OutputEmitterRef.emit()",
    "an output's subscribers: the `onError` output",
  ],
  ["@vue/runtime-core/dist/runtime-core.d.ts › Slot", "a component's slot"],
  [
    "packages/core/src/types/router.ts › LeaveFn",
    "the listener `guardLeaveListener` builds, which runs the exit handler",
  ],
  [
    "packages/core/src/types/router.ts › SubscribeFn",
    "a listener handed to the router's `subscribe`",
  ],
  [
    "packages/preload-plugin/src/plugin.ts › PreloadPlugin.#runPreload()",
    "the preload function, cast to admit any answer",
  ],
  [
    "packages/rx/src/RxObservable.ts › RxObservable.subscribe().teardown",
    "the teardown a subscribe function returns",
  ],
  [
    "packages/search-schema-plugin/src/plugin.ts › SearchSchemaPlugin.#onError",
    "the `onError` option",
  ],
  [
    "packages/solid/src/components/RouteView/components.tsx › createMarker().getChildren",
    "a match's children",
  ],
  [
    "packages/sources/src/internal/notifyIsolated.ts › notifyIsolated().listener",
    "a source's listener",
  ],
  [
    "packages/ssr-data-plugin/src/server.ts › safeSerializeError().serializeError",
    "the `serializeError` option",
  ],
  [
    "packages/vue/src/components/Link.ts › OnClickHandler",
    "the `onClick` prop",
  ],
  [
    "preact/src/dom.d.ts › EventHandler.bivarianceHack",
    "an event handler prop",
  ],
  [
    "packages/vue/src/components/RouteView/RouteView.ts › SlotChildren",
    "a match's slot",
  ],
  [
    "packages/vue/src/components/RouteView/RouteView.ts › wrapWithSuspense().fallbackContent",
    "the `fallback` slot",
  ],
  [
    "packages/vue/src/components/RouterErrorBoundary.ts › RouterErrorBoundary.props.fallback.type",
    "the `fallback` prop",
  ],
  [
    "packages/vue/src/components/RouterErrorBoundary.ts › RouterErrorBoundary.props.onError.type",
    "the `onError` prop",
  ],
  [
    "shared/browser-env/plugin-utils.ts › LocationSource.getLocation",
    BROWSER_OPTION,
  ],
  [
    "shared/browser-env/plugin-utils.ts › ReplaceStateBrowser.getHash",
    BROWSER_OPTION,
  ],
  [
    "shared/browser-env/plugin-utils.ts › ReplaceStateBrowser.replaceState",
    BROWSER_OPTION,
  ],
  [
    "shared/browser-env/url-context.ts › getDecodedHash().browser.getHash",
    BROWSER_OPTION,
  ],
  [
    "shared/dom-utils/route-announcer.ts › askText().getCustomText",
    "the `getAnnouncementText` option",
  ],
  [
    "shared/dom-utils/scroll-container.ts › NamesContainer.scrollContainer",
    "the `scrollContainer` option",
  ],
]);

const OWN = "the package's own";
const CORES = "core's";
const URL_PLUGINS = "a URL plugin's extension of the router";

/** Declarations whose values are a package's own, core's or another package's, by prefix. */
const HOPS = new Map<string, string>([
  ["packages/core/src/Router.ts › Router", CORES],
  ["packages/core/src/RouterError.ts", CORES],
  ["packages/core/src/api/types.ts › PluginApi", CORES],
  ["packages/core/src/types/api.ts › ContextNamespaceClaim", CORES],
  ["packages/core/src/types/api.ts › DiagnosticEventMap", CORES],
  ["packages/core/src/types/api.ts › InterceptableMethodMap", CORES],
  ["packages/core/src/types/api.ts › PathReading", CORES],
  ["packages/core/src/types/api.ts › PluginApi", CORES],
  ["packages/core/src/types/api.ts › RoutesApi", CORES],
  ["packages/core/src/types/base.ts › Unsubscribe", CORES],
  ["packages/core/src/types/router.ts › Plugin", "the package's own plugin"],
  ["packages/core/src/types/router.ts › Router", CORES],
  ["packages/core/src/types/router.ts › RouterLogger", CORES],
  [
    "packages/angular/src/components/NavigationAnnouncer.ts › NavigationAnnouncer.announcer",
    OWN,
  ],
  [
    "packages/angular/src/components/NavigationAnnouncer.ts › NavigationAnnouncer.ngOnInit().outside.subscribe.value.announce",
    OWN,
  ],
  ["packages/angular/src/internal", OWN],
  [
    "packages/angular/src/ssr/functions/provideClientRouter.ts › PathlessStart",
    URL_PLUGINS,
  ],
  [
    "packages/browser-plugin/src/factory.ts › createBrowserPlugin().urlClaim",
    CORES,
  ],
  ["packages/hash-plugin/src/plugin.ts", OWN],
  [
    "packages/lifecycle-plugin/src/factory.ts › createPlugin().runHook().signal",
    OWN,
  ],
  ["packages/lifecycle-plugin/src/factory.ts › readReturned().report", OWN],
  ["packages/logger-plugin/src/internal", OWN],
  ["packages/memory-plugin/src/plugin.ts", OWN],
  ["packages/navigation-plugin/src/navigate-handler.ts", OWN],
  ["packages/navigation-plugin/src/plugin.ts", OWN],
  ["packages/navigation-plugin/src/types.ts › NavigationSharedState", OWN],
  ["packages/persistent-params-plugin/src/plugin.ts", OWN],
  ["packages/preact/src/RouteReaders.tsx › Provider", "a provider of Preact"],
  ["packages/preact/src/RouteReaders.tsx › followRoute()", OWN],
  ["packages/preact/src/context.ts", OWN],
  ["packages/preact/src/hooks", OWN],
  ["packages/preact/src/useSyncExternalStore.ts", OWN],
  ["packages/preload-plugin/src/plugin.ts › UrlRouter.urlToPath", URL_PLUGINS],
  [
    "packages/preload-plugin/src/plugin.ts › PreloadPlugin.#removeChangesSubscription",
    CORES,
  ],
  [
    "packages/preload-plugin/src/plugin.ts › PreloadPlugin.#removeExtensions",
    CORES,
  ],
  ["packages/react/src/components/RouteView/Slot.tsx › ViewAnswers", OWN],
  ["packages/react/src/context.ts", OWN],
  ["packages/route-utils/src", OWN],
  [
    "packages/rx/src/RxObservable.ts › RxObservable.[Symbol.asyncIterator]()",
    OWN,
  ],
  ["packages/rx/src/events$.ts", CORES],
  ["packages/rx/src/operators/createOperator.ts", OWN],
  [
    "packages/search-schema-plugin/src/plugin.ts › SearchSchemaPlugin.#removeChangesSubscription",
    CORES,
  ],
  [
    "packages/search-schema-plugin/src/plugin.ts › SearchSchemaPlugin.#removeForwardStateInterceptor",
    CORES,
  ],
  [
    "packages/solid/src/RouterProvider.tsx › RouterProvider().shown.subscribe.value.announce",
    OWN,
  ],
  ["packages/solid/src/RouterProvider.tsx › createPageQueue()", OWN],
  ["packages/solid/src/RouterProvider.tsx › mountFeature()", OWN],
  ["packages/solid/src/context.ts", OWN],
  ["packages/solid/src/page.ts", OWN],
  ["packages/solid/src/createRouteSelector.ts › Reader", OWN],
  ["packages/solid/src/directives/link.tsx › activations.navigate", OWN],
  ["packages/solid/src/directives/link.tsx › settlers", OWN],
  ["packages/sources/src", OWN],
  ["packages/ssr-data-plugin/src/server.ts › bootstrapForwarder()", OWN],
  ["packages/ssr-data-plugin/src/server.ts › buildSettlePromises()", OWN],
  ["packages/ssr-data-plugin/src/server.ts › htmlForwarder()", OWN],
  ["packages/ssr-utils/src/adoption.ts", OWN],
  ["packages/ssr-utils/src/completeHydration.ts › Claim", CORES],
  ["packages/ssr-utils/src/completeHydration.ts › Completion", OWN],
  ["packages/ssr-utils/src/completeHydration.ts › UrlRouter", URL_PLUGINS],
  ["packages/ssr-utils/src/completeHydration.ts › complete().restore", OWN],
  [
    "packages/ssr-utils/src/completeHydration.ts › installCompletion().hold.release",
    URL_PLUGINS,
  ],
  [
    "packages/ssr-utils/src/completeHydration.ts › installCompletion().removeMember",
    CORES,
  ],
  [
    "packages/ssr-utils/src/completeHydration.ts › installCompletion().removers",
    CORES,
  ],
  [
    "packages/ssr-utils/src/completeHydration.ts › installCompletion().settling",
    OWN,
  ],
  [
    "packages/ssr-utils/src/completeHydration.ts › installCompletion().waiting",
    OWN,
  ],
  ["packages/ssr-utils/src/getStaticPaths.ts › pathForEntry()", CORES],
  ["packages/ssr-utils/src/hydrationScratchpad.ts", OWN],
  ["packages/svelte/src/attachments/link.ts › turns", OWN],
  [
    "packages/svelte/src/components/RouteView.helpers.ts › lookAgain().look",
    OWN,
  ],
  ["packages/svelte/src/page.svelte.ts", OWN],
  ["packages/validation-plugin/src", OWN],
  ["packages/vue/src/RouterProvider.ts", OWN],
  ["packages/vue/src/context.ts", OWN],
  ["packages/vue/src/directives/vLink.ts", OWN],
  ["packages/vue/src/setupRouteProvision.ts", OWN],
  ["packages/vue/src/useIsAwake.ts", OWN],
  ["shared/browser-env/address-hold.ts", OWN],
  ["shared/browser-env/held-writes.ts", OWN],
  ["shared/browser-env/history-position.ts", OWN],
  ["shared/browser-env/newer-navigations.ts", OWN],
  ["shared/browser-env/plugin-utils.ts › createReplaceHistoryState()", OWN],
  ["shared/browser-env/plugin-utils.ts › createStartInterceptor()", OWN],
  ["shared/browser-env/popstate-handler.ts", OWN],
  ["shared/browser-env/popstate-utils.ts", OWN],
  ["shared/browser-env/types.ts › SharedFactoryState", OWN],
  ["shared/browser-env/validation.ts", OWN],
  ["shared/dom-utils/direction-tracker.ts › BuildUrl", URL_PLUGINS],
  ["shared/dom-utils/link-utils.ts › BuildUrlFn", URL_PLUGINS],
  [
    "shared/dom-utils/page-load.ts › completeHydration()",
    "the step `hydrateRouter` puts on the router",
  ],
  ["shared/dom-utils/route-announcer.ts › createRouteAnnouncer()", OWN],
  ["shared/dom-utils/route-announcer.ts › watchEdits()", OWN],
  ["shared/dom-utils/route-announcer.ts › watchHeadings()", OWN],
  ["shared/dom-utils/scroll-restore.ts › createScrollRestoration()", OWN],
  [
    "shared/dom-utils/scroll-restore.ts › locationOf().getLocation",
    URL_PLUGINS,
  ],
  ["shared/dom-utils/scroll-spy.ts", OWN],
  ["shared/dom-utils/view-transitions.ts", OWN],
  ["shared/ssr/createSsrLoaderPlugin.ts › channelAgrees()", OWN],
]);

const NAVIGATIONS = "a navigation's promise, core's";
const ADOPTED = "the promise `adoptThenable` built";
const INTRINSIC = "an intrinsic, which runs no code of the application's";
const PLATFORMS = "the platform's promise";
const ITS_OWN = "a promise the package built";

/** Protocol calls on values a package owns. */
const OWN_PROTOCOL = new Map<string, string>([
  [
    "packages/angular/src/directives/RealLink.ts › onClick › then:catch",
    NAVIGATIONS,
  ],
  [
    "packages/angular/src/internal/pages.ts › createPages › then:Promise.resolve",
    ITS_OWN,
  ],
  ["packages/angular/src/internal/pages.ts › createPages › then:then", ITS_OWN],
  [
    "packages/lifecycle-plugin/src/factory.ts › compileHook › then:catch",
    ADOPTED,
  ],
  [
    "packages/lifecycle-plugin/src/factory.ts › readReturned › then:catch",
    ADOPTED,
  ],
  ["packages/memory-plugin/src/plugin.ts › #go › then:catch", NAVIGATIONS],
  [
    "packages/navigation-plugin/src/navigate-handler.ts › handler › then:finally",
    NAVIGATIONS,
  ],
  [
    "packages/navigation-plugin/src/navigation-browser.ts › traverseTo › then:then",
    PLATFORMS,
  ],
  [
    "packages/preact/src/mendSuspense.ts › mendSuspense › then:call",
    "the method of Preact's `<Suspense>` that takes a component that waits",
  ],
  [
    "packages/preact/src/components/Link.tsx › handleClick › then:catch",
    NAVIGATIONS,
  ],
  [
    "packages/preload-plugin/src/plugin.ts › #resolvePreload › then:catch",
    ADOPTED,
  ],
  ["packages/preload-plugin/src/plugin.ts › #runPreload › then:catch", ADOPTED],
  [
    "packages/react/src/components/InkLink.tsx › InkLinkImpl › then:catch",
    ADOPTED,
  ],
  [
    "packages/react/src/components/Link.tsx › handleClick › then:catch",
    NAVIGATIONS,
  ],
  [
    "packages/rsc-server-plugin/src/actionFactory.ts › classifyRscActionResult › then:catch",
    ADOPTED,
  ],
  [
    "packages/search-schema-plugin/src/plugin.ts › #runSchema › then:catch",
    ADOPTED,
  ],
  [
    "packages/search-schema-plugin/src/plugin.ts › #validateSingleRouteDefaultSearch › then:catch",
    ADOPTED,
  ],
  [
    "packages/solid/src/components/Link.tsx › handleClick › then:catch",
    NAVIGATIONS,
  ],
  ["packages/solid/src/directives/link.tsx › link › then:catch", NAVIGATIONS],
  ["packages/solid/src/page.ts › ownExit › then:Promise.race", ITS_OWN],
  ["packages/solid/src/page.ts › ownExit › then:Promise.resolve", ITS_OWN],
  ["packages/solid/src/page.ts › ownExit › then:then", ITS_OWN],
  ["packages/sources/src/canonicalJson.ts › spellDate › then:call", INTRINSIC],
  [
    "packages/sources/src/internal/notifyIsolated.ts › notifyIsolated › then:catch",
    ADOPTED,
  ],
  [
    "packages/ssr-data-plugin/src/server.ts › buildSettlePromises › then:then",
    ITS_OWN,
  ],
  [
    "packages/ssr-data-plugin/src/server.ts › start › then:Promise.allSettled",
    ITS_OWN,
  ],
  [
    "packages/ssr-utils/src/completeHydration.ts › completeHydration › then:Promise.resolve",
    ITS_OWN,
  ],
  [
    "packages/ssr-utils/src/completeHydration.ts › completeHydration › then:catch",
    ITS_OWN,
  ],
  [
    "packages/ssr-utils/src/completeHydration.ts › completeHydration › then:then",
    ITS_OWN,
  ],
  [
    "packages/ssr-utils/src/createRequestScope.ts › dispose › then:Promise.resolve",
    ITS_OWN,
  ],
  ["packages/ssr-utils/src/errors.ts › isInstance › then:call", INTRINSIC],
  ["packages/ssr-utils/src/errors.ts › withTimeout › then:finally", ITS_OWN],
  [
    "packages/svelte/src/attachments/link.ts › navigate › then:catch",
    NAVIGATIONS,
  ],
  ["packages/svelte/src/attachments/link.ts › prevent › then:call", INTRINSIC],
  [
    "packages/svelte/src/attachments/link.ts › preventDefault › then:call",
    INTRINSIC,
  ],
  [
    "packages/svelte/src/attachments/link.ts › stopImmediatePropagation › then:call",
    INTRINSIC,
  ],
  [
    "packages/svelte/src/attachments/link.ts › stopPropagation › then:call",
    INTRINSIC,
  ],
  ["packages/svelte/src/page.svelte.ts › ownExit › then:Promise.race", ITS_OWN],
  [
    "packages/svelte/src/page.svelte.ts › ownExit › then:Promise.resolve",
    ITS_OWN,
  ],
  ["packages/svelte/src/page.svelte.ts › ownExit › then:then", ITS_OWN],
  [
    "packages/validation-plugin/src/type-guards/guards/params.ts › visitContainer › then:call",
    INTRINSIC,
  ],
  [
    "packages/vue/src/components/Link.ts › handleClick › then:catch",
    NAVIGATIONS,
  ],
  [
    "packages/vue/src/components/Link.ts › invokeUserOnClick › then:catch",
    ADOPTED,
  ],
  ["packages/vue/src/directives/vLink.ts › navigate › then:catch", NAVIGATIONS],
  ["shared/browser-env/state-guard.ts › visitContainer › then:call", INTRINSIC],
  [
    "shared/dom-utils/scroll-spy.ts › createScrollSpy › then:catch",
    NAVIGATIONS,
  ],
  [
    "shared/dom-utils/scroll-spy.ts › createScrollSpy › then:finally",
    NAVIGATIONS,
  ],
  [
    "shared/ssr/createSsrLoaderPlugin.ts › assertLoaderAnswer › then:catch",
    ADOPTED,
  ],
  ["shared/ssr/defer.ts › defer › then:catch", ADOPTED],
  [
    "shared/ssr/deferRegistryClient.ts › ensureRegistryPromise › then:catch",
    ITS_OWN,
  ],
]);

/** The calls that hold what a function handed to them returns. */
const HOLDERS = new Map<string, string>([
  // `injectHook` hands what a lifecycle hook returns to
  // `callWithAsyncErrorHandling`: `onMounted` is a `CreateHook`, and
  // `onActivated`'s keep-alive wrapper returns the hook's value.
  [
    "@vue/runtime-core/dist/runtime-core.d.ts › CreateHook#0",
    "consumed:CreateHook",
  ],
  [
    "@vue/runtime-core/dist/runtime-core.d.ts › onActivated()#0",
    "consumed:onActivated",
  ],
  ["@vue/runtime-core/dist/runtime-core.d.ts › watch()#1", "consumed:watch"],
  // The emitter routes a listener's rejection to `onListenerError`.
  ["packages/core/src/Router.ts › Router.subscribe()#0", "consumed:subscribe"],
  [
    "packages/core/src/Router.ts › Router.subscribeLeave()#0",
    "consumed:subscribeLeave",
  ],
  [
    "packages/core/src/types/router.ts › Router.subscribeLeave#0",
    "consumed:subscribeLeave",
  ],
  // The start seam's is the only interceptor result that is a promise.
  [
    "packages/core/src/types/api.ts › PluginApi.addInterceptor#1",
    "consumed:addInterceptor",
  ],
]);

/** The calls that give what a function handed to them returns. */
const RUNNERS: ReadonlySet<string> = new Set([
  "@angular/core/types/core.d.ts › untracked()#0",
  "@solidjs/signals/dist/types/core/core.d.ts › runWithOwner()#1",
  "@solidjs/signals/dist/types/core/core.d.ts › untrack()#0",
  "packages/vue/src/untracked.ts › untracked()#0",
  "svelte/types/index.d.ts › untrack()#0",
  "typescript/lib/lib.es5.d.ts › Promise.then#0",
]);

/** A holder's verdict → the cell that holds what it holds. */
const HOLDER_CELLS = new Map<string, string>([
  [
    "consumed:CreateHook",
    "packages/vue/tests/functional/handler-error-channel.test.ts › useRouteEnter on a mount in the patch that wakes its kept-alive branch reaches app.config.errorHandler as a mounted hook",
  ],
  [
    "consumed:onActivated",
    "packages/vue/tests/functional/handler-error-channel.test.ts › useRouteEnter on a mount that waited for local state to wake its kept-alive branch reaches app.config.errorHandler as an activated hook",
  ],
  [
    "consumed:addInterceptor",
    "packages/core/tests/functional/routerLifecycle/start/error-handling.test.ts › recovers FSM after async-rejecting start interceptor — subsequent start() succeeds",
  ],
  [
    "consumed:watch",
    "packages/vue/tests/functional/handler-error-channel.test.ts › covers every place with every failure, each failure of its own shape",
  ],
  [
    "consumed:subscribe",
    "packages/core/tests/functional/observable/observable.test.ts › should isolate an async listener's rejection instead of leaking it (#944)",
  ],
  [
    "consumed:subscribeLeave",
    "packages/core/tests/functional/navigation/navigate/async-leave-listeners.test.ts › async rejection → TRANSITION_ERROR (no guards)",
  ],
]);

/**
 * The holders that take a value for a promise by its shape: Vue's `isPromise`
 * asks for a `then` and a `catch`, so it passes over a thenable without one.
 */
const SHAPE_HOLDERS = new Set([
  "consumed:CreateHook",
  "consumed:onActivated",
  "consumed:watch",
]);

const PLATFORM_STANDARD = "unsupported:platform-standard";
const RENDER_PROP = "unsupported:render-prop";
const TYPED_VALUE = "unsupported:typed-value";
const CUSTOM_BROWSER = "unsupported:custom-browser";
const RX_STANDARD = "unsupported:rx-standard";
const THEN_RETURN = "unsupported:then-return";

const RESULTS = new Map<string, string>([
  [
    "packages/angular/src/components/RouterErrorBoundary.ts › constructor › call:OutputEmitterRef.emit()",
    PLATFORM_STANDARD,
  ],
  [
    "packages/preact/src/components/Link.tsx › handleClick › call:EventHandler.bivarianceHack",
    PLATFORM_STANDARD,
  ],
  [
    "packages/ssr-utils/src/serializeState.ts › serializeState › call:Serialize",
    TYPED_VALUE,
  ],
  ["packages/vue/src/RouterProvider.ts › setup › call:Slot", TYPED_VALUE],
  ["packages/vue/src/components/Await.ts › setup › call:Slot", TYPED_VALUE],
  [
    "packages/vue/src/components/ClientOnly.ts › setup › call:Slot",
    TYPED_VALUE,
  ],
  [
    "packages/vue/src/components/HttpStatusProvider.ts › setup › call:Slot",
    TYPED_VALUE,
  ],
  ["packages/vue/src/components/Link.ts › setup › call:Slot", TYPED_VALUE],
  [
    "packages/vue/src/components/RouteView/RouteView.ts › setup › call:Slot",
    TYPED_VALUE,
  ],
  [
    "packages/vue/src/components/RouterErrorBoundary.ts › setup › call:Slot",
    TYPED_VALUE,
  ],
  [
    "packages/vue/src/components/ServerOnly.ts › setup › call:Slot",
    TYPED_VALUE,
  ],
  [
    "packages/vue/src/components/Streamed.ts › default › call:Slot",
    TYPED_VALUE,
  ],
  [
    "packages/vue/src/components/Streamed.ts › fallback › call:Slot",
    TYPED_VALUE,
  ],
  [
    "packages/angular/src/functions/injectRouteEnter.ts › injectRouteEnter › call:RouteEnterHandler",
    PLATFORM_STANDARD,
  ],
  [
    "packages/angular/src/functions/injectRouteExit.ts › injectRouteExit › call:LeaveFn",
    "consumed:subscribeLeave",
  ],
  [
    "packages/angular/src/ssr/functions/injectDeferred.ts › injectDeferred › then:then",
    THEN_RETURN,
  ],
  [
    "packages/angular/src/ssr/functions/startServerRouter.ts › serverRouterConfig › call:ServerRouterSetup.deps",
    TYPED_VALUE,
  ],
  [
    "packages/browser-plugin/src/factory.ts › getLocation › call:Browser.getLocation",
    TYPED_VALUE,
  ],
  [
    "packages/browser-plugin/src/factory.ts › onStart › call:HistoryBrowser.addHashChangeListener",
    TYPED_VALUE,
  ],
  [
    "packages/browser-plugin/src/factory.ts › onTransitionSuccess › call:HistoryBrowser.replaceEntryState",
    CUSTOM_BROWSER,
  ],
  [
    "packages/hash-plugin/src/plugin.ts › getLocation › call:Browser.getLocation",
    TYPED_VALUE,
  ],
  [
    "packages/hash-plugin/src/plugin.ts › onTransitionSuccess › call:HistoryBrowser.replaceEntryState",
    CUSTOM_BROWSER,
  ],
  [
    "packages/lifecycle-plugin/src/factory.ts › compileHook › call:LifecycleHookFactory",
    "consumed:compileHook",
  ],
  [
    "packages/lifecycle-plugin/src/factory.ts › runHook › call:LifecycleHook",
    "consumed:readReturned",
  ],
  [
    "packages/navigation-plugin/src/history-extensions.ts › canGoBackTo › call:NavigationBrowser.entries",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/history-extensions.ts › canGoForward › call:NavigationBrowser.entries",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/history-extensions.ts › getRouteVisitCount › call:NavigationBrowser.entries",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/history-extensions.ts › getVisitedRoutes › call:NavigationBrowser.entries",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/history-extensions.ts › hasVisited › call:NavigationBrowser.entries",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/history-extensions.ts › peekAt › call:NavigationBrowser.entries",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/navigate-handler.ts › originOf › call:NavigationBrowser.entries",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/navigate-handler.ts › returnToOrigin › call:NavigationBrowser.traverseTo",
    CUSTOM_BROWSER,
  ],
  [
    "packages/navigation-plugin/src/navigate-handler.ts › syncUrlToRouterState › call:NavigationBrowser.navigate",
    CUSTOM_BROWSER,
  ],
  [
    "packages/navigation-plugin/src/navigation-browser.ts › replaceState › call:NavigationBrowser.navigate",
    CUSTOM_BROWSER,
  ],
  [
    "packages/navigation-plugin/src/plugin.ts › #takesActivation › call:NavigationBrowser.getLocation",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/plugin.ts › constructor › call:NavigationBrowser.getActivationType",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/plugin.ts › getLocation › call:NavigationBrowser.getLocation",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/plugin.ts › onStart › call:NavigationBrowser.addNavigateListener",
    TYPED_VALUE,
  ],
  [
    "packages/navigation-plugin/src/plugin.ts › onTransitionSuccess › call:NavigationBrowser.navigate",
    CUSTOM_BROWSER,
  ],
  [
    "packages/navigation-plugin/src/plugin.ts › onTransitionSuccess › call:NavigationBrowser.traverseTo",
    CUSTOM_BROWSER,
  ],
  [
    "packages/navigation-plugin/src/plugin.ts › onTransitionSuccess › call:NavigationBrowser.updateCurrentEntry",
    CUSTOM_BROWSER,
  ],
  [
    "packages/navigation-plugin/src/plugin.ts › traverseToLast › call:NavigationBrowser.entries",
    TYPED_VALUE,
  ],
  [
    "packages/preact/src/components/Await.tsx › Await › call:AwaitProps.children",
    "returned:Await",
  ],
  [
    "packages/preact/src/components/RouterErrorBoundary.tsx › RouterErrorBoundary › call:RouterErrorBoundaryProps.fallback",
    RENDER_PROP,
  ],
  [
    "packages/preact/src/components/RouterErrorBoundary.tsx › RouterErrorBoundary › call:RouterErrorBoundaryProps.onError",
    PLATFORM_STANDARD,
  ],
  [
    "packages/preact/src/hooks/useRouteEnter.tsx › useRouteEnter › call:RouteEnterHandler",
    PLATFORM_STANDARD,
  ],
  [
    "packages/preact/src/hooks/useRouteExit.tsx › useRouteExit › call:RouteExitHandler",
    "consumed:subscribeLeave",
  ],
  [
    "packages/preload-plugin/src/plugin.ts › #resolvePreload › call:PreloadFnFactory",
    "consumed:#resolvePreload",
  ],
  [
    "packages/preload-plugin/src/plugin.ts › #runPreload › call:PreloadPlugin.#runPreload()",
    "consumed:#runPreload",
  ],
  [
    "packages/react/src/components/Await.tsx › Await › call:AwaitProps.children",
    "returned:Await",
  ],
  [
    "packages/react/src/components/InkLink.tsx › InkLinkImpl › call:InkLinkProps.onSelect",
    "consumed:InkLinkImpl",
  ],
  [
    "packages/react/src/components/Link.tsx › handleClick › call:EventHandler.bivarianceHack",
    PLATFORM_STANDARD,
  ],
  [
    "packages/react/src/components/RouterErrorBoundary.tsx › RouterErrorBoundary › call:RouterErrorBoundaryProps.fallback",
    RENDER_PROP,
  ],
  [
    "packages/react/src/components/RouterErrorBoundary.tsx › RouterErrorBoundary › call:RouterErrorBoundaryProps.onError",
    PLATFORM_STANDARD,
  ],
  [
    "packages/react/src/hooks/useRouteEnter.tsx › useRouteEnter › call:RouteEnterHandler",
    PLATFORM_STANDARD,
  ],
  [
    "packages/react/src/hooks/useRouteExit.tsx › useRouteExit › call:LeaveFn",
    "consumed:subscribeLeave",
  ],
  [
    "packages/react/src/hooks/useRouteExit.tsx › useRouteExit › call:RouteExitHandler",
    "consumed:subscribeLeave",
  ],
  [
    "packages/rsc-server-plugin/src/actionFactory.ts › rscActionPluginFactory › call:rscActionPluginFactory().getResult",
    "consumed:classifyRscActionResult",
  ],
  [
    "packages/rx/src/RxObservable.ts › [Symbol.asyncIterator] › call:Subscription.unsubscribe",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/RxObservable.ts › finalize › call:RxObservable.subscribe().teardown",
    RX_STANDARD,
  ],
  ["packages/rx/src/RxObservable.ts › pipe › call:Operator", TYPED_VALUE],
  [
    "packages/rx/src/RxObservable.ts › safeComplete › call:Observer.complete",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/RxObservable.ts › safeError › call:Observer.error",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/RxObservable.ts › safeNext › call:Observer.next",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/RxObservable.ts › subscribe › call:SubscribeFn",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/RxObservable.ts › subscribe › call:Subscription.unsubscribe",
    RX_STANDARD,
  ],
  ["packages/rx/src/events$.ts › events$ › call:Observer.next", RX_STANDARD],
  [
    "packages/rx/src/operators/createOperator.ts › complete › call:Observer.complete",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/createOperator.ts › createOperator › call:Subscription.unsubscribe",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/createOperator.ts › error › call:Observer.error",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/debounceTime.ts › complete › call:Observer.complete",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/debounceTime.ts › complete › call:Observer.next",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/debounceTime.ts › debounceTime › call:Subscription.unsubscribe",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/debounceTime.ts › error › call:Observer.error",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/debounceTime.ts › next › call:Observer.next",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/distinctUntilChanged.ts › complete › call:Observer.complete",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/distinctUntilChanged.ts › distinctUntilChanged › call:Subscription.unsubscribe",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/distinctUntilChanged.ts › error › call:Observer.error",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/distinctUntilChanged.ts › next › call:Observer.error",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/distinctUntilChanged.ts › next › call:Observer.next",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/distinctUntilChanged.ts › next › call:distinctUntilChanged().comparator",
    TYPED_VALUE,
  ],
  [
    "packages/rx/src/operators/filter.ts › filter › call:Observer.error",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/filter.ts › filter › call:Observer.next",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/filter.ts › filter › call:filter().predicate",
    TYPED_VALUE,
  ],
  ["packages/rx/src/operators/map.ts › map › call:Observer.error", RX_STANDARD],
  ["packages/rx/src/operators/map.ts › map › call:Observer.next", RX_STANDARD],
  [
    "packages/rx/src/operators/map.ts › map › call:map().project",
    "returned:value",
  ],
  [
    "packages/rx/src/operators/takeUntil.ts › complete › call:Observer.complete",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/takeUntil.ts › complete › call:Subscription.unsubscribe",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/takeUntil.ts › error › call:Observer.error",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/takeUntil.ts › error › call:Subscription.unsubscribe",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/takeUntil.ts › next › call:Observer.next",
    RX_STANDARD,
  ],
  [
    "packages/rx/src/operators/takeUntil.ts › takeUntil › call:Subscription.unsubscribe",
    RX_STANDARD,
  ],
  ["packages/rx/src/state$.ts › state$ › call:Observer.next", RX_STANDARD],
  [
    'packages/search-schema-plugin/src/plugin.ts › #runSchema › call:StandardSchemaV1."~standard".validate',
    "consumed:#runSchema",
  ],
  [
    'packages/search-schema-plugin/src/plugin.ts › #validateSingleRouteDefaultSearch › call:StandardSchemaV1."~standard".validate',
    "consumed:#validateSingleRouteDefaultSearch",
  ],
  [
    "packages/search-schema-plugin/src/plugin.ts › #validateState › call:SearchSchemaPlugin.#onError",
    TYPED_VALUE,
  ],
  [
    "packages/solid/src/components/Await.tsx › Await › call:AwaitProps.children",
    "returned:Await",
  ],
  [
    "packages/solid/src/components/Link.tsx › handleClick › call:LinkCommonProps.onClick",
    PLATFORM_STANDARD,
  ],
  [
    "packages/solid/src/components/RouteView/RouteView.tsx › ownExit › call:RouteExitHandler",
    "consumed:subscribeLeave",
  ],
  [
    "packages/solid/src/components/RouteView/components.tsx › children › call:createMarker().getChildren",
    RENDER_PROP,
  ],
  [
    "packages/solid/src/components/RouterErrorBoundary.tsx › RouterErrorBoundary › call:RouterErrorBoundaryProps.fallback",
    RENDER_PROP,
  ],
  [
    "packages/solid/src/components/RouterErrorBoundary.tsx › RouterErrorBoundary › call:RouterErrorBoundaryProps.onError",
    PLATFORM_STANDARD,
  ],
  [
    "packages/solid/src/directives/link.tsx › handleClick › then:apply",
    PLATFORM_STANDARD,
  ],
  [
    "packages/solid/src/hooks/useRouteEnter.tsx › useRouteEnter › call:RouteEnterHandler",
    PLATFORM_STANDARD,
  ],
  [
    "packages/solid/src/hooks/useRouteExit.tsx › useRouteExit › call:LeaveFn",
    "consumed:subscribeLeave",
  ],
  [
    "packages/solid/src/page.ts › ownExit › call:RouteExitHandler",
    "consumed:subscribeLeave",
  ],
  [
    "packages/sources/src/createRouteExitGate.ts › createRouteExitGate › call:ExitPage.keeps",
    TYPED_VALUE,
  ],
  [
    "packages/sources/src/createRouteExitGate.ts › createRouteExitGate › call:ExitPage.shown",
    TYPED_VALUE,
  ],
  [
    "packages/sources/src/createRouteExitGate.ts › createRouteExitGate › call:LeaveHandler",
    "returned:createRouteExitGate",
  ],
  [
    "packages/sources/src/createRouteExitGate.ts › createRouteExitGate › then:Promise.race",
    "returned:createRouteExitGate",
  ],
  [
    "packages/sources/src/guardLeaveListener.ts › guardLeaveListener › call:LeaveHandler",
    "returned:createRouteExitGate",
  ],
  [
    "packages/sources/src/internal/notifyIsolated.ts › notifyIsolated › call:notifyIsolated().listener",
    "consumed:notifyIsolated",
  ],
  [
    "packages/ssr-data-plugin/src/server.ts › safeSerializeError › call:safeSerializeError().serializeError",
    TYPED_VALUE,
  ],
  [
    "packages/ssr-data-plugin/src/server.ts › settleValue › call:Serializer",
    TYPED_VALUE,
  ],
  [
    "packages/ssr-utils/src/errors.ts › withTimeout › call:withTimeout().loader",
    "returned:withTimeout",
  ],
  [
    "packages/ssr-utils/src/errors.ts › withTimeout › then:Promise.race",
    "returned:withTimeout",
  ],
  [
    "packages/ssr-utils/src/getStaticPaths.ts › getStaticPaths › call:StaticPathEntries",
    "awaited:getStaticPaths",
  ],
  [
    "packages/ssr-utils/src/hydrateRouter.ts › hydrate › call:Deserialize",
    "awaited:hydrate",
  ],
  [
    "packages/svelte/src/composables/useRouteEnter.svelte.ts › useRouteEnter › call:RouteEnterHandler",
    PLATFORM_STANDARD,
  ],
  [
    "packages/svelte/src/composables/useRouteExit.svelte.ts › useRouteExit › call:LeaveFn",
    "consumed:subscribeLeave",
  ],
  [
    "packages/svelte/src/page.svelte.ts › ownExit › call:RouteExitHandler",
    "consumed:subscribeLeave",
  ],
  [
    "packages/vue/src/components/Link.ts › invokeUserOnClick › call:OnClickHandler",
    "consumed:invokeUserOnClick",
  ],
  [
    "packages/vue/src/components/RouteView/RouteView.ts › getSlotContent › call:SlotChildren",
    TYPED_VALUE,
  ],
  [
    "packages/vue/src/components/RouteView/RouteView.ts › wrapWithSuspense › call:wrapWithSuspense().fallbackContent",
    TYPED_VALUE,
  ],
  [
    "packages/vue/src/components/RouterErrorBoundary.ts › setup › call:RouterErrorBoundary.props.fallback.type",
    TYPED_VALUE,
  ],
  [
    "packages/vue/src/components/RouterErrorBoundary.ts › setup › call:RouterErrorBoundary.props.onError.type",
    "consumed:watch",
  ],
  [
    "packages/vue/src/composables/useRouteEnter.ts › enter › call:RouteEnterHandler",
    "consumed:CreateHook | consumed:onActivated | consumed:watch",
  ],
  [
    "packages/vue/src/composables/useRouteExit.ts › useRouteExit › call:LeaveFn",
    "consumed:subscribeLeave",
  ],
  [
    "shared/browser-env/history-position.ts › addHashChangeListener › call:HistoryBrowser.addHashChangeListener",
    TYPED_VALUE,
  ],
  [
    "shared/browser-env/history-position.ts › addPopstateListener › call:HistoryBrowser.addPopstateListener",
    TYPED_VALUE,
  ],
  [
    "shared/browser-env/history-position.ts › getHash › call:HistoryBrowser.getHash",
    TYPED_VALUE,
  ],
  [
    "shared/browser-env/history-position.ts › getLocation › call:Browser.getLocation",
    TYPED_VALUE,
  ],
  [
    "shared/browser-env/history-position.ts › getState › call:HistoryBrowser.getState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/history-position.ts › go › call:HistoryBrowser.go",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/history-position.ts › pushState › call:HistoryBrowser.getState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/history-position.ts › pushState › call:HistoryBrowser.pushState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/history-position.ts › replaceEntryState › call:HistoryBrowser.replaceEntryState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/history-position.ts › replaceStamped › call:HistoryBrowser.getState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/history-position.ts › replaceState › call:HistoryBrowser.replaceState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/plugin-utils.ts › createReplaceHistoryState › call:ReplaceStateBrowser.getHash",
    TYPED_VALUE,
  ],
  [
    "shared/browser-env/plugin-utils.ts › createReplaceHistoryState › call:ReplaceStateBrowser.replaceState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/plugin-utils.ts › createStartInterceptor › call:LocationSource.getLocation",
    TYPED_VALUE,
  ],
  [
    "shared/browser-env/popstate-handler.ts › belongsToReturn › call:HistoryBrowser.getState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-handler.ts › handler › call:Browser.getLocation",
    TYPED_VALUE,
  ],
  [
    "shared/browser-env/popstate-handler.ts › onPopState › call:HistoryBrowser.getState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-handler.ts › onStart › call:HistoryBrowser.addHashChangeListener",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-handler.ts › onStart › call:HistoryBrowser.addPopstateListener",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-handler.ts › returnOrRollback › call:HistoryBrowser.getState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-handler.ts › returnOrRollback › call:HistoryBrowser.go",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-utils.ts › canSkipPopstateHistoryWrite › call:HistoryBrowser.getState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-utils.ts › createUpdateBrowserState › call:HistoryBrowser.pushState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-utils.ts › createUpdateBrowserState › call:HistoryBrowser.replaceState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-utils.ts › updateBrowserState › call:HistoryBrowser.pushState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/popstate-utils.ts › updateBrowserState › call:HistoryBrowser.replaceState",
    CUSTOM_BROWSER,
  ],
  [
    "shared/browser-env/url-context.ts › getDecodedHash › call:getDecodedHash().browser.getHash",
    TYPED_VALUE,
  ],
  [
    "shared/dom-utils/page-load.ts › subscribeToNavigations › call:SubscribeFn",
    "consumed:subscribe",
  ],
  [
    "shared/dom-utils/page-load.ts › value › call:LeaveFn",
    "consumed:subscribeLeave",
  ],
  [
    "shared/dom-utils/route-announcer.ts › askText › call:askText().getCustomText",
    TYPED_VALUE,
  ],
  [
    "shared/dom-utils/scroll-container.ts › resolveContainer › call:NamesContainer.scrollContainer",
    TYPED_VALUE,
  ],
  [
    "shared/ssr/createSsrLoaderPlugin.ts › compile › call:SsrLoaderFnFactory",
    "consumed:assertLoaderAnswer",
  ],
  [
    "shared/ssr/createSsrLoaderPlugin.ts › createSsrLoaderPlugin › call:SsrLoaderFn",
    "awaited:createSsrLoaderPlugin",
  ],
  [
    "shared/ssr/createSsrLoaderPlugin.ts › resolveMode › call:SsrModeResolver",
    TYPED_VALUE,
  ],
]);

const RESULT_UNSUPPORTED = new Map<string, string>([
  [
    PLATFORM_STANDARD,
    "react, preact, solid, svelte and angular call a handler prop, an enter hook or an error callback for its effect and drop what it returns, as their framework does (decision 2 of 2026-12-07 in #3109)",
  ],
  [
    RENDER_PROP,
    "react, preact and solid render what a render prop or the children of a match give, and a thenable there is the framework's to render",
  ],
  [
    TYPED_VALUE,
    "the slot's type admits no thenable, so an async function there does not type-check",
  ],
  [
    CUSTOM_BROWSER,
    "the `browser` option stands in for the platform's History or Navigation API in tests and non-browser hosts, and its members are the platform's synchronous ones",
  ],
  [
    RX_STANDARD,
    "the Observable standard drops what an observer's callback, a teardown and an unsubscribe return",
  ],
  [
    THEN_RETURN,
    "a `then` call on the application's thenable hands it both handlers, and the promise the call returns is the chain's own",
  ],
]);

/** The adapters whose handlers follow their framework, for the reason `PLATFORM_STANDARD` gives. */
const ADAPTERS = ["angular", "preact", "react", "solid", "svelte"];

/** The `browser` option's types, what `Browser` extends, and the views of it the shared code takes. */
const BROWSER_TYPES = new Set([
  "Browser",
  "HistoryBrowser",
  "LocationSource",
  "NavigationBrowser",
  "ReplaceStateBrowser",
]);

const inPackages = (key: string, packages: readonly string[]): boolean =>
  packages.some((name) => key.startsWith(`packages/${name}/`));

/**
 * The files of `files` that import `ink`, read when the census collects:
 * decision 2 makes `<InkLink>` a place of the class.
 */
function inkModules(files: readonly string[]): Set<string> {
  return new Set(
    files.filter((file) => {
      const text = readFileSync(path.join(ROOT, file), "utf8");
      const sourceFile = ts.createSourceFile(
        file,
        file.endsWith(".svelte") ? svelteScript(text) : text,
        ts.ScriptTarget.Latest,
        false,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );

      return sourceFile.statements.some(
        (statement) =>
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text === "ink",
      );
    }),
  );
}

type Applies = ReadonlyMap<
  string,
  (key: string, calls: readonly ts.Node[]) => boolean
>;

/**
 * Where each unsupported reason applies, read off the place's key and calls;
 * `ink` holds the modules that import `ink`. A typed value's is the cell that
 * reads the slot's type.
 */
function appliesOf(ink: ReadonlySet<string>): Applies {
  return new Map([
    [
      PLATFORM_STANDARD,
      (key: string) =>
        inPackages(key, ADAPTERS) && !ink.has(key.slice(0, key.indexOf(" › "))),
    ],
    [
      RENDER_PROP,
      (key: string) =>
        (inPackages(key, ["preact", "react", "solid"]) &&
          signOf(key) === "call:RouterErrorBoundaryProps.fallback") ||
        (inPackages(key, ["solid"]) &&
          signOf(key) === "call:createMarker().getChildren"),
    ],
    [
      CUSTOM_BROWSER,
      (key: string) =>
        signOf(key).startsWith("call:") &&
        signOf(key)
          .slice("call:".length)
          .split(" | ")
          .every((kind) => BROWSER_TYPES.has(kind.split(".", 1)[0] ?? "")),
    ],
    [RX_STANDARD, (key: string) => inPackages(key, ["rx"])],
    [
      THEN_RETURN,
      (_key: string, calls: readonly ts.Node[]) =>
        calls.length > 0 && calls.every((call) => callsThen(call)),
    ],
  ]);
}

/** A consumer that awaits a value → the cell that holds its settle. */
const AWAITED = new Map<string, string>([
  [
    "createSsrLoaderPlugin",
    "packages/ssr-data-plugin/tests/functional/data-loader.test.ts › should propagate loader promise rejection through start()",
  ],
  [
    "getStaticPaths",
    "packages/ssr-utils/tests/functional/getStaticPaths.test.ts › rejects with the error an entries function rejects with",
  ],
  [
    "hydrate",
    "packages/ssr-utils/tests/functional/thenable-deserialize-3117.test.ts › an async deserializer's rejection rejects hydrateRouter with its reason, nothing unhandled",
  ],
]);

/**
 * A consumer that is no holder → the cell that goes red when a rejection it
 * takes lands anywhere but where the place's synchronous throw lands: logged,
 * re-thrown, refused or dropped.
 */
const CONSUMED = new Map<string, string>([
  [
    "consumed:#resolvePreload",
    "packages/preload-plugin/tests/functional/async-factory-3113.test.ts › $shape leaves no rejection unhandled",
  ],
  [
    "consumed:#runPreload",
    "packages/preload-plugin/tests/functional/async-factory-3113.test.ts › $shape leaves no rejection unhandled",
  ],
  [
    "consumed:#runSchema",
    "packages/search-schema-plugin/tests/functional/thenable-answer-3113.test.ts › $shape leaves no rejection unhandled, and its error is logged",
  ],
  [
    "consumed:#validateSingleRouteDefaultSearch",
    "packages/search-schema-plugin/tests/functional/thenable-answer-3113.test.ts › $shape is a warn, and leaves no rejection unhandled",
  ],
  [
    "consumed:InkLinkImpl",
    "packages/react/tests/functional/InkLink.test.tsx › logs an async onSelect's rejection as it logs a throw, and still navigates (#3115)",
  ],
  [
    "consumed:assertLoaderAnswer",
    "packages/ssr-data-plugin/tests/functional/thenable-adoption-3113.test.ts › $shape is refused at the factory's call, as an async factory",
  ],
  [
    "consumed:classifyRscActionResult",
    "packages/rsc-server-plugin/tests/functional/thenable-adoption-3113.test.ts › $shape is refused as a thenable",
  ],
  [
    "consumed:compileHook",
    "packages/lifecycle-plugin/tests/functional/async-factory-3113.test.ts › $shape leaves no rejection unhandled",
  ],
  [
    "consumed:invokeUserOnClick",
    "packages/vue/tests/functional/handler-error-channel.test.ts › $place.name — $failure.name reaches app.config.errorHandler once, named by its owner",
  ],
  [
    "consumed:notifyIsolated",
    "packages/sources/tests/functional/listener-thenable-3117.test.ts › %s: re-thrown once, siblings notified, nothing unhandled",
  ],
  [
    "consumed:readReturned",
    "packages/lifecycle-plugin/tests/functional/lifecycle.test.ts › $shape is logged",
  ],
]);

/** The calls only the token scan reads, as `file › owner › name`: a component's script, a dependency's dispatch. */
const TOKEN_PLACES = new Map([
  [
    "packages/svelte/src/RouterProvider.svelte › <module> › scrollContainer",
    TYPED_VALUE,
  ],
  [
    "packages/svelte/src/components/Lazy.svelte › <module> › loader",
    "consumed:Lazy",
  ],
  [
    "packages/svelte/src/components/Link.svelte › handleClick › userOnClick",
    PLATFORM_STANDARD,
  ],
  [
    "packages/svelte/src/components/RouteView.svelte › ownExit › onExit",
    "returned:RouteView",
  ],
  [
    "packages/svelte/src/components/RouterErrorBoundary.svelte › <module> › onError",
    PLATFORM_STANDARD,
  ],
]);

/** A held verdict of a token place → the cell that holds it. */
const TOKEN_CELLS = new Map<string, string>([
  [
    "consumed:Lazy",
    "packages/svelte/tests/functional/Lazy.test.ts › should handle loader errors gracefully",
  ],
  [
    "returned:RouteView",
    "packages/svelte/tests/functional/exit-of-a-page-that-has-left-3463.test.ts › $whose holds the visitor for as long as it asks to",
  ],
]);

/** The names the token scan takes for a call of the application's code. */
const TOKEN_NAMES = new Set([
  "#onError",
  "#subscribeFn",
  "children",
  "compare",
  "current",
  "default",
  "deps",
  "deserialize",
  "emit",
  "entryFn",
  "factory",
  "fallback",
  "fn",
  "getChildren",
  "getCustomText",
  "getResult",
  "guardedLeave",
  "handler",
  "hook",
  "listener",
  "loader",
  "onClick",
  "onError",
  "onExit",
  "onLeave",
  "onSelect",
  "operator",
  "predicate",
  "project",
  "scrollContainer",
  "serialize",
  "serializeError",
  "ssr",
  "userOnClick",
  "validate",
]);

/**
 * The names of the application's functions the token scan leaves to the type
 * checker: every router and platform call shares them.
 */
const TYPE_ONLY_NAMES = new Set([
  // The `browser` option's members, the platform's names.
  "addHashChangeListener",
  "addNavigateListener",
  "addPopstateListener",
  "entries",
  "getActivationType",
  "getHash",
  "getLocation",
  "getState",
  "go",
  "navigate",
  "pushState",
  "removeHashchange",
  "removePopstate",
  "replaceEntryState",
  "replaceState",
  "traverseTo",
  "updateCurrentEntry",
  "write",
  // What an adapter answers a gate of `sources`.
  "keeps",
  "shown",
  // An observer's and a subscription's members, and a plugin's `teardown`.
  "complete",
  "error",
  "next",
  "teardown",
  "unsubscribe",
]);

/** Where the two hands part: a call the token scan misses, a token at no place. */
const DIFFERENCE = {
  typeOnly: [] as string[],
  // A function of the package's own, under a name an application's shares.
  tokenOnly: [
    "shared/browser-env/popstate-handler.ts › onHashchange › handler",
    "shared/browser-env/popstate-handler.ts › onPopstate › handler",
    "shared/browser-env/validation.ts › createOptionsValidator › validate",
  ],
};

/** A promise a package builds around an awaited value → the ends of its walk. */
const DERIVED = new Map([
  [
    "createSsrLoaderPlugin › async",
    "consumed:addInterceptor | consumed:subscribeLeave",
  ],
  ["getStaticPaths › async", "returned:getStaticPaths"],
  ["hydrate › async", "consumed:reportUnhandled"],
]);

/** The places class D's issues found. */
const KNOWN_D: readonly (readonly [string, string])[] = [
  [
    "#2975",
    "packages/lifecycle-plugin/src/factory.ts › runHook › call:LifecycleHook",
  ],
  [
    "#2851",
    'packages/search-schema-plugin/src/plugin.ts › #runSchema › call:StandardSchemaV1."~standard".validate',
  ],
  [
    "#3113",
    "packages/lifecycle-plugin/src/factory.ts › compileHook › call:LifecycleHookFactory",
  ],
  [
    "#3113",
    "packages/preload-plugin/src/plugin.ts › #resolvePreload › call:PreloadFnFactory",
  ],
  [
    "#3113",
    "packages/preload-plugin/src/plugin.ts › #runPreload › call:PreloadPlugin.#runPreload()",
  ],
  [
    "#3113",
    "packages/rsc-server-plugin/src/actionFactory.ts › rscActionPluginFactory › call:rscActionPluginFactory().getResult",
  ],
  [
    "#3113",
    "shared/ssr/createSsrLoaderPlugin.ts › compile › call:SsrLoaderFnFactory",
  ],
  [
    "#3114",
    'packages/search-schema-plugin/src/plugin.ts › #validateSingleRouteDefaultSearch › call:StandardSchemaV1."~standard".validate',
  ],
  [
    "#3115",
    "packages/react/src/components/InkLink.tsx › InkLinkImpl › call:InkLinkProps.onSelect",
  ],
  [
    "#3116",
    "packages/vue/src/components/Link.ts › invokeUserOnClick › call:OnClickHandler",
  ],
  [
    "#3116",
    "packages/vue/src/components/RouterErrorBoundary.ts › setup › call:RouterErrorBoundary.props.onError.type",
  ],
  [
    "#3116",
    "packages/vue/src/composables/useRouteEnter.ts › enter › call:RouteEnterHandler",
  ],
  [
    "#3117",
    "packages/ssr-utils/src/hydrateRouter.ts › hydrate › call:Deserialize",
  ],
  [
    "#3117",
    "packages/sources/src/internal/notifyIsolated.ts › notifyIsolated › call:notifyIsolated().listener",
  ],
];

/** Adoptions of a thenable the application hands over inside a value, not as a call's result. */
const DATA_ADOPTIONS = new Map([
  [
    "packages/ssr-data-plugin/src/server.ts › buildSettlePromises",
    "a deferred value of a loader's answer",
  ],
  ["shared/ssr/defer.ts › defer", "a deferred value handed to `defer`"],
]);

const FILTERS = ["after-hold", "narrowing", "test"];

// ---------------------------------------------------------------------------
// The census
// ---------------------------------------------------------------------------

interface Unit {
  readonly package_: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  /** `Promise<any>`, from `PromiseConstructor.prototype`. */
  readonly promise: ts.Type;
  readonly kinds: Kinds;
  readonly collector: PlaceCollector;
  readonly results: ReturnType<typeof deriveResults>;
}

function layoutOf(package_: string): Layout {
  return {
    root: ROOT,
    project: path.join(ROOT, "packages", package_),
    entries: exportEntries(package_),
    surfaces: new Map(SURFACES.get(package_)),
    families: [],
    transports: new Set(TRANSPORTS.keys()),
    hops: new Set(HOPS.keys()),
    ban: undefined,
    emitter: "none › none",
    adopter: "packages/core/src/utils/thenable.ts › adoptThenable()",
    holders: HOLDERS,
    runners: RUNNERS,
  };
}

/** What the application writes into core's interfaces a package augments. */
function walkAugmentations(
  checker: ts.TypeChecker,
  walker: KindWalker,
  sourceFile: ts.SourceFile,
): void {
  walk(sourceFile, (node) => {
    if (
      !ts.isModuleDeclaration(node) ||
      !ts.isStringLiteral(node.name) ||
      !node.name.text.startsWith("@real-router/core")
    ) {
      return;
    }

    walk(node, (inner) => {
      if (
        !ts.isInterfaceDeclaration(inner) ||
        !APPLICATION_INTERFACES.has(inner.name.text)
      ) {
        return;
      }

      for (const member of inner.members) {
        const symbol =
          member.name === undefined
            ? undefined
            : checker.getSymbolAtLocation(member.name);

        if (symbol !== undefined) {
          walker.walkIn(
            checker.getTypeOfSymbol(symbol),
            `${inner.name.text}.${symbol.getName()}`,
            new Set(),
          );
        }
      }
    });
  });
}

function censusOf(package_: string, files: readonly string[]): Unit {
  const layout = layoutOf(package_);
  const absolute = files.map((file) => path.join(ROOT, file));
  const service = languageService(absolute, new Map(), layout.project);
  const program = service.getProgram();

  if (program === undefined) {
    throw new Error(`no program for ${package_}`);
  }

  const checker = program.getTypeChecker();
  const sourceFiles = absolute.map((file) => {
    const sourceFile = program.getSourceFile(file);

    if (sourceFile === undefined) {
      throw new Error(`not in the program: ${file}`);
    }

    return sourceFile;
  });
  const kinds = deriveKinds(program, layout);

  for (const sourceFile of sourceFiles) {
    walkAugmentations(checker, kinds.walker, sourceFile);
  }

  const collector = new PlaceCollector(
    checker,
    layout,
    kinds,
    new Set(OWN_PROTOCOL.keys()),
  );

  for (const sourceFile of sourceFiles) {
    walk(sourceFile, (node) => {
      if (isCall(node)) {
        collector.visit(node);
      }
    });
  }

  const [first] = sourceFiles;

  if (first === undefined) {
    throw new Error(`no code in ${package_}`);
  }

  return {
    package_,
    program,
    checker,
    promise: promiseOf(checker, first),
    kinds,
    collector,
    results: deriveResults(
      {
        places: collector.places,
        dispatched: collector.dispatched,
        program,
        service,
      },
      layout,
    ),
  };
}

/** `Promise<any>`, the type of `PromiseConstructor.prototype` in scope of `sourceFile`. */
function promiseOf(
  checker: ts.TypeChecker,
  sourceFile: ts.SourceFile,
): ts.Type {
  const promise = checker
    .getSymbolsInScope(sourceFile, ts.SymbolFlags.Value)
    .find((symbol) => symbol.getName() === "Promise");
  const prototype =
    promise === undefined
      ? undefined
      : checker.getTypeOfSymbol(promise).getProperty("prototype");

  if (prototype === undefined) {
    throw new Error(`no Promise in scope of ${sourceFile.fileName}`);
  }

  return checker.getTypeOfSymbol(prototype);
}

/**
 * Whether the type a call returns admits a thenable: `Promise<any>` is
 * assignable to it, or it is `void`, which an async function satisfies.
 */
function admitsThenable(
  checker: ts.TypeChecker,
  promise: ts.Type,
  call: ts.Node,
): boolean {
  const signature = isCall(call)
    ? checker.getResolvedSignature(call)
    : undefined;

  if (signature === undefined) {
    return true;
  }

  const result = signature.getReturnType();

  return (
    (result.isUnion() ? result.types : [result]).some(
      (member) => (member.flags & ts.TypeFlags.Void) !== 0,
    ) || checker.isTypeAssignableTo(promise, result)
  );
}

/**
 * Whether the type a call returns is `void` once `undefined` is set aside, so
 * `void | Promise<…>` is not.
 */
function returnsVoid(checker: ts.TypeChecker, call: ts.Node): boolean {
  const signature = isCall(call)
    ? checker.getResolvedSignature(call)
    : undefined;

  if (signature === undefined) {
    return false;
  }

  const result = signature.getReturnType();
  const members = (result.isUnion() ? result.types : [result]).filter(
    (member) => (member.flags & ts.TypeFlags.Undefined) === 0,
  );

  return (
    members.length > 0 &&
    members.every((member) => (member.flags & ts.TypeFlags.Void) !== 0)
  );
}

/** The name a callee is called by, parentheses, `!` and casts aside. */
function calleeName(call: ts.Node): string {
  if (!ts.isCallExpression(call)) {
    return "?";
  }

  let callee: ts.Expression = call.expression;

  while (
    ts.isParenthesizedExpression(callee) ||
    ts.isNonNullExpression(callee) ||
    ts.isAsExpression(callee) ||
    ts.isTypeAssertionExpression(callee) ||
    ts.isSatisfiesExpression(callee)
  ) {
    callee = callee.expression;
  }

  if (ts.isIdentifier(callee)) {
    return callee.text;
  }

  return ts.isPropertyAccessExpression(callee) ? callee.name.text : "?";
}

/** `file › owner › name` of each call in `text` whose callee `names` lists. */
function tokenHitsOf(
  file: string,
  text: string,
  names: ReadonlySet<string>,
): string[] {
  const sourceFile = ts.createSourceFile(
    path.join(ROOT, file),
    file.endsWith(".svelte") ? svelteScript(text) : text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const hits: string[] = [];

  walk(sourceFile, (node) => {
    const name = calleeName(node);

    if (names.has(name)) {
      hits.push(`${file} › ${ownerOf(node)} › ${name}`);
    }
  });

  return hits;
}

/** The calls the token scan takes for the application's, across the code. */
function tokenHits(code: readonly string[]): Set<string> {
  return new Set(
    code.flatMap((file) =>
      tokenHitsOf(
        file,
        readFileSync(path.join(ROOT, file), "utf8"),
        TOKEN_NAMES,
      ),
    ),
  );
}

/** Each call of `adoptThenable`: the line of its name, and `file › owner`. */
function adoptionsOf(
  code: readonly string[],
): { readonly at: string; readonly owner: string }[] {
  return code.flatMap((file) => {
    const sourceFile = ts.createSourceFile(
      path.join(ROOT, file),
      readFileSync(path.join(ROOT, file), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const found: { at: string; owner: string }[] = [];

    walk(sourceFile, (node) => {
      if (ts.isCallExpression(node) && calleeName(node) === "adoptThenable") {
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.expression.getStart(),
        );

        found.push({
          at: `${file}:${line + 1}`,
          owner: `${file} › ${ownerOf(node)}`,
        });
      }
    });

    return found;
  });
}

/** `file › owner` of a place key. */
const pairOf = (key: string): string => key.slice(0, key.lastIndexOf(" › "));

/** The cells a ledger names, by test file. */
function titlesOf(cells: readonly string[]): Map<string, Set<string>> {
  return new Map(
    cells.map((cell) => {
      const [file = ""] = cell.split(" › ", 1);
      const absolute = path.join(ROOT, file);

      return [
        file,
        existsSync(absolute)
          ? cellTitlesOf(readFileSync(absolute, "utf8"), file.endsWith(".tsx"))
          : new Set<string>(),
      ];
    }),
  );
}

function missingCells(
  cells: readonly string[],
  titles: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  return cells.filter((cell) => {
    const [file = "", title = ""] = cell.split(" › ", 2);

    return !(titles.get(file)?.has(title) ?? false);
  });
}

describe("the census of the calls into the application's code outside core (#3117)", () => {
  const { code, unread, links } = tracked();
  const applies = appliesOf(
    inkModules(code.filter((file) => inPackages(file, ADAPTERS))),
  );
  const byHome = new Map<string, string[]>();

  for (const file of code.filter((name) => !name.endsWith(".svelte"))) {
    const home = homeOf(file);

    byHome.set(home, [...(byHome.get(home) ?? []), file]);
  }

  const units = [...byHome].map(([package_, files]) =>
    censusOf(package_, files),
  );
  const placeOf = new Map(
    units.flatMap((unit) =>
      [...unit.collector.places].map(
        ([key, calls]) => [key, { unit, calls }] as const,
      ),
    ),
  );
  const verdicts = new Map(units.flatMap((unit) => [...unit.results.verdicts]));
  const union = <T>(pick: (unit: Unit) => Iterable<T>): Set<T> =>
    new Set(units.flatMap((unit) => [...pick(unit)]));
  const typed = new Set(
    [...placeOf]
      .filter(([key]) => signOf(key).startsWith("call:"))
      .flatMap(([key, { calls }]) =>
        calls.map((call) => `${pairOf(key)} › ${calleeName(call)}`),
      ),
  );
  const tokens = tokenHits(code);
  const adoptions = adoptionsOf(
    code.filter((file) => !file.endsWith(".svelte")),
  );
  const titles = titlesOf([
    ...HOLDER_CELLS.values(),
    ...AWAITED.values(),
    ...TOKEN_CELLS.values(),
    ...CONSUMED.values(),
  ]);

  it("every file under the roots it does not read is named in `NOT_CODE`", () => {
    // CONTROL: the census sees the files it lets through.
    expect(unread).toContain("shared/dom-utils/CLAUDE.md");
    expect(unnamed(unread)).toStrictEqual([]);
  });

  it("every shared directory is collected under one package that links it", () => {
    const shared = new Set(
      code
        .filter((file) => file.startsWith("shared/"))
        .map((file) => file.split("/", 2)[1] ?? ""),
    );

    expect([...shared].toSorted(byText)).toStrictEqual(
      Object.keys(SHARED_HOME).toSorted(byText),
    );
    expect(
      Object.entries(SHARED_HOME).filter(
        ([directory, home]) =>
          !(links.get(home) ?? []).includes(`shared/${directory}`),
      ),
    ).toStrictEqual([]);
  });

  it("the surfaces are what a package hands back, and the rest of its own takes no function", () => {
    const stray = units.flatMap((unit) => {
      const surfaces = new Set(
        (SURFACES.get(unit.package_) ?? []).map(([name]) => name),
      );
      const walker = new KindWalker(unit.checker, layoutOf(unit.package_));

      for (const [name, type] of unit.kinds.returned) {
        if (!surfaces.has(name)) {
          walker.walkOut(type, name);
        }
      }

      return [...walker.kinds.keys()]
        .filter(
          (kind) =>
            kind.startsWith(`packages/${unit.package_}/`) ||
            kind.startsWith("shared/"),
        )
        .map((kind) => `${unit.package_}: ${kind}`);
    });
    const absent = [...SURFACES].flatMap(([package_, surfaces]) =>
      surfaces
        .filter(
          ([name]) =>
            !(
              units
                .find((unit) => unit.package_ === package_)
                ?.kinds.returned.has(name) ?? false
            ),
        )
        .map(([name]) => `${package_}: ${name}`),
    );

    expect(stray).toStrictEqual([]);
    expect(absent).toStrictEqual([]);
  });

  it("every call resolves to the package, to the application's code or to a hop", () => {
    expect([...union((unit) => unit.collector.unclassified)]).toStrictEqual([]);
    expect([...union((unit) => unit.collector.unresolved)]).toStrictEqual([]);
  });

  it("every transport, hop and own protocol call accounts for a call", () => {
    const transported = union((unit) => unit.collector.transported.keys());
    const hopped = union((unit) => unit.collector.hopped.keys());
    const ownProtocol = union((unit) => unit.collector.ownProtocol);

    expect(
      [...TRANSPORTS.keys()].filter((site) => !transported.has(site)),
    ).toStrictEqual([]);
    expect(
      [...HOPS.keys()].filter((prefix) => !hopped.has(prefix)),
    ).toStrictEqual([]);
    expect(
      [...OWN_PROTOCOL.keys()].filter((key) => !ownProtocol.has(key)),
    ).toStrictEqual([]);
  });

  it("the places found are the ledger, and nothing is dispatched", () => {
    expect([...placeOf.keys()].toSorted(byText)).toStrictEqual(
      [...RESULTS.keys()].toSorted(byText),
    );
    expect([
      ...union((unit) => unit.collector.dispatched.keys()),
    ]).toStrictEqual([]);
  });

  it("each result is the walk's, path by path, and an unsupported one but a typed value reaches no holder", () => {
    const differing = [...RESULTS]
      .filter(([key, verdict]) => {
        const derived = verdicts.get(key) ?? "";

        if (verdict === TYPED_VALUE) {
          return false;
        }

        return RESULT_UNSUPPORTED.has(verdict)
          ? endsOf(derived).some((end) => isHeld(end))
          : derived !== verdict;
      })
      .map(([key]) => `${key} => ${verdicts.get(key) ?? ""}`);

    expect(differing).toStrictEqual([]);
  });

  it("an unsupported place is a typed value exactly when no call of it admits a thenable", () => {
    const misread = [...RESULTS]
      .filter(([, verdict]) => RESULT_UNSUPPORTED.has(verdict))
      .filter(([key, verdict]) => {
        const place = placeOf.get(key);
        const admits: boolean =
          place?.calls.some((call) =>
            admitsThenable(place.unit.checker, place.unit.promise, call),
          ) ?? true;

        return (verdict === TYPED_VALUE) === admits;
      })
      .map(([key, verdict]) => `${key} => ${verdict}`);

    expect(misread).toStrictEqual([]);
  });

  it("each other unsupported reason applies where it is written", () => {
    // CONTROL: a plugin's place given an adapter's reason is reported.
    const planted = [
      "packages/preload-plugin/src/plugin.ts › #resolvePreload › call:PreloadFnFactory",
      PLATFORM_STANDARD,
    ] as const;
    const misapplied = [...RESULTS, ...TOKEN_PLACES, planted]
      .filter(
        ([, verdict]) =>
          RESULT_UNSUPPORTED.has(verdict) && verdict !== TYPED_VALUE,
      )
      .filter(
        ([key, verdict]) =>
          !(
            applies.get(verdict)?.(key, placeOf.get(key)?.calls ?? []) ?? false
          ),
      )
      .map(([key, verdict]) => `${key} => ${verdict}`);

    expect([...applies.keys(), TYPED_VALUE].toSorted(byText)).toStrictEqual(
      [...RESULT_UNSUPPORTED.keys()].toSorted(byText),
    );
    expect(misapplied).toStrictEqual([`${planted[0]} => ${planted[1]}`]);
  });

  it("a place whose result is held is called through no signature that returns `void`", () => {
    // CONTROL: a place the `browser` option calls through `=> void`, given a
    // held verdict, is reported.
    const planted = [
      "shared/browser-env/history-position.ts › go › call:HistoryBrowser.go",
      "consumed:go",
    ] as const;
    const voided = [...RESULTS, planted]
      .filter(([, verdict]) => !RESULT_UNSUPPORTED.has(verdict))
      .filter(([key]) => {
        const place = placeOf.get(key);

        return (
          place?.calls.some((call) => returnsVoid(place.unit.checker, call)) ??
          false
        );
      })
      .map(([key, verdict]) => `${key} => ${verdict}`);

    expect(voided).toStrictEqual([`${planted[0]} => ${planted[1]}`]);
  });

  it("a value a holder takes for a promise by its shape is the adopter's", () => {
    // CONTROL: a place whose value reaches the holder bare is reported.
    const planted = [
      "shared/browser-env/history-position.ts › go › call:HistoryBrowser.go",
      "consumed:watch",
    ] as const;
    const shaped = [...RESULTS].filter(([, verdict]) =>
      endsOf(verdict).some((end) => SHAPE_HOLDERS.has(end)),
    );
    const unadopted = [...shaped, planted]
      .filter(([key]) => {
        const place = placeOf.get(key);

        return (
          place?.calls.some(
            (call) =>
              !isAdopted(
                place.unit.checker,
                call,
                layoutOf(place.unit.package_),
              ),
          ) ?? true
        );
      })
      .map(([key, verdict]) => `${key} => ${verdict}`);

    expect(
      [...SHAPE_HOLDERS].filter(
        (holder) => ![...HOLDERS.values()].includes(holder),
      ),
    ).toStrictEqual([]);
    expect(shaped.map(([key]) => key)).toStrictEqual([
      "packages/vue/src/components/RouterErrorBoundary.ts › setup › call:RouterErrorBoundary.props.onError.type",
      "packages/vue/src/composables/useRouteEnter.ts › enter › call:RouteEnterHandler",
    ]);
    expect(unadopted).toStrictEqual([`${planted[0]} => ${planted[1]}`]);
  });

  it("every result is in the vocabulary, each kind has members, and a consumer, a holder or an awaited one names its cell", () => {
    const held = [...RESULTS.values()]
      .filter((verdict) => !RESULT_UNSUPPORTED.has(verdict))
      .flatMap((verdict) => endsOf(verdict));
    const takers = new Set(
      held.filter(
        (end) => end.startsWith("consumed:") && !HOLDER_CELLS.has(end),
      ),
    );
    const kinds = new Set([
      ...held.map((end) => end.slice(0, end.indexOf(":"))),
      ...[...RESULTS.values()]
        .filter((verdict) => RESULT_UNSUPPORTED.has(verdict))
        .map(() => "unsupported"),
    ]);
    const consumers = new Set(
      held
        .filter((end) => end.startsWith("awaited:"))
        .map((end) => end.slice("awaited:".length)),
    );

    expect(held.filter((end) => !isHeld(end))).toStrictEqual([]);
    expect([...kinds].toSorted(byText)).toStrictEqual([
      "awaited",
      "consumed",
      "returned",
      "unsupported",
    ]);
    expect([...consumers].toSorted(byText)).toStrictEqual(
      [...AWAITED.keys()].toSorted(byText),
    );
    expect([...takers].toSorted(byText)).toStrictEqual(
      [...CONSUMED.keys()].toSorted(byText),
    );
    expect(
      [...RESULT_UNSUPPORTED.keys()].filter(
        (verdict) => ![...RESULTS.values()].includes(verdict),
      ),
    ).toStrictEqual([]);
    expect(
      missingCells(
        [...AWAITED.values(), ...HOLDER_CELLS.values(), ...CONSUMED.values()],
        titles,
      ),
    ).toStrictEqual([]);
  });

  it("every holder and every runner takes a hand-off, and a holder's verdict names the cell that holds it", () => {
    const held = union((unit) => unit.results.held);

    expect(
      [...HOLDERS.keys(), ...RUNNERS].filter((taker) => !held.has(taker)),
    ).toStrictEqual([]);
    expect([...new Set(HOLDERS.values())].toSorted(byText)).toStrictEqual(
      [...HOLDER_CELLS.keys()].toSorted(byText),
    );
  });

  it("a promise a package builds around an awaited value is the application's", () => {
    const derived = units.flatMap((unit) => [...unit.results.derived]);

    expect(derived.toSorted(([a], [b]) => byText(a, b))).toStrictEqual(
      [...DERIVED].toSorted(([a], [b]) => byText(a, b)),
    );
  });

  it("each filter of the walk sets a candidate aside, so none is vacuous", () => {
    expect(
      [...union((unit) => unit.results.discarded.keys())].toSorted(byText),
    ).toStrictEqual(FILTERS);
  });

  it("CONTROL — the census finds the places class D's issues found", () => {
    expect(
      KNOWN_D.filter(([, key]) => !placeOf.has(key)).map(
        ([ids, key]) => `${ids}: ${key}`,
      ),
    ).toStrictEqual([]);
  });

  it("the token sample: every adoption the syntax finds is one a walk reaches, or a value's", () => {
    const reached = union((unit) => unit.results.reached);
    const owners = new Set(adoptions.map(({ owner }) => owner));

    expect(adoptions.length).toBeGreaterThan(0);
    expect(
      adoptions
        .filter(
          ({ at, owner }) => !reached.has(at) && !DATA_ADOPTIONS.has(owner),
        )
        .map(({ at }) => at),
    ).toStrictEqual([]);
    expect(
      [...DATA_ADOPTIONS.keys()].filter((owner) => !owners.has(owner)),
    ).toStrictEqual([]);
  });

  it("the type checker and the token scan part where the pinned list says", () => {
    const names = new Set(
      [...typed].map((hit) => hit.slice(hit.lastIndexOf(" › ") + 3)),
    );

    expect(
      [...typed]
        .filter(
          (hit) =>
            !tokens.has(hit) &&
            !TYPE_ONLY_NAMES.has(hit.slice(hit.lastIndexOf(" › ") + 3)),
        )
        .toSorted(byText),
    ).toStrictEqual(DIFFERENCE.typeOnly);
    expect(
      [...tokens]
        .filter((hit) => !typed.has(hit) && !TOKEN_PLACES.has(hit))
        .toSorted(byText),
    ).toStrictEqual(DIFFERENCE.tokenOnly);
    expect(
      [...TOKEN_NAMES, ...TYPE_ONLY_NAMES].filter(
        (name) =>
          !names.has(name) &&
          [...TOKEN_PLACES.keys()].every((hit) => !hit.endsWith(` › ${name}`)),
      ),
    ).toStrictEqual([]);
    expect(
      [...names].filter(
        (name) => !TOKEN_NAMES.has(name) && !TYPE_ONLY_NAMES.has(name),
      ),
    ).toStrictEqual([]);
  });

  it("a place only the token scan reads is found by it alone, and its verdict is in the vocabulary", () => {
    const held = [...TOKEN_PLACES.values()].filter(
      (verdict) => !RESULT_UNSUPPORTED.has(verdict),
    );

    expect(
      [...TOKEN_PLACES.keys()].filter(
        (hit) => !tokens.has(hit) || typed.has(hit),
      ),
    ).toStrictEqual([]);
    expect(held.filter((verdict) => !isHeld(verdict))).toStrictEqual([]);
    expect([...new Set(held)].toSorted(byText)).toStrictEqual(
      [...TOKEN_CELLS.keys()].toSorted(byText),
    );
    expect(missingCells([...TOKEN_CELLS.values()], titles)).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Fixtures: what the census reads outside core, on a synthetic source
// ---------------------------------------------------------------------------

describe("the census reads what the packages outside core hand the application (#3117)", () => {
  const SYNTHETIC = path.join(ROOT, "packages", "core", "src", "__outside__");

  const LIBRARY = `
    export type Slot = () => unknown[];
    export type Unlisted = () => unknown;
    export declare function watch(source: unknown, callback: () => unknown): void;
    export declare function later(callback: () => unknown): void;
    export declare function run<T>(callback: () => T): T;
    export declare function useSlots(): { default?: Slot; other?: Unlisted };
    export declare function adopt(value: unknown): Promise<unknown> | undefined;
  `;
  const TYPES = `
    export type Listener = () => unknown;
    export type Effect = () => void;
    export type Settle = () => void | Promise<void>;
    export type Either = () => void | undefined;
    export type Nothing = () => undefined;
    export type Serialize = (data: unknown) => string;
    export type Load = () => Promise<string>;
    export interface Options {
      readonly onValue: Listener;
      readonly onEffect: Effect;
      readonly onMaybe?: Effect;
      readonly onSettle: Settle;
      readonly onEither: Either;
      readonly onNothing: Nothing;
      readonly serialize: Serialize;
      readonly load: Load;
    }
  `;
  const VIEW = `
    import { adopt, later, run, useSlots, watch } from "lib";
    import type { Options } from "./types";
    export class View {
      onDone: (() => void) | undefined;
      private hidden: { destroy: () => void } | undefined;
      protected guarded: { destroy: () => void } | undefined;
      #closed: { destroy: () => void } | undefined;
      readonly #options: Options;
      constructor(options: Options) { this.#options = options; }
      watched(): void { watch(1, () => this.#options.onValue()); }
      adopted(): void { watch(1, () => adopt(this.#options.onValue())); }
      handedOn(): void { later(() => this.#options.onValue()); }
      ran(): void { watch(1, () => run(() => this.#options.onValue())); }
      ranFor(): void { run(() => this.#options.onValue()); }
      slotted(): unknown[] { return useSlots().default?.() ?? []; }
      unlisted(): void { useSlots().other?.(); }
      effected(): void { this.#options.onEffect(); }
      maybe(): void { this.#options.onMaybe?.(); }
      settled(): void { void this.#options.onSettle(); }
      either(): void { this.#options.onEither(); }
      nothing(): void { this.#options.onNothing(); }
      serialized(): string { return this.#options.serialize(1); }
      loaded(): Promise<string> { return this.#options.load(); }
    }
  `;
  const INDEX = `
    import { View } from "./view";
    import type { Options } from "./types";
    export function create(options: Options): View { return new View(options); }
  `;
  const overrides = new Map(
    Object.entries({
      "node_modules/lib/index.d.ts": LIBRARY,
      "types.ts": TYPES,
      "view.ts": VIEW,
      "index.ts": INDEX,
    }).map(([name, text]) => [path.join(SYNTHETIC, name), text]),
  );
  const layout: Layout = {
    root: SYNTHETIC,
    project: path.join(ROOT, "packages", "core"),
    entries: ["index.ts"],
    surfaces: new Map(),
    families: [],
    transports: new Set(["lib/index.d.ts › Slot"]),
    hops: new Set(),
    ban: undefined,
    emitter: "none › none",
    adopter: "node_modules/lib/index.d.ts › adopt()",
    holders: new Map([["lib/index.d.ts › watch()#1", "consumed:watch"]]),
    runners: new Set(["lib/index.d.ts › run()#0"]),
  };
  const found = census(layout, [...overrides.keys()], new Set(), overrides);
  const results = deriveResults(found, layout);
  const checker = found.program.getTypeChecker();
  const viewFile = found.program.getSourceFile(path.join(SYNTHETIC, "view.ts"));

  if (viewFile === undefined) {
    throw new Error("the fixture has no view.ts");
  }

  const promise = promiseOf(checker, viewFile);
  const view = found.kinds.returned.get("View");

  if (view === undefined) {
    throw new Error("the fixture hands back no View");
  }

  const ink = inkModules([
    "packages/react/src/components/InkLink.tsx",
    "packages/react/src/components/Link.tsx",
  ]);
  const callsIn = (owner: string): ts.Node[] => {
    const calls: ts.Node[] = [];

    walk(viewFile, (node) => {
      if (isCall(node) && ownerOf(node) === owner) {
        calls.push(node);
      }
    });

    return calls;
  };

  it("a function handed to a holder is held by it, one handed to a runner goes as the call does, and to any other library call escapes", () => {
    expect(results.verdicts.get("view.ts › watched › call:Listener")).toBe(
      "consumed:watch",
    );
    expect(results.verdicts.get("view.ts › ran › call:Listener")).toBe(
      "consumed:watch",
    );
    expect(results.verdicts.get("view.ts › ranFor › call:Listener")).toBe(
      "dropped:ranFor",
    );
    expect(results.verdicts.get("view.ts › handedOn › call:Listener")).toBe(
      "escaped:handedOn (an argument of later)",
    );
    expect([...results.held].toSorted(byText)).toStrictEqual([
      "lib/index.d.ts › run()#0",
      "lib/index.d.ts › watch()#1",
    ]);
  });

  it("a library's function type a transport names is a place, and one no ledger names is not", () => {
    expect(found.places.has("view.ts › slotted › call:Slot")).toBe(true);
    expect([...found.transported]).toStrictEqual([
      ["lib/index.d.ts › Slot", 1],
    ]);
    expect(
      [...found.places.keys()].filter((key) => key.includes(" › unlisted › ")),
    ).toStrictEqual([]);
  });

  it("a surface's members the application cannot reach take no function", () => {
    const walker = new KindWalker(checker, layout);

    walker.walkOut(view, "View");

    expect([...walker.kinds.keys()]).toStrictEqual(["view.ts › View.onDone"]);
  });

  it("a type admits a thenable when a promise is assignable to it or it is void, and a value type does not", () => {
    const admits = (owner: string, name: string): boolean[] =>
      callsIn(owner)
        .filter((call) => calleeName(call) === name)
        .map((call) => admitsThenable(checker, promise, call));

    expect(admits("effected", "onEffect")).toStrictEqual([true]);
    expect(admits("loaded", "load")).toStrictEqual([true]);
    expect(admits("watched", "onValue")).toStrictEqual([true]);
    expect(admits("serialized", "serialize")).toStrictEqual([false]);
    expect(admits("slotted", "default")).toStrictEqual([false]);
  });

  it("a signature returns `void` when its type is `void` once `undefined` is set aside, and not when a promise joins it", () => {
    const voids = (owner: string, name: string): boolean[] =>
      callsIn(owner)
        .filter((call) => calleeName(call) === name)
        .map((call) => returnsVoid(checker, call));

    expect(voids("effected", "onEffect")).toStrictEqual([true]);
    expect(voids("maybe", "onMaybe")).toStrictEqual([true]);
    expect(voids("either", "onEither")).toStrictEqual([true]);
    expect(voids("nothing", "onNothing")).toStrictEqual([false]);
    expect(voids("settled", "onSettle")).toStrictEqual([false]);
    expect(voids("watched", "onValue")).toStrictEqual([false]);
    expect(voids("loaded", "load")).toStrictEqual([false]);
  });

  it("a call is the adopter's when it is the adopter's argument, and not when its value reaches the holder bare", () => {
    const adopted = (owner: string): boolean[] =>
      callsIn(owner)
        .filter((call) => calleeName(call) === "onValue")
        .map((call) => isAdopted(checker, call, layout));

    expect(adopted("adopted")).toStrictEqual([true]);
    expect(adopted("watched")).toStrictEqual([false]);
    expect(results.verdicts.get("view.ts › adopted › call:Listener")).toBe(
      "consumed:watch",
    );
  });

  it("CONTROL — each reason's predicate takes its own kind of place and refuses another's", () => {
    const reasons = appliesOf(ink);
    const applies = (
      reason: string,
      key: string,
      calls: readonly ts.Node[] = [],
    ): boolean => reasons.get(reason)?.(key, calls) ?? false;
    const thenCalls: ts.Node[] = [];

    walk(
      ts.createSourceFile(
        "then.ts",
        [
          "value.then(resolve, reject);",
          "Reflect.apply(then, value, [resolve, reject]);",
          "Reflect.apply(key, value, []);",
          "value.catch(reject);",
        ].join("\n"),
        ts.ScriptTarget.Latest,
        true,
      ),
      (node) => {
        if (isCall(node)) {
          thenCalls.push(node);
        }
      },
    );

    expect(thenCalls.map((call) => callsThen(call))).toStrictEqual([
      true,
      true,
      false,
      false,
    ]);
    expect([...ink]).toStrictEqual([
      "packages/react/src/components/InkLink.tsx",
    ]);
    expect({
      adapter: applies(
        PLATFORM_STANDARD,
        "packages/react/src/components/Link.tsx › handleClick › call:EventHandler.bivarianceHack",
      ),
      component: applies(
        PLATFORM_STANDARD,
        "packages/svelte/src/components/Link.svelte › handleClick › userOnClick",
      ),
      ink: applies(
        PLATFORM_STANDARD,
        "packages/react/src/components/InkLink.tsx › InkLinkImpl › call:InkLinkProps.onSelect",
      ),
      vue: applies(
        PLATFORM_STANDARD,
        "packages/vue/src/components/Link.ts › invokeUserOnClick › call:OnClickHandler",
      ),
      plugin: applies(
        PLATFORM_STANDARD,
        "packages/preload-plugin/src/plugin.ts › #resolvePreload › call:PreloadFn",
      ),
    }).toStrictEqual({
      adapter: true,
      component: true,
      ink: false,
      vue: false,
      plugin: false,
    });
    expect({
      fallback: applies(
        RENDER_PROP,
        "packages/preact/src/components/RouterErrorBoundary.tsx › RouterErrorBoundary › call:RouterErrorBoundaryProps.fallback",
      ),
      children: applies(
        RENDER_PROP,
        "packages/solid/src/components/RouteView/components.tsx › children › call:createMarker().getChildren",
      ),
      vue: applies(
        RENDER_PROP,
        "packages/vue/src/components/RouterErrorBoundary.ts › setup › call:RouterErrorBoundaryProps.fallback",
      ),
      onError: applies(
        RENDER_PROP,
        "packages/react/src/components/RouterErrorBoundary.tsx › RouterErrorBoundary › call:RouterErrorBoundaryProps.onError",
      ),
    }).toStrictEqual({
      fallback: true,
      children: true,
      vue: false,
      onError: false,
    });
    expect({
      member: applies(
        CUSTOM_BROWSER,
        "shared/browser-env/history-position.ts › go › call:HistoryBrowser.go",
      ),
      other: applies(
        CUSTOM_BROWSER,
        "shared/dom-utils/scroll-container.ts › resolveContainer › call:NamesContainer.scrollContainer",
      ),
      protocol: applies(CUSTOM_BROWSER, "shared/x.ts › f › then:then"),
    }).toStrictEqual({ member: true, other: false, protocol: false });
    expect({
      rx: applies(
        RX_STANDARD,
        "packages/rx/src/state$.ts › state$ › call:Observer.next",
      ),
      sources: applies(
        RX_STANDARD,
        "packages/sources/src/index.ts › f › call:Observer.next",
      ),
    }).toStrictEqual({ rx: true, sources: false });
    expect({
      calls: applies(
        THEN_RETURN,
        "x.ts › f › then:then",
        thenCalls.slice(0, 2),
      ),
      other: applies(
        THEN_RETURN,
        "x.ts › f › then:Reflect.apply",
        thenCalls.slice(2, 3),
      ),
      none: applies(THEN_RETURN, "x.ts › f › then:then"),
    }).toStrictEqual({ calls: true, other: false, none: false });
  });

  it("CONTROL — a file of a type the census neither reads nor names is reported", () => {
    expect(unnamed(["a/b.mts", "a/c.md", "a/d", "a/e.json"])).toStrictEqual([
      "a/b.mts",
      "a/d",
    ]);
  });

  it("a component's script is read by its name, and its markup is not", () => {
    const body = [
      "  let { onError, children } = $props();",
      "  function handleClick(event) { onError?.(event); }",
    ];
    const component = [
      "<script>",
      ...body,
      "</script>",
      "<button onclick={() => onError(1)}>{@render children()}</button>",
    ].join("\n");
    const script = svelteScript(component);

    expect(script).toHaveLength(component.length);
    expect(script.split("\n")).toHaveLength(component.split("\n").length);
    expect(script.trim()).toBe(body.join("\n").trim());
    expect(
      tokenHitsOf("C.svelte", component, new Set(["onError", "children"])),
    ).toStrictEqual(["C.svelte › handleClick › onError"]);
  });

  it("a callee is named through parentheses, `!`, casts, `satisfies`, `?.` and a private name, and not through an index", () => {
    const text = [
      "(fn as () => void)();",
      "(go!)();",
      "(<() => void>told)();",
      "(kept satisfies () => void)();",
      "a?.b?.();",
      "class K { #run(): void {} m(): void { this.#run(); } }",
      "list[0]();",
      "new Made();",
    ].join("\n");
    const names: string[] = [];

    walk(
      ts.createSourceFile("names.ts", text, ts.ScriptTarget.Latest, true),
      (node) => {
        if (isCall(node)) {
          names.push(calleeName(node));
        }
      },
    );

    expect(names).toStrictEqual([
      "fn",
      "go",
      "told",
      "kept",
      "b",
      "#run",
      "?",
      "?",
    ]);
  });
});
