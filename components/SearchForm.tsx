"use client";

import { useRef, useState } from "react";
import type { GeocodeResult } from "@/lib/geocode";
import { approximateNote, isMac, locateDevice, locationBlocker, locationErrorMessage } from "@/lib/locate";

type Props = { onResult: (result: GeocodeResult) => void; onLocate: (lat: number, lon: number) => void };

export default function SearchForm({ onResult, onLocate }: Props) {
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
    <form role="search" onSubmit={submit} className="flex flex-wrap gap-2">
      <label htmlFor="address" className="sr-only">
        Northern Virginia address
      </label>
      <input
        id="address"
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="street-address"
        placeholder="Street address, city or ZIP"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        className="min-h-11 min-w-0 flex-1 rounded-xl md:basis-full border border-neutral-300 bg-white px-3 text-base outline-none placeholder:text-neutral-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/30 dark:border-neutral-700 dark:bg-neutral-900"
      />
      <button
        type="submit"
        disabled={loading}
        className="min-h-11 shrink-0 rounded-xl bg-blue-700 md:flex-1 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
      >
        {loading ? "Searching…" : "Search"}
      </button>
      <button
        type="button"
        onClick={locate}
        disabled={locating}
        aria-label={locating ? "Finding your location" : "Use my location"}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center md:flex-1 justify-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-2.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-60 sm:px-3 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className={`size-5 shrink-0 ${locating ? "animate-pulse motion-reduce:animate-none" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </svg>
        <span className="hidden sm:inline">{locating ? "Locating…" : "Use my location"}</span>
      </button>
      {note && <p className="basis-full text-xs text-neutral-500 dark:text-neutral-400">{note}</p>}
    </form>
  );
}
