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
 * data/location-overrides.json places a site at a plant location stated in a permit. It runs after
 * address placement, so the permit point wins, and it labels that point exact.
 * Then Data Centers Near Me, Epoch AI and OpenStreetMap are merged in, in that order (scripts/lib/merge.ts).
 * data/merge-overrides.json folds hand-approved review pairs into one site.
 * A site placed by an override file is locked: a merged source never moves it. Likely matches that don't pass the
 * rules go to data/merge-review.json. data/withheld-guard.json holds hashes of the coordinates Data Centers Near Me
 * withholds, so a test can prove none is published.
 * data/status-overrides.json replaces a registry status that a later public decision changed.
 * It applies only while the registry still has the status the correction replaced.
 * Display names are normalized after the pins are placed: whitespace is collapsed, status-only
 * tags are removed, and a shared name is disambiguated. A pin outside its tagged state's
 * bounding box fails the build.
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
import { applyLocationOverrides, formatLocationOverrideWarning, loadLocationOverrides } from "./lib/location-overrides";
import { applyPrecisionOverrides, formatPrecisionOverrideWarning, loadPrecisionOverrides } from "./lib/precision-overrides";
import { applyStatusOverrides, formatStatusOverrideWarning, loadStatusOverrides } from "./lib/status-overrides";
import { loadMergeOverrides, mergeOverrideIndex } from "./lib/merge-overrides";
import { applyDisplayNames, formatStateBboxMismatch, stateBboxMismatches } from "./lib/site-display";
import { SUE_CSV_URL, parseSueCsv } from "./lib/sue";
import { parse } from "csv-parse/sync";
import { mergeSources, SOURCE_NAMES, type SourceRecord } from "./lib/merge";
import { DCNM_PAGE, EPOCH_PAGE, fetchDcnm, fetchEpoch, fetchOsm, withheldPointHashes } from "./lib/sources";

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
  const locationOverrides = await loadLocationOverrides(path.join(process.cwd(), "data", "location-overrides.json"));
  const { sites: located, warnings: locationWarnings } = applyLocationOverrides(dataCenters, locationOverrides);
  const locationChanged = located.filter((site, i) => site !== dataCenters[i]).length;
  log.push(
    `Location overrides: ${locationChanged} applied, ${Object.keys(locationOverrides).length - locationChanged - locationWarnings.length} already in place, ${locationWarnings.length} skipped`,
  );
  for (const warning of locationWarnings) log.push(formatLocationOverrideWarning(warning));
  const root = process.cwd();
  // Every site an override file placed or labeled keeps that pin.
  const locked = new Set([
    ...Object.keys(precisionOverrides),
    ...Object.keys(addressOverrides),
    ...Object.keys(locationOverrides),
  ]);
  const dcnm = await fetchDcnm();
  const epoch = await fetchEpoch((text) => parse(text, { columns: true, bom: true, skip_empty_lines: true }));
  const osm = await fetchOsm();
  const records: SourceRecord[] = [...dcnm.records, ...epoch.records, ...osm.records];
  // A pin placed or checked by hand says so in its precision line, instead of naming the registry it came from.
  const checked = located.map((site) => {
    if (locationOverrides[site.id] && site.precision === "exact") return { ...site, checkedBy: "Permit" };
    if (precisionOverrides[site.id] && site.precision === "exact") return { ...site, checkedBy: "Checked by hand" };
    return site;
  });
  const mergeOverrides = await loadMergeOverrides(path.join(root, "data", "merge-overrides.json"));
  const merged = mergeSources(checked, records, locked, mergeOverrideIndex(mergeOverrides));
  log.push(`Merge overrides: ${mergeOverrides.length} hand-approved folds`);
  log.push(`Epoch AI: ${epoch.geocoded} of ${epoch.rows} US addresses geocoded`);
  if (osm.stale) log.push(`OpenStreetMap: Overpass failed; using the copy cached on ${osm.fetchedAt}`);
  for (const [key, st] of Object.entries(merged.stats)) {
    log.push(
      `${SOURCE_NAMES[key as keyof typeof SOURCE_NAMES]}: ${st.records} records, ${st.matched} matched, ${st.added} added, ` +
        `${st.upgraded} pins upgraded (${st.upgradedFromApproximate} from approximate), ${st.capacityFilled} capacities filled, ` +
        `${st.review} to review, ${st.withoutPointMatched + st.withoutPointSkipped} without a point (${st.withoutPointMatched} credited)`,
    );
  }
  await writeFile(path.join(root, "data", "merge-review.json"), JSON.stringify(merged.review, null, 1) + "\n");
  await writeFile(
    path.join(root, "data", "withheld-guard.json"),
    JSON.stringify({ note: "sha256 of each withheld coordinate, rounded to 5 decimals, first 16 hex", hashes: withheldPointHashes(dcnm.raw) }, null, 1) + "\n",
  );
  const named = applyDisplayNames(merged.sites);
  const statusOverrides = await loadStatusOverrides(path.join(process.cwd(), "data", "status-overrides.json"));
  const { sites, warnings: statusWarnings } = applyStatusOverrides(named, statusOverrides);
  const statusChanged = sites.filter((site, i) => site !== named[i]).length;
  log.push(
    `Status overrides: ${statusChanged} applied, ${Object.keys(statusOverrides).length - statusChanged - statusWarnings.length} already in place, ${statusWarnings.length} flagged`,
  );
  for (const warning of statusWarnings) log.push(formatStatusOverrideWarning(warning));
  const outside = stateBboxMismatches(sites);
  if (outside.length) throw new Error(outside.map(formatStateBboxMismatch).join("\n"));
  log.push("State bounds: every site is inside its tagged state");
  const byStatus = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, sites.filter((d) => d.status === s).length]));
  const byPrecision = Object.fromEntries(
    COORDINATE_PRECISIONS.map((p) => [p, sites.filter((d) => d.precision === p).length]),
  );
  const states = new Set(sites.map((d) => d.state)).size;
  log.push(
    `Sue CSV: ${rows.length + rejected.length} rows, ${rejected.length} rejected, ${sites.length} sites in ${states} states and territories`,
  );
  for (const r of rejected) log.push(`  rejected line ${r.line} (${r.id || "no id"}): ${r.reason}`);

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
      kept: sites.length,
      states,
      byStatus,
      byPrecision,
      datasetLicense: "ODbL 1.0",
    },
    sources: {
      dataCentersNearMe: { page: DCNM_PAGE, license: "ODbL 1.0", fetchedAt: dcnm.fetchedAt, ...merged.stats.dcnm },
      epochAi: { page: EPOCH_PAGE, license: "CC BY 4.0", fetchedAt: epoch.fetchedAt, geocoded: epoch.geocoded, ...merged.stats.epoch },
      openStreetMap: { license: "ODbL 1.0", fetchedAt: osm.fetchedAt, ...merged.stats.osm },
      review: merged.review.length,
    },
  };

  await mkdir(path.join(root, "data"), { recursive: true });
  await mkdir(path.join(root, "public", "data"), { recursive: true });
  await writeFile(path.join(root, "data", "data-centers.json"), JSON.stringify(sites, null, 1) + "\n");
  await writeFile(path.join(root, PINS_FILE), JSON.stringify(pinsGeoJson(sites)));
  const detailDir = path.join(root, DETAIL_DIR);
  await rm(detailDir, { recursive: true, force: true });
  await mkdir(detailDir, { recursive: true });
  for (const [state, group] of detailsByState(sites)) {
    await writeFile(path.join(detailDir, `${state}.json`), JSON.stringify(group));
  }
  await writeFile(path.join(root, "data", "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  log.push(`Wrote ${sites.length} data centers.`);
  console.log(log.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
