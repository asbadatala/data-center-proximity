import { describe, expect, it } from "vitest";
import newsJson from "../data/news.json";
import {
  NEWS_TOPICS,
  filterNews,
  newsFilterHref,
  newsItemSchema,
  newsListSchema,
  parseNewsList,
  selectedTopics,
  sortNewsNewestFirst,
  toggleTopic,
  type NewsItem,
} from "../lib/news";

const valid: NewsItem = {
  id: "sample-item",
  headline: "A dated source with a real title",
  source: "Example Agency",
  publishedDate: "2024-12-09",
  type: "government",
  topics: ["noise"],
  geography: { state: "VA", county: "Loudoun County" },
  url: "https://example.com/report",
  summary: "The agency reports a measured result and names the place and the year. A second sentence records a limit of that result.",
};

describe("news schema", () => {
  it("accepts a complete item", () => {
    expect(newsItemSchema.parse(valid)).toEqual(valid);
  });

  it("accepts an item with no geography, or with only a state or only a county", () => {
    const national = { ...valid };
    delete national.geography;
    expect(newsItemSchema.parse(national).geography).toBeUndefined();
    expect(newsItemSchema.parse({ ...valid, geography: { state: "VA" } }).geography).toEqual({ state: "VA" });
    expect(newsItemSchema.parse({ ...valid, geography: { county: "Loudoun County" } }).geography).toEqual({
      county: "Loudoun County",
    });
  });

  it("rejects a broken item", () => {
    expect(newsItemSchema.safeParse({ ...valid, headline: "  " }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, type: "opinion" }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, topics: [] }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, topics: ["noise", "noise"] }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, topics: ["traffic"] }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, url: "http://example.com/report" }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, publishedDate: "December 9, 2024" }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, publishedDate: "2024-13-01" }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, geography: {} }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, geography: { state: "Virginia" } }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, id: "Has Spaces" }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...valid, extra: true }).success).toBe(false);
  });

  it("rejects a list with a duplicate id", () => {
    const parsed = newsListSchema.safeParse([valid, { ...valid, headline: "Same id, different headline" }]);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues.some((issue) => /duplicate id/i.test(issue.message))).toBe(true);
  });

  it("accepts every seed item, with https URLs, unique ids, and all seven topics", () => {
    const items = parseNewsList(newsJson);
    expect(items.length).toBeGreaterThanOrEqual(14);
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    expect(items.every((item) => item.url.startsWith("https://"))).toBe(true);
    for (const topic of NEWS_TOPICS) {
      expect(items.some((item) => item.topics.includes(topic))).toBe(true);
    }
  });
});

describe("news filters and sort", () => {
  const noise: NewsItem = { ...valid, id: "noise-item", topics: ["noise"], publishedDate: "2024-01-02" };
  const water: NewsItem = { ...valid, id: "water-item", topics: ["water", "air"], publishedDate: "2024-01-02" };
  const jobs: NewsItem = { ...valid, id: "jobs-item", topics: ["jobs"], publishedDate: "2023-06-01" };
  const items = [noise, water, jobs];

  it("returns every item when no topic is selected, and does not mutate the input", () => {
    expect(filterNews(items, []).map((item) => item.id)).toEqual(["noise-item", "water-item", "jobs-item"]);
    expect(items.map((item) => item.id)).toEqual(["noise-item", "water-item", "jobs-item"]);
  });

  it("keeps items that carry any selected topic", () => {
    expect(filterNews(items, ["air"]).map((item) => item.id)).toEqual(["water-item"]);
    expect(filterNews(items, ["noise", "jobs"]).map((item) => item.id)).toEqual(["noise-item", "jobs-item"]);
  });

  it("sorts newest first and breaks date ties by id", () => {
    expect(sortNewsNewestFirst(items).map((item) => item.id)).toEqual(["noise-item", "water-item", "jobs-item"]);
    expect(items.map((item) => item.id)).toEqual(["noise-item", "water-item", "jobs-item"]);
  });

  it("reads topic filters from the query and ignores unknown values", () => {
    expect(selectedTopics(undefined)).toEqual([]);
    expect(selectedTopics("jobs")).toEqual(["jobs"]);
    expect(selectedTopics(["nope", "water", "water"])).toEqual(["water"]);
    expect(selectedTopics(["land-use", "noise"])).toEqual(["noise", "land-use"]);
  });

  it("builds a stable filter URL in topic order", () => {
    expect(newsFilterHref([])).toBe("/news");
    expect(newsFilterHref(toggleTopic(["water"], "noise"))).toBe("/news?topic=noise&topic=water");
    expect(newsFilterHref(toggleTopic(["noise", "water"], "noise"))).toBe("/news?topic=water");
  });
});
