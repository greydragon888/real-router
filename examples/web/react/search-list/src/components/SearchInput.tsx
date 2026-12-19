import { useNavigator } from "@real-router/react";
import { useEffect, useRef, useState } from "react";

import type { JSX } from "react";

// Typing navigates once the user pauses for this long.
const SEARCH_DEBOUNCE_MS = 300;

interface SearchInputProps {
  /** The `?q` of the URL. */
  q: string;
}

export function SearchInput({ q }: Readonly<SearchInputProps>): JSX.Element {
  const navigator = useNavigator();

  // The input shows what is typed; the URL's `q` follows after the pause.
  const [draft, setDraft] = useState(q);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // A new `q` — this input's own navigation, Back/Forward or a link — shows
  // in the input and drops a navigation still waiting on the debounce.
  useEffect(() => {
    setDraft(q);

    return () => {
      clearTimeout(timer.current);
    };
  }, [q]);

  const search = (value: string): void => {
    const current = navigator.getState()?.search ?? {};

    if (value === (current.q ?? "")) {
      return;
    }

    // The first query pushes an entry, so Back returns to the list without
    // it; every edit after that replaces the entry. A new query starts on
    // its first page.
    void navigator.navigate(
      "products",
      {},
      { ...current, q: value || undefined, page: 1 },
      { replace: current.q !== undefined },
    );
  };

  return (
    <div className="form-group">
      <label htmlFor="search-input">Search</label>
      <input
        id="search-input"
        type="search"
        value={draft}
        placeholder="Name or description…"
        onChange={(event) => {
          const value = event.target.value;

          setDraft(value);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            search(value);
          }, SEARCH_DEBOUNCE_MS);
        }}
      />
    </div>
  );
}
