"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import {
  approximateNote,
  isMac,
  locateDevice,
  locationBlocker,
  locationErrorMessage,
  openingAction,
  readGeolocationPermission,
  type GeolocationPermissionState,
} from "@/lib/locate";
import Tooltip from "./Tooltip";
import WelcomeModal from "./WelcomeModal";
import {
  SUGGEST_DEBOUNCE_MS,
  SUGGEST_MIN_CHARS,
  choiceForSubmit,
  fetchSuggestions,
  normalizeSuggestQuery,
  suggestionAfterMiss,
  type SuggestBias,
  type Suggestion,
} from "@/lib/suggest";

type Props = {
  address: string;
  onAddressChange: (address: string) => void;
  /** Resolve the typed text. The suggestion is only for when that resolution misses. */
  onSubmit: (fallback: Suggestion | null) => void;
  /** An address search is running. */
  loading: boolean;
  onLocate: (lat: number, lon: number) => void;
  /** The geolocated point is the result on screen. */
  usingLocation: boolean;
  /** Ask for the device location once, the same way the button does. */
  autoLocate: boolean;
  /** Bumps when a search, a shared link, or a cleared result takes over. */
  searchGeneration: () => number;
  /** Map center, or the device position when location was already allowed. */
  bias: SuggestBias;
  /** A suggestion was chosen; its coordinates are the search. */
  onPick: (suggestion: Suggestion) => void;
  /** Buttons at the start and end of the bar. */
  start?: ReactNode;
  end?: ReactNode;
};

const iconShape =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60 motion-reduce:transition-none";

/** Warm paper wash an icon button shows on hover. The pressed location button keeps it. */
const iconHighlight = "bg-neutral-100 text-neutral-900 dark:bg-neutral-800 dark:text-neutral-50";
const iconHighlightHover = "hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-50";

export const iconButton = `${iconShape} text-neutral-600 dark:text-neutral-300 ${iconHighlightHover}`;

/** The hover wash, held while the result is the device location. */
const locateActive = `${iconShape} ${iconHighlight} ${iconHighlightHover}`;

/** Survives a strict-mode remount so the automatic request happens once per page load. */
let autoAttempted = false;

