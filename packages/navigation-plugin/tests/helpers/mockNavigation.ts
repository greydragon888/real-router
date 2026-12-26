/* eslint-disable @typescript-eslint/member-ordering -- mock implementation; ordering doesn't matter */
/* eslint-disable @typescript-eslint/no-empty-function -- interface stubs */

let entryCounter = 0;
let idCounter = 0;

/** The promises of a navigation that left the document. */
const PENDING = new Promise<never>(() => {});

/** How many tasks a load takes to bring its document. */
const LOAD_TASKS = 3;

function generateKey(): string {
  return `key-${++entryCounter}`;
}

// Every entry gets an id of its own: a replace keeps the key of the entry it
// replaces and changes its id (measured on Chromium 153, Firefox 155 and
// WebKit 26.6, #2751).
function generateId(): string {
  return `id-${++idCounter}`;
}

function isSameOrigin(url: string, base: string): boolean {
  try {
    const parsed = new URL(url, base);
    const baseUrl = new URL(base);

    return parsed.origin === baseUrl.origin;
  } catch {
    return false;
  }
}

/**
 * Whether a push or replace to `newUrl` stays in the current document: the URLs
 * differ only in the fragment and `newUrl` has one. Anything else loads a new
 * document unless a listener intercepts it.
 */
function isFragmentNavigation(oldUrl: string, newUrl: string): boolean {
  try {
    const oldParsed = new URL(oldUrl);
    const newParsed = new URL(newUrl);

    return (
      oldParsed.origin === newParsed.origin &&
      oldParsed.pathname === newParsed.pathname &&
      oldParsed.search === newParsed.search &&
      newParsed.href.includes("#")
    );
  } catch {
    return false;
  }
}

/** Whether two URLs of one document differ in the fragment. */
/** An empty fragment is another than none, `/list#` than `/list`. */
function isHashChange(oldUrl: string, newUrl: string): boolean {
  try {
    const oldParsed = new URL(oldUrl);
    const newParsed = new URL(newUrl);

    return (
      oldParsed.origin === newParsed.origin &&
      oldParsed.pathname === newParsed.pathname &&
      oldParsed.search === newParsed.search &&
      oldParsed.href !== newParsed.href
    );
  } catch {
    return false;
  }
}

export class MockNavigationEntry implements NavigationHistoryEntry {
  readonly url: string;
  readonly key: string;
  readonly id: string;
  readonly sameDocument: boolean;

  private _index: number;
  private _state: unknown;

  constructor(
    url: string,
    options: {
      key?: string;
      state?: unknown;
      index: number;
      sameDocument?: boolean;
    },
  ) {
    this.url = url;
    this.key = options.key ?? generateKey();
    this.id = generateId();
    this.sameDocument = options.sameDocument ?? true;
    this._index = options.index;
    // A browser stores a structured clone of the state on write, and returns
    // a fresh one on every read (#2741).
    this._state = structuredClone(options.state);
  }

  get index(): number {
    return this._index;
  }

  getState(): unknown {
    return structuredClone(this._state);
  }

  _setState(state: unknown): void {
    this._state = structuredClone(state);
  }

  _setIndex(index: number): void {
    this._index = index;
  }

  ondispose: ((this: NavigationHistoryEntry, event: Event) => unknown) | null =
    null;
  addEventListener(): void {}
  removeEventListener(): void {}
  dispatchEvent(): boolean {
    return true;
  }
}

export class MockNavigateEvent extends Event implements NavigateEvent {
  readonly navigationType: NavigationType;
  readonly destination: NavigationDestination;
  readonly canIntercept: boolean;
  readonly userInitiated: boolean;
  readonly info: unknown;
  readonly signal: AbortSignal;
  readonly hashChange: boolean;
  readonly downloadRequest: string | null;
  readonly formData: FormData | null;
  readonly hasUAVisualTransition: boolean = false;
  readonly sourceElement: Element | null;

  private _interceptHandlers: NavigationInterceptHandler[] = [];
  private _precommitHandlers: NavigationPrecommitHandler[] = [];
  private _abortController: AbortController;
  private _manualScroll = false;
  private _manualFocus = false;
  private _scrolled = false;
  /** Whether an element has got the focus since the navigation started. */
  private _focusMoved = false;
  private readonly _precommitSupported: boolean;
  /** Records a scroll the browser applies for this navigation. */
  _onScroll: () => void = () => {};

