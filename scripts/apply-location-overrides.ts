/**
 * Applies address placements, permit locations, and display-name rules to the committed registry
 * without refetching Sue. Rewrites data-centers.json, the pins file, the per-state detail files,
 * and manifest byPrecision. A pin outside its tagged state's bounding box fails the run.
 * Running it twice changes nothing.
 *
 * Run with: npm run data:locations
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { COORDINATE_PRECISIONS, type DataCenter } from "../lib/domain";
import { detailsByState, pinsGeoJson } from "../lib/sites";
import {
  addressPinGaps,
  applyAddressOverrides,
  formatAddressOverrideWarning,
  formatAddressPinGap,
  loadAddressOverrides,
} from "./lib/address-overrides";
import { applyLocationOverrides, formatLocationOverrideWarning, loadLocationOverrides } from "./lib/location-overrides";
import { applyDisplayNames, formatStateBboxMismatch, stateBboxMismatches } from "./lib/site-display";
import { DETAIL_DIR, PINS_FILE } from "./lib/refresh";

async function main() {
  const root = process.cwd();
  const committed = JSON.parse(await readFile(path.join(root, "data", "data-centers.json"), "utf8")) as DataCenter[];
  const overrides = await loadAddressOverrides(path.join(root, "data", "address-overrides.json"));
  const { sites: next, warnings } = applyAddressOverrides(committed, overrides);
  const changed = next.filter((site, i) => site !== committed[i]).length;
  const unchanged = Object.keys(overrides).length - changed - warnings.length;
  console.log(`Address overrides: ${changed} applied, ${unchanged} already in place, ${warnings.length} skipped`);
  for (const warning of warnings) console.log(formatAddressOverrideWarning(warning));
  const pinGaps = addressPinGaps(next, overrides);
  if (pinGaps.length) throw new Error(pinGaps.map(formatAddressPinGap).join("\n"));
  const locationOverrides = await loadLocationOverrides(path.join(root, "data", "location-overrides.json"));
  const { sites: located, warnings: locationWarnings } = applyLocationOverrides(next, locationOverrides);
  const locationChanged = located.filter((site, i) => site !== next[i]).length;
  console.log(
    `Location overrides: ${locationChanged} applied, ${Object.keys(locationOverrides).length - locationChanged - locationWarnings.length} already in place, ${locationWarnings.length} skipped`,
  );
  for (const warning of locationWarnings) console.log(formatLocationOverrideWarning(warning));
  const sites = applyDisplayNames(located);
  const outside = stateBboxMismatches(sites);
  if (outside.length) throw new Error(outside.map(formatStateBboxMismatch).join("\n"));
  console.log("State bounds: every site is inside its tagged state");

  await writeFile(path.join(root, "data", "data-centers.json"), JSON.stringify(sites, null, 1) + "\n");
  await writeFile(path.join(root, PINS_FILE), JSON.stringify(pinsGeoJson(sites)));
  const detailDir = path.join(root, DETAIL_DIR);
  await rm(detailDir, { recursive: true, force: true });
  await mkdir(detailDir, { recursive: true });
  for (const [state, group] of detailsByState(sites)) {
    await writeFile(path.join(detailDir, `${state}.json`), JSON.stringify(group));
  }

  const manifestFile = path.join(root, "data", "manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  manifest.dataCenters.byPrecision = Object.fromEntries(
    COORDINATE_PRECISIONS.map((p) => [p, sites.filter((d) => d.precision === p).length]),
  );
  await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