/** A floating search bar: address, Search and Use my location, plus whatever the caller puts at either end. */
export default function SearchForm({
  address,
  onAddressChange,
  onSubmit,
  loading,
  onLocate,
  usingLocation,
  autoLocate,
  searchGeneration,
  bias,
  onPick,
  start,
  end,
}: Props) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const inflight = useRef<{ query: string; promise: Promise<Suggestion[]> } | null>(null);
  const [locating, setLocating] = useState(false);
  // The status line is for a click. An automatic try only marks the button, so a failure doesn't move the map.
  const [announce, setAnnounce] = useState(false);
  const locatingRef = useRef(false);
  const [note, setNote] = useState<string | null>(null);
  // Enter was pressed and the suggestion list it needs is still on its way: the search has started from the reader's
  // side even though the lookup hasn't, so it shows as searching.
  const [resolving, setResolving] = useState(false);
  const busy = loading || resolving;
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [suggestionsFor, setSuggestionsFor] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [dismissed, setDismissed] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [welcomeDismissedThisSession, setWelcomeDismissedThisSession] = useState(false);
  // The address we just picked, so filling it in doesn't immediately open the list again.
  const held = useRef<string | null>(null);
  const locateButton = useRef<HTMLButtonElement>(null);
  /** Set when a reader's own tap on Use my location fails, so focus can go back to the button once it is enabled again. */
  const refocusLocate = useRef(false);
  // Suggestions belong to an edit in progress. A shared link and a finished search fill the box without opening the list over the result.
  const editing = useRef(false);

  useEffect(() => {
    const query = normalizeSuggestQuery(address);
    if (held.current && query !== held.current) held.current = null;
    if (!editing.current || query.length < SUGGEST_MIN_CHARS || query === held.current) {
      setSuggestions([]);
      setSuggestionsFor(null);
      setOpen(false);
      setActive(-1);
      return;
    }
    // Hide the previous query's rows until this one comes back, so Enter can't pick a stale address.
    setSuggestions([]);
    setSuggestionsFor(null);
    setOpen(false);
    setActive(-1);
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      const promise = fetchSuggestions(query, bias, ctrl.signal);
      inflight.current = { query, promise };
      void promise.then((next) => {
        if (inflight.current?.promise === promise) inflight.current = null;
        if (ctrl.signal.aborted || !editing.current) return;
        setSuggestions(next);
        setSuggestionsFor(query);
        setActive(-1);
        setDismissed(false);
        setOpen(next.length > 0);
      });
    }, SUGGEST_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [address, bias]);

  function pick(suggestion: Suggestion) {
    editing.current = false;
    held.current = suggestion.address;
    setOpen(false);
    setSuggestions([]);
    setSuggestionsFor(null);
    setActive(-1);
    onAddressChange(suggestion.address);
    onPick(suggestion);
  }

  function suggestionsNow(query: string): Promise<Suggestion[]> {
    const pending = inflight.current;
    if (pending?.query === query) return pending.promise;
    return fetchSuggestions(query, bias);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const query = normalizeSuggestQuery(address);
    let list = suggestions;
    let listFor = suggestionsFor;
    // Enter before the list arrives should search, not report a miss for an empty list.
    const waiting = editing.current && query.length >= SUGGEST_MIN_CHARS && listFor !== query;
    if (waiting) {
      editing.current = false;
      setOpen(false);
      setResolving(true);
      try {
        list = await suggestionsNow(query);
      } finally {
        setResolving(false);
      }
      listFor = query;
      if (normalizeSuggestQuery(address) !== query) return;
    }
    editing.current = false;
    setOpen(false);
    setNote(null);
    const input = { query: address, suggestionsFor: listFor, suggestions: list, activeIndex: active, dismissed: waiting ? false : dismissed };
    const choice = choiceForSubmit(input);
    if (choice.source === "suggestion") {
      pick(choice.suggestion);
      return;
    }
    onSubmit(suggestionAfterMiss(input));
  }

  function clearQuery() {
    editing.current = false;
    held.current = null;
    setSuggestions([]);
    setSuggestionsFor(null);
    setOpen(false);
    setActive(-1);
    setDismissed(false);
    onAddressChange("");
    inputRef.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      if (!open) {
        // With the list already closed, a second Escape drops the draft, so the result under it comes back.
        if (address) {
          e.preventDefault();
          clearQuery();
        }
        return;
      }
      e.preventDefault();
      setOpen(false);
      setActive(-1);
      setDismissed(true);
      return;
    }
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || suggestions.length === 0) return;
    e.preventDefault();
    setDismissed(false);
    setOpen(true);
    setActive((i) => (e.key === "ArrowDown" ? (i + 1) % suggestions.length : i <= 0 ? suggestions.length - 1 : i - 1));
  }

  useEffect(() => {
    if (locating || !refocusLocate.current) return;
    refocusLocate.current = false;
    // Only when nothing else took focus meanwhile.
    if (document.activeElement === document.body || document.activeElement === null) locateButton.current?.focus();
  }, [locating]);

  async function locate(quiet = false) {
    if (locatingRef.current) return;
    const token = searchGeneration();
    const blocker = locationBlocker({ isSecureContext: window.isSecureContext, hasGeolocation: "geolocation" in navigator });
    if (blocker) {
      if (!quiet) setNote(blocker);
      return;
    }
    locatingRef.current = true;
    setLocating(true);
    setAnnounce(!quiet);
    setNote(null);
    setOpen(false);
    try {
      const pos = await locateDevice(navigator.geolocation);
      if (quiet && token !== searchGeneration()) return;
      setNote(approximateNote(pos.coords.accuracy));
      onLocate(pos.coords.latitude, pos.coords.longitude);
    } catch (err) {
      // An automatic try that is denied, times out, or fails keeps the default map and stays silent.
      if (!quiet) {
        setNote(locationErrorMessage((err as GeolocationPositionError).code, isMac(navigator)));
        // The button was disabled while locating, which drops focus to the page. A keyboard reader picks up here.
        refocusLocate.current = true;
      }
    } finally {
      locatingRef.current = false;
      setLocating(false);
    }
  }

  // Permission is read outside the click path. setState waits for that answer, and only one try is kept.
  const onAutoPermission = useEffectEvent((permission: GeolocationPermissionState, token: number, stillCurrent: () => boolean) => {
    if (!stillCurrent() || token !== searchGeneration()) return;
    const action = openingAction({
      hasSharedPlace: false,
      permission,
      dismissedThisSession: welcomeDismissedThisSession,
      attempted: autoAttempted,
    });
    if (action === "locate") {
      autoAttempted = true;
      void locate(true);
    } else if (action === "welcome") {
      setWelcomeOpen(true);
    }
  });

  const readToken = useEffectEvent(() => searchGeneration());
  useEffect(() => {
    if (!autoLocate) return;
    let cancel = false;
    const token = readToken();
    void readGeolocationPermission(navigator.permissions).then((permission) => {
      if (cancel) return;
      onAutoPermission(permission, token, () => !cancel);
    });
    return () => {
      cancel = true;
    };
  }, [autoLocate, welcomeDismissedThisSession]);

  const expanded = open && suggestions.length > 0;

  return (
    <div className="pointer-events-auto relative z-30">
      <form
        role="search"
        onSubmit={submit}
        className="flex h-13 items-center rounded-full bg-white px-1 shadow-[0_1px_2px_rgba(0,0,0,0.12),0_6px_20px_-4px_rgba(0,0,0,0.18)] ring-1 ring-black/5 focus-within:ring-2 focus-within:ring-blue-600/60 dark:bg-neutral-900 dark:ring-white/10"
      >
        {start}
        <label htmlFor="address" className="sr-only">
          US street address
        </label>
        <input
          id="address"
          role="combobox"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
          ref={inputRef}
          placeholder="Search address here"
          value={address}
          onChange={(e) => {
            editing.current = true;
            onAddressChange(e.target.value);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => {
            if (!dismissed && suggestions.length > 0) setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          className="search-input h-11 min-w-0 flex-1 bg-transparent px-2 text-base outline-none placeholder:text-neutral-500 dark:placeholder:text-neutral-400"
        />
        {address && (
          <button type="button" onClick={clearQuery} aria-label="Clear address" className={iconButton}>
            <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
        <Tooltip label={busy ? "Searching…" : "Search"}>
          <button type="submit" disabled={busy} aria-label={busy ? "Searching…" : "Search"} className={iconButton}>
            {busy ? (
              // A turning ring, not a fading icon: a grey magnifier reads as disabled, not busy.
              <svg aria-hidden viewBox="0 0 24 24" className="size-5 animate-spin motion-reduce:animate-none" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <circle cx="12" cy="12" r="8" className="opacity-25" />
                <path d="M20 12a8 8 0 0 0-8-8" />
              </svg>
            ) : (
              <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="11" cy="11" r="6.5" />
                <path d="M16 16l4.5 4.5" />
              </svg>
            )}
          </button>
        </Tooltip>
        <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-neutral-200 dark:bg-neutral-700" />
        <Tooltip label={locating ? "Finding your location" : "Use my location"}>
          <button
            ref={locateButton}
            type="button"
            onClick={() => void locate()}
            disabled={locating}
            aria-pressed={usingLocation}
            aria-label={locating ? "Finding your location" : "Use my location"}
            className={usingLocation ? locateActive : `${iconButton} text-blue-700 dark:text-blue-300`}
          >
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              className={`size-5 ${locating ? "animate-pulse motion-reduce:animate-none" : ""}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
            </svg>
          </button>
        </Tooltip>
        {end}
      </form>
      {expanded && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Address suggestions"
          className="absolute top-full right-0 left-0 z-30 mt-2 overflow-hidden rounded-2xl bg-white py-1 shadow-[0_1px_2px_rgba(0,0,0,0.12),0_8px_24px_-6px_rgba(0,0,0,0.28)] ring-1 ring-black/5 dark:bg-neutral-900 dark:ring-white/10"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(s)}
              className={`flex min-h-11 cursor-pointer flex-col justify-center px-4 py-2 ${i === active ? "bg-neutral-100 dark:bg-neutral-800" : ""}`}
            >
              <span className="truncate text-sm font-medium">{s.primary}</span>
              {s.secondary && <span className="truncate text-xs text-neutral-500 dark:text-neutral-400">{s.secondary}</span>}
            </li>
          ))}
        </ul>
      )}
      {welcomeOpen && (
        <WelcomeModal
          onExplore={() => {
            setWelcomeOpen(false);
            setWelcomeDismissedThisSession(true);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
          onFind={() => {
            setWelcomeOpen(false);
            setWelcomeDismissedThisSession(true);
            requestAnimationFrame(() => inputRef.current?.focus());
            void locate();
          }}
        />
      )}
      {/* A running search shows in the button and in the card under the bar, so the pill is for location and notes. */}
      {((locating && announce) || resolving || note) && (
        <p
          role="status"
          className="mt-2 w-fit max-w-full rounded-full bg-white px-3 py-1.5 text-xs text-neutral-600 shadow-md ring-1 ring-black/5 dark:bg-neutral-900 dark:text-neutral-300 dark:ring-white/10"
        >
          {locating && announce ? "Finding your location…" : resolving ? "Searching…" : note}
        </p>
      )}
    </div>
  );
}