  constructor(options: {
    navigationType: NavigationType;
    destination: NavigationDestination;
    canIntercept: boolean;
    userInitiated: boolean;
    info: unknown;
    hashChange: boolean;
    abortController: AbortController;
    sourceElement?: Element | null;
    downloadRequest?: string | null;
    formData?: FormData | null;
    cancelable?: boolean;
    precommitSupported?: boolean;
  }) {
    super("navigate", {
      cancelable: options.cancelable ?? true,
      bubbles: false,
    });
    this._precommitSupported = options.precommitSupported ?? true;
    this.navigationType = options.navigationType;
    this.destination = options.destination;
    this.canIntercept = options.canIntercept;
    this.userInitiated = options.userInitiated;
    this.info = options.info;
    this.hashChange = options.hashChange;
    this._abortController = options.abortController;
    this.signal = options.abortController.signal;
    this.sourceElement = options.sourceElement ?? null;
    this.downloadRequest = options.downloadRequest ?? null;
    this.formData = options.formData ?? null;

    document.addEventListener(
      "focusin",
      () => {
        this._focusMoved = true;
      },
      { once: true },
    );
  }

  intercept(options?: NavigationInterceptOptions): void {
    if (this.defaultPrevented) {
      throw new DOMException("The event was cancelled", "InvalidStateError");
    }

    // A browser without precommit handlers ignores the option; one with them
    // refuses it on a navigation that cannot be cancelled — a traversal
    // without a user activation (measured on Chromium 153, #2740).
    if (options?.precommitHandler && this._precommitSupported) {
      if (!this.cancelable) {
        throw new DOMException(
          "A navigation that cannot be cancelled takes no precommit handler",
          "InvalidStateError",
        );
      }

      this._precommitHandlers.push(options.precommitHandler);
    }

    if (options?.handler) {
      this._interceptHandlers.push(options.handler);
    }

    if (options?.scroll === "manual") {
      this._manualScroll = true;
    }

    // The last call that names the option decides (measured on Chromium 159,
    // Firefox 159 and WebKit 27.2, #3354).
    if (options?.focusReset !== undefined) {
      this._manualFocus = options.focusReset === "manual";
    }
  }

  /**
   * The scroll the browser applies when a navigation finishes. It works on a
   * navigation another one has aborted, once per navigation (measured on
   * Chromium 153, Firefox 155 and WebKit 26.6, #2751).
   */
  scroll(): void {
    if (this._scrolled) {
      throw new DOMException(
        "The navigation has already scrolled",
        "InvalidStateError",
      );
    }

    this._scrolled = true;
    this._onScroll();
  }

  get _hasPrecommitHandlers(): boolean {
    return this._precommitHandlers.length > 0;
  }

  async _runPrecommitHandlers(
    controller: NavigationPrecommitController,
  ): Promise<void> {
    for (const handler of this._precommitHandlers) {
      await handler(controller);
    }
  }

  /** Runs the handlers; the browser resets the focus as the last one settles. */
  async _runHandlers(): Promise<void> {
    try {
      for (const handler of this._interceptHandlers) {
        await handler();
      }
    } finally {
      this._resetFocus();
    }
  }

  /**
   * The browser's own move of the focus when the handlers have settled, a
   * rejection included: to the first element with `autofocus`, or to the
   * `<body>`. A navigation another one has aborted moves none, a
   * `focusReset: "manual"` one neither, and an element that has got the focus
   * since the navigation started keeps it, the one that had it before included
   * (measured on Chromium 159, Firefox 159 and WebKit 27.2, #3354).
   */
  private _resetFocus(): void {
    if (this.signal.aborted || this._manualFocus || this._focusMoved) {
      return;
    }

    const target = document.querySelector<HTMLElement>("[autofocus]");

    if (target) {
      target.focus();
    } else {
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }

  /**
   * The browser's own scroll when the handlers finish. An aborted navigation
   * gets none, and neither does a `scroll: "manual"` one.
   */
  _finish(): void {
    if (!this.signal.aborted && !this._manualScroll && !this._scrolled) {
      this.scroll();
    }
  }

  get _wasIntercepted(): boolean {
    return this._interceptHandlers.length > 0;
  }

  _abort(): void {
    this._abortController.abort();
  }
}

/** What a precommit handler gets: `redirect()` sets the URL the navigation commits. */
export class MockNavigationPrecommitController implements NavigationPrecommitController {
  private readonly _event: MockNavigateEvent;
  private readonly _from: string;
  private readonly _onRedirect: (url: string) => void;

  constructor(
    event: MockNavigateEvent,
    from: string,
    onRedirect: (url: string) => void,
  ) {
    this._event = event;
    this._from = from;
    this._onRedirect = onRedirect;
  }

  addHandler(handler: NavigationInterceptHandler): void {
    this._event.intercept({ handler });
  }

