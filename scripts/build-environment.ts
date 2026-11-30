/**
 * Builds the air monitor data the app ships with:
 *   public/data/air-monitors.json   every U.S. EPA regulatory monitor with an annual PM2.5 or NO2 mean, loaded on demand
 *
 * Each monitor carries the newest full year's annual mean, that year's short-term peak (the 98th-percentile day for
 * PM2.5, the 98th-percentile daily peak hour for NO2), and the annual means of the years before it as a trend.
 * Raw downloads are cached in .cache/raw (gitignored). Pass --refresh to refetch.
 * Run with: npm run data:environment
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AirMonitorsDataset } from "../lib/environment";
import { aqsAnnualUrl, parseAnnualMonitors, unzipFirst } from "./lib/aqs";
import { cachedBytes } from "./lib/fetch-cache";

const root = process.cwd();
const log: string[] = [];
const day = (iso: string) => iso.slice(0, 10);

// The file is fetched by the browser when air quality is opened.
const MONITORS_MAX_BYTES = 300_000;
/** Years of annual means in each trend, the newest included. */
export const TREND_YEARS = 5;

async function annualCsv(year: number) {
  const zip = await cachedBytes(aqsAnnualUrl(year));
  return { csv: unzipFirst(zip.bytes), fetchedAt: zip.fetchedAt };
}

async function writeAirMonitors() {
  // The most recent full year EPA has published; the current year's file is partial.
  const thisYear = new Date().getUTCFullYear();
  for (const year of [thisYear - 1, thisYear - 2]) {
    let current;
    try {
      current = await annualCsv(year);
    } catch {
      log.push(`AQS: no ${year} annual file yet`);
      continue;
    }
    // Older years, newest first. A year EPA no longer serves leaves that year out of every trend.
    const older: string[] = [];
    let trendFrom = year;
    for (let y = year - 1; y > year - TREND_YEARS; y--) {
      try {
        older.push((await annualCsv(y)).csv);
        trendFrom = y;
      } catch {
        log.push(`AQS: no ${y} annual file; trends start at ${trendFrom}`);
        break;
      }
    }
    const monitors = parseAnnualMonitors(current.csv, ...older);
    const dataset: AirMonitorsDataset = { asOf: day(current.fetchedAt), year, url: aqsAnnualUrl(year), trendFrom, monitors };
    const json = JSON.stringify(dataset);
    if (json.length > MONITORS_MAX_BYTES) throw new Error(`air monitors: ${json.length} bytes, over ${MONITORS_MAX_BYTES}`);
    await mkdir(path.join(root, "public", "data"), { recursive: true });
    await writeFile(path.join(root, "public", "data", "air-monitors.json"), json + "\n");
    const has = (p: "pm25" | "no2", key: "mean" | "peak" | "trend") => monitors.filter((m) => m.readings[p]?.[key] !== undefined).length;
    log.push(
      `AQS ${year}: ${monitors.length} monitors; PM2.5 ${has("pm25", "mean")} (peak ${has("pm25", "peak")}, trend ${has("pm25", "trend")}), ` +
        `NO2 ${has("no2", "mean")} (peak ${has("no2", "peak")}, trend ${has("no2", "trend")}); trends from ${trendFrom}; ` +
        `${(json.length / 1024).toFixed(0)} KB. Wrote public/data/air-monitors.json`,
    );
    return;
  }
  throw new Error("AQS: no annual file found");
}

async function main() {
  await writeAirMonitors();
  console.log(log.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
