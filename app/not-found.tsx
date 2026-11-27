import type { Metadata } from "next";
import Link from "next/link";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `Page not found: ${SITE_NAME}`,
  description: "That link does not open a page on this site.",
};

export default function NotFound() {
  return (
    <main className="mx-auto max-w-2xl space-y-8 px-4 py-6 text-[15px] leading-relaxed text-neutral-800 md:py-10 dark:text-neutral-200">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm text-blue-700 dark:text-blue-300">
        ← Back to the map
      </Link>
      <header className="space-y-2">
        <p className="text-sm font-semibold">{SITE_NAME}</p>
        <h1 className="text-2xl font-semibold leading-tight">Page not found</h1>
        <p>That link does not open a page on this site.</p>
      </header>
    </main>
  );
}