  redirect(url: string | URL): void {
    const resolved = new URL(url, this._from).href;

    if (!isSameOrigin(resolved, this._from)) {
      throw new DOMException(
        "The document cannot have its URL rewritten to the redirect's",
        "SecurityError",
      );
    }

    this._onRedirect(resolved);
  }
}

interface NavigationResult {
  committed: Promise<MockNavigationEntry>;
  finished: Promise<MockNavigationEntry>;
}

interface NavigationParams {
  navigationType: NavigationType;
  destinationUrl: string;
  destinationState: unknown;
  destinationKey?: string;
  destinationId?: string;
  destinationIndex?: number;
  canIntercept: boolean;
  userInitiated: boolean;
  info: unknown;
  hashChange: boolean;
  sameDocument: boolean;
  downloadRequest?: string;
  formData?: FormData;
  sourceElement?: Element | null;
}

export class MockNavigation implements Navigation {
  private _entries: MockNavigationEntry[];
  private _currentIndex: number;
  private _listeners: Map<string, Set<(evt: NavigateEvent) => void>>;
  private _ongoingAbortController: AbortController | null = null;

  activation: NavigationActivation | null = null;
  transition: NavigationTransition | null = null;

  oncurrententrychange:
    | ((this: Navigation, event: NavigationCurrentEntryChangeEvent) => unknown)
    | null = null;
  onnavigate: ((this: Navigation, event: NavigateEvent) => unknown) | null =
    null;
  onnavigatesuccess: ((this: Navigation, event: Event) => unknown) | null =
    null;
  onnavigateerror: ((this: Navigation, event: ErrorEvent) => unknown) | null =
    null;

  constructor(initialUrl = "http://localhost/") {
    const entry = new MockNavigationEntry(initialUrl, { index: 0 });

    this._entries = [entry];
    this._currentIndex = 0;
    this._listeners = new Map();
  }

  get currentEntry(): MockNavigationEntry | null {
    return this._entries[this._currentIndex] ?? null;
  }

  entries(): MockNavigationEntry[] {
    return [...this._entries];
  }

  get canGoBack(): boolean {
    return this._currentIndex > 0;
  }

  get canGoForward(): boolean {
    return this._currentIndex < this._entries.length - 1;
  }

  navigate(url: string, options?: NavigationNavigateOptions): NavigationResult {
    this._endLoad();

    return this._documentNavigation(url, options);
  }

  /**
   * The document stays while the next one loads, and a navigation a script
   * starts then ends the load. A traversal does in Chromium from the next task
   * on, in WebKit from the microtask after a script's call; one asked for
   * within the event of the load does in none. A replace does in WebKit
   * whenever it comes, and within that event in every engine (measured on
   * Chromium 159, Firefox 159 and WebKit 27.2).
   */
  private _endLoad(): void {
    if (this._loading) {
      this._loading = undefined;
      this._crossDocumentNavigations.pop();
    }
  }

  /**
   * A click on a link to `url`: the navigation `navigate()` makes, started by
   * the user from `link`, which the event reports as its `sourceElement`.
   */
  clickLink(url: string, link: Element): NavigationResult {
    return this._documentNavigation(url, undefined, link);
  }

  private _documentNavigation(
    url: string,
    options?: NavigationNavigateOptions,
    link?: Element,
  ): NavigationResult {
    const resolvedUrl = new URL(
      url,
      this.currentEntry?.url ?? "http://localhost/",
    ).href;
    const currentUrl = this.currentEntry?.url ?? "";
    const sameOrigin = isSameOrigin(resolvedUrl, currentUrl);
    const historyBehavior = options?.history ?? "auto";
    const state: unknown = options?.state;
    const info: unknown = options?.info;

    const isReplace =
      historyBehavior === "replace" ||
      (historyBehavior === "auto" && resolvedUrl === currentUrl);

    const navigationType: NavigationType = isReplace ? "replace" : "push";
    // A URL without a fragment loads a document, and its event reports no
    // change of the fragment (measured on Chromium 159 and Firefox 159; WebKit
    // 27.2 reports one).
    const sameDocument = isFragmentNavigation(currentUrl, resolvedUrl);

    return this._performNavigation({
      navigationType,
      destinationUrl: resolvedUrl,
      destinationState: state,
      canIntercept: sameOrigin,
      userInitiated: link !== undefined,
      info,
      hashChange: sameDocument && isHashChange(currentUrl, resolvedUrl),
      sameDocument,
      sourceElement: link ?? null,
    });
  }

