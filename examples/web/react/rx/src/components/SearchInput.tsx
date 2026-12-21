import { useNavigator } from "@real-router/react";
import { debounceTime, filter, RxObservable } from "@real-router/rx";
import { useEffect, useRef, useState } from "react";

import { queryOf } from "../params";

import type { JSX } from "react";

// Typing navigates once the user pauses for this long.
const SEARCH_DEBOUNCE_MS = 300;

interface SearchInputProps {
  /** The `?q` of the URL. */
  q: string;
}

export function SearchInput({ q }: Readonly<SearchInputProps>): JSX.Element {
  const navigator = useNavigator();
  const inputRef = useRef<HTMLInputElement>(null);

  // The input shows what is typed; the URL's `q` follows after the pause.
  const [draft, setDraft] = useState(q);

  useEffect(() => {
    setDraft(q);
  }, [q]);

  // The input's own events as a stream, read once typing pauses. A new `q` —
  // this input's navigation, Back, Forward or a link — subscribes again, and
  // the unsubscribe drops a value still waiting on the pause.
  useEffect(() => {
    const input = inputRef.current;

    if (input === null) {
      return;
    }

    const typed$ = new RxObservable<string>((observer) => {
      const onInput = (): void => {
        observer.next?.(input.value);
      };

      input.addEventListener("input", onInput);

      return () => {
        input.removeEventListener("input", onInput);
      };
    });

    const subscription = typed$
      .pipe(
        debounceTime(SEARCH_DEBOUNCE_MS),
        filter((value) => value !== queryOf(navigator.getState())),
      )
      .subscribe((value) => {
        // The first query pushes an entry, so Back returns to the list
        // without it; every edit after that replaces the entry.
        void navigator.navigate("users", {}, value ? { q: value } : {}, {
          replace: navigator.getState()?.search.q !== undefined,
        });
      });

    return () => {
      subscription.unsubscribe();
    };
  }, [navigator, q]);

  return (
    <div className="form-group">
      <label htmlFor="search-input">Search</label>
      <input
        ref={inputRef}
        id="search-input"
        type="search"
        value={draft}
        placeholder="Name or role…"
        onChange={(event) => {
          setDraft(event.target.value);
        }}
      />
    </div>
  );
}
