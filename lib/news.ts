import { z } from "zod";
import newsJson from "@/data/news.json";

// Same pattern as the status and reception lists in lib/domain.ts: the array is the source of truth.
export const NEWS_TYPES = ["news", "research", "government"] as const;
export type NewsType = (typeof NEWS_TYPES)[number];

export const NEWS_TOPICS = [
  "noise",
  "water",
  "air",
  "power-and-bills",
  "county-revenue",
  "jobs",
  "land-use",
] as const;
export type NewsTopic = (typeof NEWS_TOPICS)[number];

export const TYPE_LABELS: Record<NewsType, string> = {
  news: "News",
  research: "Research",
  government: "Government",
};

export const TOPIC_LABELS: Record<NewsTopic, string> = {
  noise: "Noise",
  water: "Water",
  air: "Air",
  "power-and-bills": "Power and bills",
  "county-revenue": "County revenue",
  jobs: "Jobs",
  "land-use": "Land use",
};

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Expected a lowercase slug");

const geographySchema = z
  .object({
    state: z.string().regex(/^[A-Z]{2}$/, "Expected a two-letter state code").optional(),
    county: z.string().trim().min(1).optional(),
  })
  .strict()
  .refine((geography) => geography.state !== undefined || geography.county !== undefined, {
    message: "Geography needs a state or a county",
  });

export const newsItemSchema = z
  .object({
    id: slug,
    headline: z.string().trim().min(1),
    source: z.string().trim().min(1),
    publishedDate: z.iso.date(),
    type: z.enum(NEWS_TYPES),
    topics: z.array(z.enum(NEWS_TOPICS)).min(1),
    geography: geographySchema.optional(),
    url: z.url({ protocol: /^https$/ }),
    summary: z.string().trim().min(40).max(1200),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (new Set(item.topics).size !== item.topics.length) {
      ctx.addIssue({ code: "custom", message: "Topics must be unique", path: ["topics"] });
    }
  });

export type NewsItem = z.infer<typeof newsItemSchema>;

export const newsListSchema = z.array(newsItemSchema).superRefine((items, ctx) => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.id)) {
      ctx.addIssue({ code: "custom", message: `Duplicate id ${item.id}`, path: [index, "id"] });
    }
    seen.add(item.id);
  });
});

export function parseNewsList(input: unknown): NewsItem[] {
  const parsed = newsListSchema.safeParse(input);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(list)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`News data failed validation: ${detail}`);
  }
  return parsed.data;
}

/** Checked once, when the module loads, so a bad seed fails the build. */
export const newsItems: NewsItem[] = parseNewsList(newsJson);

/** Keeps known topics, in board order, and drops anything else in the query string. */
export function selectedTopics(raw: string | string[] | undefined): NewsTopic[] {
  const values = new Set(raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]);
  return NEWS_TOPICS.filter((topic) => values.has(topic));
}

/** Items that carry any selected topic. An empty selection leaves the list unfiltered. */
export function filterNews(items: readonly NewsItem[], topics: readonly NewsTopic[]): NewsItem[] {
  if (topics.length === 0) return [...items];
  const wanted = new Set(topics);
  return items.filter((item) => item.topics.some((topic) => wanted.has(topic)));
}

/** Newest published date first. Equal dates break ties by id so the order is stable. */
export function sortNewsNewestFirst(items: readonly NewsItem[]): NewsItem[] {
  return [...items].sort((a, b) => {
    if (a.publishedDate !== b.publishedDate) return a.publishedDate < b.publishedDate ? 1 : -1;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });
}

export function toggleTopic(current: readonly NewsTopic[], topic: NewsTopic): NewsTopic[] {
  const next = new Set(current);
  if (next.has(topic)) next.delete(topic);
  else next.add(topic);
  return NEWS_TOPICS.filter((item) => next.has(item));
}

/** `/news`, or `/news?topic=noise&topic=water` with topics in board order. */
export function newsFilterHref(topics: readonly NewsTopic[]): string {
  const selected = NEWS_TOPICS.filter((topic) => topics.includes(topic));
  if (selected.length === 0) return "/news";
  const params = new URLSearchParams();
  for (const topic of selected) params.append("topic", topic);
  return `/news?${params.toString()}`;
}

export function formatGeography(geography: NewsItem["geography"]): string | null {
  if (!geography) return null;
  if (geography.county && geography.state) return `${geography.county}, ${geography.state}`;
  return geography.county ?? geography.state ?? null;
}