  /**
   * `history.pushState()` by code outside the router: a same-document push the
   * browser commits whether or not a listener intercepts it.
   */
  historyPushState(url: string): NavigationResult {
    return this._historyNavigation("push", url);
  }

  /** `history.replaceState()` by code outside the router — see `historyPushState`. */
  historyReplaceState(url: string): NavigationResult {
    return this._historyNavigation("replace", url);
  }

  private _historyNavigation(
    navigationType: "push" | "replace",
    url: string,
  ): NavigationResult {
    const resolvedUrl = new URL(url, this.currentUrl).href;

    return this._performNavigation({
      navigationType,
      destinationUrl: resolvedUrl,
      destinationState: undefined,
      canIntercept: true,
      userInitiated: false,
      info: undefined,
      // The History API makes no fragment navigation: a write that changes the
      // fragment alone reports `hashChange` as `false`.
      hashChange: false,
      sameDocument: true,
    });
  }

  /**
   * A POST form submission to `url`, by a button of the form: the event reports
   * it as its `sourceElement`, and the form where a script submits it.
   */
  submitForm(url: string, formData: FormData): NavigationResult {
    const resolvedUrl = new URL(url, this.currentUrl).href;

    return this._performNavigation({
      navigationType: "push",
      destinationUrl: resolvedUrl,
      destinationState: undefined,
      canIntercept: isSameOrigin(resolvedUrl, this.currentUrl),
      userInitiated: true,
      info: undefined,
      hashChange: false,
      sameDocument: false,
      formData,
      sourceElement: document.createElement("button"),
    });
  }

  /**
   * A click on `<a href={url} download={filename}>`. Left to the browser, it
   * downloads and the document stays where it is.
   */
  download(url: string, filename = ""): void {
    const resolvedUrl = new URL(url, this.currentUrl).href;

    this._performNavigation({
      navigationType: "push",
      destinationUrl: resolvedUrl,
      destinationState: undefined,
      canIntercept: isSameOrigin(resolvedUrl, this.currentUrl),
      userInitiated: true,
      info: undefined,
      hashChange: false,
      sameDocument: false,
      downloadRequest: filename,
    });
  }

  traverseTo(key: string, options?: { info?: unknown }): NavigationResult {
    const targetIndex = this._entries.findIndex((entry) => entry.key === key);

    if (this._givesReturnsUp && this._leaving) {
      const committed = Promise.reject<MockNavigationEntry>(
        new DOMException("Given up for the load", "AbortError"),
      );
      const finished = Promise.reject<MockNavigationEntry>(
        new DOMException("Given up for the load", "AbortError"),
      );

      // Marked handled, as the browser does: see `_performNavigation`.
      finished.catch(() => undefined);

      return { committed, finished };
    }

    if (!this._givesReturnsUp || !this._loadOfElement) {
      this._endLoad();
    }

    // An unknown key returns rejected promises, nobody's handled — it does not
    // throw (measured on Chromium 153).
    if (targetIndex === -1) {
      const error = new DOMException(
        `Entry with key "${key}" not found in entries list`,
        "InvalidStateError",
      );

      return {
        committed: Promise.reject(error),
        finished: Promise.reject(error),
      };
    }

    if (this._deferTraversals) {
      return this._traverseOnNextTask(key, options?.info);
    }

    return this._performTraversal(targetIndex, false, options?.info);
  }

  /** The user's traversal over several entries, synchronous as `back()` is. */
  go(delta: number): NavigationResult {
    return this._performTraversal(this._currentIndex + delta, true);
  }

  back(): NavigationResult {
    if (this._currentIndex <= 0) {
      throw new DOMException("Cannot go back", "InvalidStateError");
    }

    return this._performTraversal(this._currentIndex - 1, true);
  }

  forward(): NavigationResult {
    if (this._currentIndex >= this._entries.length - 1) {
      throw new DOMException("Cannot go forward", "InvalidStateError");
    }

    return this._performTraversal(this._currentIndex + 1, true);
  }

  /**
   * A navigation the user makes in the browser, `make` being the call that
   * starts it: a link, a form, Back. The browser aborts the running one with
   * nothing on the stack: what that queues runs before the event of the new
   * one, and a timer it sets fires after (measured on Chromium 159, Firefox
   * 159 and WebKit 27.2). A bare call aborts and dispatches within the call,
   * as a script's `navigation.navigate()` or `location.assign()` does.
   */
  async byUser(make: () => unknown): Promise<void> {
    await new Promise<void>((resolve) => {
      this._startWithNothingOnTheStack(() => true, resolve);
    });
    make();
  }

