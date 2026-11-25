import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { formatDate } from "@/lib/format";
import {
  NEWS_TOPICS,
  TOPIC_LABELS,
  TYPE_LABELS,
  filterNews,
  formatGeography,
  newsFilterHref,
  newsItems,
  selectedTopics,
  sortNewsNewestFirst,
  toggleTopic,
} from "@/lib/news";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `News and research: ${SITE_NAME}`,
  description: "Reporting and research on upsides and downsides of living near data centers, with each source linked.",
  alternates: { canonical: "/news" },
};

const linkClass = "text-blue-700 underline underline-offset-2 dark:text-blue-300";

export default function NewsPage({ searchParams }: { searchParams: Promise<{ topic?: string | string[] }> }) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-6 text-[15px] leading-relaxed text-neutral-800 md:py-10 dark:text-neutral-200">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm text-blue-700 dark:text-blue-300">
        ← Back to the map
      </Link>
      <header className="mt-4 space-y-2">
        <p className="text-sm font-semibold">{SITE_NAME}</p>
        <h1 className="text-2xl font-semibold leading-tight">News and research</h1>
        <p>
          This page collects reporting and research on both upsides and downsides of living near data centers. Each card
          links to its source.
        </p>
      </header>
      <Suspense fallback={<p className="mt-8">Loading sources.</p>}>
        <NewsBoard searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function NewsBoard({ searchParams }: { searchParams: Promise<{ topic?: string | string[] }> }) {
  const selected = selectedTopics((await searchParams).topic);
  const items = sortNewsNewestFirst(filterNews(newsItems, selected));
  return (
    <>
      <nav aria-label="Filter by topic" className="mt-6">
        <ul className="flex flex-wrap gap-2">
          <li>
            <FilterChip href="/news" pressed={selected.length === 0}>
              All
            </FilterChip>
          </li>
          {NEWS_TOPICS.map((topic) => (
            <li key={topic}>
              <FilterChip href={newsFilterHref(toggleTopic(selected, topic))} pressed={selected.includes(topic)}>
                {TOPIC_LABELS[topic]}
              </FilterChip>
            </li>
          ))}
        </ul>
      </nav>
      <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-300">
        {items.length} {items.length === 1 ? "source" : "sources"}
        {selected.length > 0 ? ` on ${selected.map((topic) => TOPIC_LABELS[topic]).join(" or ")}` : ""}
      </p>
      {items.length === 0 ? (
        <p className="mt-6">No sources in the board match this filter.</p>
      ) : (
        <ul className="mt-2 divide-y divide-neutral-200 dark:divide-neutral-800">
          {items.map((item) => {
            const place = formatGeography(item.geography);
            return (
              <li key={item.id} className="py-5">
                <article className="space-y-2">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-600 dark:text-neutral-300">
                    <time dateTime={item.publishedDate}>{formatDate(item.publishedDate)}</time>
                    <span className="rounded-full border border-neutral-300 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:border-neutral-600 dark:text-neutral-200">
                      {TYPE_LABELS[item.type]}
                    </span>
                  </p>
                  <h2 className="text-lg font-semibold leading-snug">
                    <a href={item.url} target="_blank" rel="noopener" className={linkClass}>
                      {item.headline}
                    </a>
                  </h2>
                  <p className="text-sm text-neutral-600 dark:text-neutral-300">
                    {item.source}
                    {place ? ` · ${place}` : ""}
                  </p>
                  <ul aria-label="Topics" className="flex flex-wrap gap-1.5">
                    {item.topics.map((topic) => (
                      <li
                        key={topic}
                        className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                      >
                        {TOPIC_LABELS[topic]}
                      </li>
                    ))}
                  </ul>
                  <p>{item.summary}</p>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function FilterChip({ href, pressed, children }: { href: string; pressed: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={pressed ? "true" : undefined}
      className={
        pressed
          ? "inline-flex min-h-11 items-center rounded-full bg-blue-700 px-3 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          : "inline-flex min-h-11 items-center rounded-full bg-neutral-100 px-3 text-sm font-medium text-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 dark:bg-neutral-800 dark:text-neutral-100"
      }
    >
      {children}
    </Link>
  );
}
