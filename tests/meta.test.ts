import { describe, expect, it } from "vitest";
import manifest from "../app/manifest";
import robots from "../app/robots";
import sitemap from "../app/sitemap";

describe("site metadata routes", () => {
  it("publishes png icons, including a maskable one", () => {
    const icons = manifest().icons ?? [];
    expect(icons.map((icon) => icon.src)).toEqual([
      "/favicon.ico",
      "/icon-192.png",
      "/icon-512.png",
      "/icon-maskable-192.png",
      "/icon-maskable-512.png",
    ]);
    expect(icons.find((icon) => icon.src === "/icon-maskable-512.png")?.purpose).toBe("maskable");
  });

  it("points robots at the sitemap and lists the public pages", () => {
    expect(robots().sitemap).toBe("https://howclose.vercel.app/sitemap.xml");
    expect(sitemap().map((entry) => entry.url)).toEqual([
      "https://howclose.vercel.app",
      "https://howclose.vercel.app/methodology",
    ]);
  });
});