  /** `window.stop()`: ends the running navigation, and nothing follows it. */
  stop(): void {
    this._ongoingAbortController?.abort();
    this._ongoingAbortController = null;
  }

  /**
   * Puts an entry of another document before the ones there are: a traversal
   * onto it leaves this document.
   */
  precededBy(url: string): void {
    this._entries.unshift(
      new MockNavigationEntry(url, { index: 0, sameDocument: false }),
    );

    for (const [index, entry] of this._entries.entries()) {
      entry._setIndex(index);
    }

    this._currentIndex += 1;
  }

  reload(): NavigationResult {
    const entry = this.currentEntry;

    if (!entry) {
      throw new DOMException("No current entry", "InvalidStateError");
    }

    return this._performNavigation({
      navigationType: "reload",
      destinationUrl: entry.url,
      destinationState: entry.getState(),
      canIntercept: true,
      userInitiated: false,
      info: undefined,
      hashChange: false,
      sameDocument: false,
    });
  }

  updateCurrentEntry(options: NavigationUpdateCurrentEntryOptions): void {
    const entry = this.currentEntry;

    if (entry) {
      entry._setState(options.state);
    }
  }

  addEventListener(
    type: string,
    fn: ((evt: NavigateEvent) => void) | EventListenerOrEventListenerObject,
  ): void {
    if (!this._listeners.has(type)) {
      this._listeners.set(type, new Set());
    }

    const handler = typeof fn === "function" ? fn : fn.handleEvent.bind(fn);
    const listeners = this._listeners.get(type);

    if (listeners) {
      listeners.add(handler);
    }
  }

  removeEventListener(
    type: string,
    fn: ((evt: NavigateEvent) => void) | EventListenerOrEventListenerObject,
  ): void {
    const handler = typeof fn === "function" ? fn : fn.handleEvent.bind(fn);

    this._listeners.get(type)?.delete(handler);
  }

  dispatchEvent(): boolean {
    return true;
  }

  get currentUrl(): string {
    return this.currentEntry?.url ?? "";
  }

  async goBack(): Promise<void> {
    if (this._currentIndex <= 0) {
      return;
    }

    const result = this._performTraversal(this._currentIndex - 1, true);

    await result.finished;
  }

  async goForward(): Promise<void> {
    if (this._currentIndex >= this._entries.length - 1) {
      return;
    }

    const result = this._performTraversal(this._currentIndex + 1, true);

    await result.finished;
  }

  reset(initialUrl = "http://localhost/"): void {
    entryCounter = 0;
    const entry = new MockNavigationEntry(initialUrl, { index: 0 });

    this._entries = [entry];
    this._currentIndex = 0;
    this._listeners.clear();
    this._ongoingAbortController = null;
    this._scrolls.length = 0;
    this._crossDocumentNavigations.length = 0;
    this._downloads.length = 0;
  }

  private _performTraversal(
    targetIndex: number,
    userInitiated: boolean,
    info?: unknown,
  ): NavigationResult {
    const target = this._entries[targetIndex];

    return this._performNavigation({
      navigationType: "traverse",
      destinationUrl: target.url,
      destinationState: target.getState(),
      destinationKey: target.key,
      destinationId: target.id,
      destinationIndex: target.index,
      canIntercept: target.sameDocument,
      userInitiated,
      info,
      hashChange: isHashChange(this.currentUrl, target.url),
      sameDocument: target.sameDocument,
    });
  }

  /**
   * The traversal commits a task after the call. A write in between lands on
   * the entry the browser still stands on; an entry a push removed aborts it.
   */
  private _traverseOnNextTask(key: string, info: unknown): NavigationResult {
    if (this._hangTraversals) {
      return {
        committed: new Promise(() => undefined),
        finished: new Promise(() => undefined),
      };
    }

    const landing = new Promise<NavigationResult>((resolve, reject) => {
      this._startWithNothingOnTheStack(
        () => this._entries.some((entry) => entry.key === key),
        () => {
          const index = this._entries.findIndex((entry) => entry.key === key);

          if (index === -1) {
            reject(new DOMException("The entry is gone", "AbortError"));
          } else {
            resolve(this._performTraversal(index, false, info));
          }
        },
      );
    });

    const committed = landing.then((result) => result.committed);
    const finished = landing.then((result) => result.finished);

    // `finished` is marked handled and `committed` is not, as the browser
    // does: see `_performNavigation`.
    finished.catch(() => undefined);

    return { committed, finished };
  }

