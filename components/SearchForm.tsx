"use client";

import { useRef, useState, type ReactNode } from "react";
import type { GeocodeResult } from "@/lib/geocode";
import { approximateNote, isMac, locateDevice, locationBlocker, locationErrorMessage } from "@/lib/locate";

type Props = {
  onResult: (result: GeocodeResult) => void;
  onLocate: (lat: number, lon: number) => void;
  /** Buttons at the start and end of the bar. */
  start?: ReactNode;
  end?: ReactNode;
};

export const iconButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60 motion-reduce:transition-none dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-50";

/** A floating search bar: address, Search and Use my location, plus whatever the caller puts at either end. */
export default function SearchForm({ onResult, onLocate, start, end }: Props) {
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const locatingRef = useRef(false);
  const [note, setNote] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setNote(null);
    try {
      const res = await fetch(`/api/geocode?address=${encodeURIComponent(address)}`);
      onResult((await res.json()) as GeocodeResult);
    } catch {
      onResult({ status: "unavailable", message: "Couldn't reach the search service. Check your connection and try again." });
    } finally {
      setLoading(false);
    }
  }

  async function locate() {
    if (locatingRef.current) return;
    const blocker = locationBlocker({ isSecureContext: window.isSecureContext, hasGeolocation: "geolocation" in navigator });
    if (blocker) return onResult({ status: "unavailable", message: blocker });
    locatingRef.current = true;
    setLocating(true);
    setNote(null);
    try {
      const pos = await locateDevice(navigator.geolocation);
      setNote(approximateNote(pos.coords.accuracy));
      onLocate(pos.coords.latitude, pos.coords.longitude);
    } catch (err) {
      onResult({ status: "unavailable", message: locationErrorMessage((err as GeolocationPositionError).code, isMac(navigator)) });
    } finally {
      locatingRef.current = false;
      setLocating(false);
    }
  }

  return (
    <div className="pointer-events-auto">
      <form
        role="search"
        onSubmit={submit}
        className="flex h-13 items-center rounded-full bg-white px-1 shadow-[0_1px_2px_rgba(0,0,0,0.12),0_6px_20px_-4px_rgba(0,0,0,0.18)] ring-1 ring-black/5 focus-within:ring-2 focus-within:ring-blue-600/60 dark:bg-neutral-900 dark:ring-white/10"
      >
        {start}
        <label htmlFor="address" className="sr-only">
          Northern Virginia address
        </label>
        <input
          id="address"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="street-address"
          placeholder="Search an address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="h-11 min-w-0 flex-1 bg-transparent px-2 text-base outline-none placeholder:text-neutral-500 dark:placeholder:text-neutral-400"
        />
        <button type="submit" disabled={loading} aria-label={loading ? "Searching…" : "Search"} className={iconButton}>
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className={`size-5 ${loading ? "animate-pulse motion-reduce:animate-none" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
        </button>
        <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-neutral-200 dark:bg-neutral-700" />
        <button
          type="button"
          onClick={locate}
          disabled={locating}
          aria-label={locating ? "Finding your location" : "Use my location"}
          title="Use my location"
          className={`${iconButton} text-blue-700 dark:text-blue-300`}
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
        {end}
      </form>
      {note && (
        <p className="mt-2 w-fit rounded-full bg-white/95 px-3 py-1.5 text-xs text-neutral-600 shadow-md ring-1 ring-black/5 backdrop-blur dark:bg-neutral-900/95 dark:text-neutral-300 dark:ring-white/10">
          {note}
        </p>
      )}
    </div>
  );
}
