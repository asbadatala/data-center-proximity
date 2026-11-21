"use client";

import { useState } from "react";
import type { GeocodeResult } from "@/lib/geocode";

type Props = { onResult: (result: GeocodeResult) => void };

export default function SearchForm({ onResult }: Props) {
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/geocode?address=${encodeURIComponent(address)}`);
      onResult((await res.json()) as GeocodeResult);
    } catch {
      onResult({ status: "unavailable", message: "Couldn't reach the search service. Check your connection and try again." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <form role="search" onSubmit={submit} className="flex gap-2">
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
        className="min-h-11 min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/30"
      />
      <button
        type="submit"
        disabled={loading}
        className="min-h-11 shrink-0 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
      >
        {loading ? "Searching…" : "Search"}
      </button>
    </form>
  );
}