  /**
   * The browser aborts the running navigation, if `aborts()`, and starts the
   * new one with the microtasks of the abort run in between (measured on
   * Chromium 159, Firefox 159 and WebKit 27.2, #3354).
   */
  private _startWithNothingOnTheStack(
    aborts: () => boolean,
    start: () => void,
  ): void {
    setTimeout(() => {
      if (aborts()) {
        this._ongoingAbortController?.abort();
      }
    }, 0);
    setTimeout(start, 0);
  }

  private _performNavigation(params: NavigationParams): NavigationResult {
    if (this._ongoingAbortController) {
      this._ongoingAbortController.abort();
      this._ongoingAbortController = null;
    }

    const abortController = new AbortController();

    this._ongoingAbortController = abortController;

    const isTraverse = params.navigationType === "traverse";
    const destination: NavigationDestination = {
      url: params.destinationUrl,
      key: isTraverse ? (params.destinationKey ?? "") : "",
      id: isTraverse ? (params.destinationId ?? "") : "",
      index: isTraverse ? (params.destinationIndex ?? -1) : -1,
      sameDocument: params.sameDocument,
      getState: () => structuredClone(params.destinationState),
    };

    const event = new MockNavigateEvent({
      navigationType: params.navigationType,
      destination,
      canIntercept: params.canIntercept,
      userInitiated: params.userInitiated,
      info: params.info,
      hashChange: params.hashChange,
      abortController,
      downloadRequest: params.downloadRequest ?? null,
      formData: params.formData ?? null,
      sourceElement: params.sourceElement ?? null,
      // A traversal without a user activation cannot be cancelled.
      cancelable: !isTraverse,
      precommitSupported: this._precommitSupported,
    });

    event._onScroll = () => {
      this._scrolls.push(this.currentUrl);
    };

    this._leaving = !params.sameDocument;
    this._dispatch(event);
    this._leaving = false;

    // A listener cancelled it: the browser aborts it and commits nothing
    // (measured on Chromium 159, Firefox 159 and WebKit 27.2).
    if (event.defaultPrevented) {
      this.stop();

      return { committed: PENDING, finished: PENDING };
    }

    // A precommit handler can redirect the navigation before it commits.
    let committedUrl = params.destinationUrl;

    const applyNavigation = (): MockNavigationEntry => {
      if (params.navigationType === "traverse") {
        const idx = this._entries.findIndex(
          (entry) => entry.key === params.destinationKey,
        );

        if (idx !== -1) {
          this._currentIndex = idx;
        }

        return this._entries[this._currentIndex];
      }

      // A reload keeps the entry it reloads.
      if (params.navigationType === "reload") {
        return this._entries[this._currentIndex];
      }

      if (params.navigationType === "replace") {
        const currentKey = this.currentEntry?.key ?? generateKey();
        const newEntry = new MockNavigationEntry(committedUrl, {
          key: currentKey,
          state: params.destinationState,
          index: this._currentIndex,
        });

        this._entries[this._currentIndex] = newEntry;

        return newEntry;
      }

      this._entries = this._entries.slice(0, this._currentIndex + 1);
      const newEntry = new MockNavigationEntry(committedUrl, {
        state: params.destinationState,
        index: this._entries.length,
      });

      this._entries.push(newEntry);
      this._currentIndex = this._entries.length - 1;

      return newEntry;
    };

    if (event._wasIntercepted) {
      const committedPromise = event._hasPrecommitHandlers
        ? this._commitAfterPrecommit(event, applyNavigation, (url) => {
            committedUrl = url;
          })
        : new Promise<MockNavigationEntry>((resolve, reject) => {
            try {
              resolve(applyNavigation());
            } catch (error) {
              // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- re-throwing caught error
              reject(error);
            }
          });

      const finish = async (
        entry: MockNavigationEntry,
      ): Promise<MockNavigationEntry> => {
        try {
          await event._runHandlers();

          // A newer navigation that aborted this one owns the slot.
          if (this._ongoingAbortController === abortController) {
            this._ongoingAbortController = null;
          }

          event._finish();

          return entry;
        } catch (error) {
          // The commit stands: a rejected handler does not move the URL or
          // the entry back (measured on Chromium 153, #2740).
          event._abort();

          throw error;
        }
      };
      const finishedPromise =
        this._handlersWithinCall && !event._hasPrecommitHandlers
          ? finish(this._entries[this._currentIndex])
          : committedPromise.then(finish);

      // `finished` is marked handled, as the browser does: a refused
      // navigation nobody awaits fires `navigateerror` and no
      // `unhandledrejection` (measured on Chromium 153). `committed` is not:
      // a navigation cancelled before its commit is reported unless its
      // caller takes the rejection (measured on Chromium 153, Firefox 155
      // and WebKit 26.6, #2877).
      finishedPromise.catch(() => undefined);

      return { committed: committedPromise, finished: finishedPromise };
    }

    // Under async dispatch no listener has run yet, so the navigation is
    // applied in this document whatever a listener later decides.
    const left = this._asyncDispatch
      ? undefined
      : this._leaveDocument(params, applyNavigation, abortController.signal);

    if (left) {
      return left;
    }

    const entry = applyNavigation();

    this._ongoingAbortController = null;

    // A traversal nobody intercepts: the browser restores the position of its
    // entry, unless the page declares that it does.
    if (isTraverse && history.scrollRestoration !== "manual") {
      this._scrolls.push(this.currentUrl);
    }

    return {
      committed: Promise.resolve(entry),
      finished: Promise.resolve(entry),
    };
  }

