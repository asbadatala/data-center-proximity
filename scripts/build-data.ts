/**
 * Builds the static dataset the app ships with:
 *   data/data-centers.json     every US data center in the Sue registry
 *   public/data/sites.geojson  the same sites, slimmed to what the map and search need
 *   public/data/sites/XX.json  each state's full records, keyed by site id, loaded when a site is opened
 *   data/manifest.json         sources, counts and rejected rows
 *
 * Raw downloads are cached in .cache/raw (gitignored). Pass --refresh to refetch.
 * Pass --refresh-sources to refetch live sources while keeping immutable downloads (see fetch-cache.ts).
 * data/precision-overrides.json relabels pins that were checked against the building. It changes precision
 * only, and only while the upstream pin is still the verified point.
 * data/address-overrides.json places some sites from a published street address via the Census geocoder.
 * An exact pin wins, so precision overrides are applied before address placements.
 * Run with: npm run data
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { COORDINATE_PRECISIONS, DATA_CENTER_STATUSES, type DataCenter } from "../lib/domain";
import { cachedGet } from "./lib/fetch-cache";
import { detailsByState, pinsGeoJson } from "../lib/sites";
import { DETAIL_DIR, PINS_FILE } from "./lib/refresh";
import {
  addressPinGaps,
  applyAddressOverrides,
  formatAddressOverrideWarning,
  formatAddressPinGap,
  loadAddressOverrides,
} from "./lib/address-overrides";
import { applyPrecisionOverrides, formatPrecisionOverrideWarning, loadPrecisionOverrides } from "./lib/precision-overrides";
import { SUE_CSV_URL, parseSueCsv } from "./lib/sue";

async function main() {
  const log: string[] = [];

  const sue = await cachedGet(SUE_CSV_URL, (body) => {
    if (!body.startsWith("id,") && !body.startsWith("\ufeffid,")) throw new Error("not the expected CSV");
  });
  const { rows, rejected } = parseSueCsv(sue.body);
  if (rows.length === 0) throw new Error("Sue CSV: no usable rows");
  const parsed: DataCenter[] = rows.sort((a, b) => a.id.localeCompare(b.id));
  const precisionOverrides = await loadPrecisionOverrides(path.join(process.cwd(), "data", "precision-overrides.json"));
  const { sites: withPrecision, warnings: precisionWarnings } = applyPrecisionOverrides(parsed, precisionOverrides);
  const precisionCount = Object.keys(precisionOverrides).length;
  log.push(
    `Precision overrides: ${precisionCount - precisionWarnings.length} applied, ${precisionWarnings.length} skipped`,
  );
  for (const warning of precisionWarnings) log.push(formatPrecisionOverrideWarning(warning));
  // Exact wins, so address placement runs after precision overrides and skips sites that are already exact.
  const addressOverrides = await loadAddressOverrides(path.join(process.cwd(), "data", "address-overrides.json"));
  const { sites: dataCenters, warnings: addressWarnings } = applyAddressOverrides(withPrecision, addressOverrides);
  const addressChanged = dataCenters.filter((site, i) => site !== withPrecision[i]).length;
  const addressUnchanged = Object.keys(addressOverrides).length - addressChanged - addressWarnings.length;
  log.push(
    `Address overrides: ${addressChanged} applied, ${addressUnchanged} already in place, ${addressWarnings.length} skipped`,
  );
  for (const warning of addressWarnings) log.push(formatAddressOverrideWarning(warning));
  const pinGaps = addressPinGaps(dataCenters, addressOverrides);
  if (pinGaps.length) throw new Error(pinGaps.map(formatAddressPinGap).join("\n"));
  const byStatus = Object.fromEntries(
    DATA_CENTER_STATUSES.map((s) => [s, dataCenters.filter((d) => d.status === s).length]),
  );
  const byPrecision = Object.fromEntries(
    COORDINATE_PRECISIONS.map((p) => [p, dataCenters.filter((d) => d.precision === p).length]),
  );
  const states = new Set(dataCenters.map((d) => d.state)).size;
  log.push(
    `Sue CSV: ${rows.length + rejected.length} rows, ${rejected.length} rejected, ${dataCenters.length} sites in ${states} states and territories`,
  );
  for (const r of rejected) log.push(`  rejected line ${r.line} (${r.id || "no id"}): ${r.reason}`);

  const root = process.cwd();
  const manifest = {
    dataCenters: {
      source: "SueDataCenters.org, US Data Center Registry",
      url: SUE_CSV_URL,
      page: "https://suedatacenters.org/data-centers/data",
      license: "CC BY 4.0",
      fetchedAt: sue.fetchedAt.slice(0, 10),
      sourceRows: rows.length + rejected.length,
      rejectedRows: rejected.length,
      rejected: rejected.slice(0, 50),
      kept: dataCenters.length,
      states,
      byStatus,
      byPrecision,
    },
  };

  await mkdir(path.join(root, "data"), { recursive: true });
  await mkdir(path.join(root, "public", "data"), { recursive: true });
  await writeFile(path.join(root, "data", "data-centers.json"), JSON.stringify(dataCenters, null, 1) + "\n");
  await writeFile(path.join(root, PINS_FILE), JSON.stringify(pinsGeoJson(dataCenters)));
  const detailDir = path.join(root, DETAIL_DIR);
  await rm(detailDir, { recursive: true, force: true });
  await mkdir(detailDir, { recursive: true });
  for (const [state, sites] of detailsByState(dataCenters)) {
    await writeFile(path.join(detailDir, `${state}.json`), JSON.stringify(sites));
  }
  await writeFile(path.join(root, "data", "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  log.push(`Wrote ${dataCenters.length} data centers.`);
  console.log(log.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