  /**
   * A navigation with precommit handlers commits once they settle, at the URL
   * one of them redirected it to: a microtask after the call that started it
   * at the earliest, `history.pushState()` included. A handler that rejects
   * cancels the navigation, and so does a newer navigation that starts before
   * the commit (measured on Chromium 153, Firefox 155 and WebKit 26.6, #2751).
   */
  private async _commitAfterPrecommit(
    event: MockNavigateEvent,
    applyNavigation: () => MockNavigationEntry,
    redirect: (url: string) => void,
  ): Promise<MockNavigationEntry> {
    try {
      await event._runPrecommitHandlers(
        new MockNavigationPrecommitController(event, this.currentUrl, redirect),
      );
    } catch (error) {
      event._abort();

      throw error;
    }

    if (event.signal.aborted) {
      throw new DOMException("The navigation was aborted", "AbortError");
    }

    return applyNavigation();
  }

  private _dispatch(event: MockNavigateEvent): void {
    if (this._asyncDispatch) {
      // Safari 26.2 WKWebView (#580): the event arrives on a later task, to
      // the listeners registered then, after the navigation has committed. A
      // listener that intercepts it still has its handlers run.
      setTimeout(() => {
        for (const fn of this._listeners.get("navigate") ?? []) {
          fn(event);
        }

        if (event._wasIntercepted) {
          void event._runHandlers().then(
            () => {
              event._finish();
            },
            () => {
              event._abort();
            },
          );
        }
      }, 0);

      return;
    }

    const listeners = this._listeners.get("navigate");

    if (!listeners) {
      return;
    }

    for (const fn of listeners) {
      fn(event);
    }
  }

  /**
   * What the browser does with a navigation no listener intercepted, when that
   * takes it out of this document's hands: a download, which keeps the
   * document, or a load of a new one. `undefined` for a same-document
   * navigation, which the caller applies in place.
   */
  private _leaveDocument(
    params: NavigationParams,
    applyNavigation: () => MockNavigationEntry,
    signal: AbortSignal,
  ): NavigationResult | undefined {
    if (params.downloadRequest !== undefined) {
      this._ongoingAbortController = null;

      // A write within the download's own event cancels the download, and a
      // traversal, which starts later, does not (measured on Chromium 159,
      // Firefox 159 and WebKit 27.2).
      if (!signal.aborted) {
        this._downloads.push(params.destinationUrl);
      }

      return { committed: PENDING, finished: PENDING };
    }

    if (params.sameDocument) {
      return undefined;
    }

    if (this._loadsNothing) {
      if (!this._abortsLeft) {
        this._ongoingAbortController = null;
      }

      return { committed: PENDING, finished: PENDING };
    }

    this._ongoingAbortController = null;

    // A write within its event has taken its place.
    if (!signal.aborted) {
      this._crossDocumentNavigations.push(params.destinationUrl);
      this._loading = applyNavigation;
      this._loadOfElement = params.sourceElement != null;
    }

    if (params.canIntercept && this._strictIntercept) {
      throw new DOMException(
        "Navigate event was not intercepted — Chromium would perform a cross-document navigation",
        "InvalidStateError",
      );
    }

    // The session history keeps the entry. The old document, with every promise
    // it holds, goes, so these never settle.
    if (this._deferTraversals) {
      this._arriveIn(LOAD_TASKS, applyNavigation);
    } else {
      applyNavigation();
    }

    return { committed: PENDING, finished: PENDING };
  }

  /**
   * The new document comes `tasks` tasks from now with its entry, unless
   * something ends its load.
   */
  private _arriveIn(tasks: number, load: () => MockNavigationEntry): void {
    setTimeout(() => {
      if (this._loading !== load) {
        return;
      }

      if (tasks > 1) {
        this._arriveIn(tasks - 1, load);
      } else {
        this._loading = undefined;
        load();
      }
    }, 0);
  }

  /** Applies the load under way: the document it brings has not come yet. */
  private _loading: (() => MockNavigationEntry) | undefined;
  /** Whether an element, a link or a form, has started that load. */
  private _loadOfElement = false;
  /** Whether the event of a navigation to another document is under way. */
  private _leaving = false;
  private _givesReturnsUp = false;
  private _loadsNothing = false;
  private _abortsLeft = false;
  private _strictIntercept = false;
  private _precommitSupported = true;
  private readonly _scrolls: string[] = [];
  private readonly _crossDocumentNavigations: string[] = [];
  private readonly _downloads: string[] = [];
  private _asyncDispatch = false;

  private _handlersWithinCall = false;
  private _deferTraversals = false;
  private _hangTraversals = false;

  /**
   * Make a cross-document navigation that no listener intercepted although it
   * could (`canIntercept: true`) throw `InvalidStateError` from the call site,
   * so a test sees the #518 failure where it happens.
   */
  enableStrictIntercept(): void {
    this._strictIntercept = true;
  }

  /**
   * Opt in to late navigate-event delivery — the event arrives on a later
   * task, after `nav.navigate(...)` has returned and the navigation has
   * committed, as in Safari 26.2 WKWebView (#580); a listener that intercepts
   * it has its handlers run. Used to verify the plugin tells its own
   * navigations by `event.info`, not by when an event arrives: a flag raised
   * around the call is lowered by then. Not compatible with
   * `enableStrictIntercept()`: the sync intercept check would run before the
   * late listener fires.
   */
  enableAsyncDispatch(): void {
    this._asyncDispatch = true;
  }

  /**
   * `traverseTo()` commits a task after the call, as a browser does (measured
   * on Chromium 153, Firefox 155 and WebKit 26.6). `back()` and `forward()`
   * stay synchronous: they stand for the user's traversal, which starts the
   * scenario. A load takes its time as well: the document it brings, and its
   * entry, come some tasks later.
   */
  deferTraversals(): void {
    this._deferTraversals = true;
  }

  /**
   * A deferred `traverseTo()` never commits and neither of its promises
   * settles: a traversal onto another document that loads nothing, or one a
   * push in its task strands in Firefox (measured on Firefox 155).
   */
  hangTraversals(): void {
    this._hangTraversals = true;
  }

  /**
   * A browser without precommit handlers — Safari before 27.3, Chromium
   * before 141 (MDN): `intercept()` ignores `precommitHandler`.
   */
  disablePrecommit(): void {
    this._precommitSupported = false;
  }

  /**
   * Handlers run within the call that starts a navigation without precommit
   * handlers, as in the browser (measured on Chromium 153, Firefox 155 and
   * WebKit 26.6). By default the mock runs them a microtask later, past the
   * router notification a call can be made from.
   */
  runHandlersWithinCall(): void {
    this._handlersWithinCall = true;
  }

  /**
   * No load brings a page from now on: a `mailto:` link, a file or a 204 the
   * server answers with. The document stays with its entries, and in Firefox
   * and WebKit nothing tells it so; Chromium aborts the event of such a
   * navigation when the next one starts (measured on Chromium 159, Firefox 159
   * and WebKit 27.2).
   */
  loadNothing(): void {
    this._loadsNothing = true;
  }

  /**
   * Chromium: the signal of a navigation left to the browser that has loaded
   * nothing is aborted when the next one starts, or on a stop (measured on
   * Chromium 159). Firefox and WebKit abort none.
   */
  abortLeftNavigations(): void {
    this._abortsLeft = true;
  }

  /**
   * WebKit: a `traverseTo()` within the event of a navigation to another
   * document is given up for it: `committed` rejects, and no event comes. One
   * on the next task goes, and ends the load only when no element has started
   * it, as `location.assign()` does (measured on WebKit 27.2).
   */
  giveReturnsUp(): void {
    this._givesReturnsUp = true;
  }

  /**
   * URLs this document was left for: cross-document navigations no listener
   * intercepted and nothing ended before the new document came.
   */
  get crossDocumentNavigations(): readonly string[] {
    return this._crossDocumentNavigations;
  }

  /** URLs of `download()` clicks no listener intercepted. */
  get downloads(): readonly string[] {
    return this._downloads;
  }

  /**
   * The document's URL each time the browser applied a navigation's scroll:
   * when its handlers finished, on `event.scroll()` (#2751), or as it committed
   * a traversal no listener intercepted.
   */
  get scrolls(): readonly string[] {
    return this._scrolls;
  }
}
