/**
 * Applies data/status-overrides.json to the committed registry without refetching Sue.
 * Rewrites data-centers.json, the changed state detail files, any pin status that changed, and manifest byStatus.
 * Running it twice changes nothing.
 *
 * Run with: npx tsx scripts/apply-status-overrides.ts
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DATA_CENTER_STATUSES, type DataCenter } from "../lib/domain";
import { DETAIL_DIR, PINS_FILE } from "./lib/refresh";
import { applyStatusOverrides, formatStatusOverrideWarning, loadStatusOverrides } from "./lib/status-overrides";

function replacePinStatus(pins: string, id: string, status: string): string {
  const at = pins.indexOf(`"id":"${id}"`);
  if (at < 0) throw new Error(`pins: missing ${id}`);
  const end = pins.indexOf("}", at);
  const slice = pins.slice(at, end);
  const next = slice.replace(/"status":"[^"]+"/, `"status":"${status}"`);
  if (next === slice) throw new Error(`pins: no status for ${id}`);
  return pins.slice(0, at) + next + pins.slice(end);
}

async function main() {
  const root = process.cwd();
  const committed = JSON.parse(await readFile(path.join(root, "data", "data-centers.json"), "utf8")) as DataCenter[];
  const overrides = await loadStatusOverrides(path.join(root, "data", "status-overrides.json"));
  const { sites, warnings } = applyStatusOverrides(committed, overrides);
  const changed = sites.filter((site, i) => site !== committed[i]);
  console.log(`Status overrides: ${changed.length} applied, ${warnings.length} flagged`);
  for (const warning of warnings) console.log(formatStatusOverrideWarning(warning));

  await writeFile(path.join(root, "data", "data-centers.json"), JSON.stringify(sites, null, 1) + "\n");

  const pinsFile = path.join(root, PINS_FILE);
  let pins = await readFile(pinsFile, "utf8");
  let pinsChanged = false;
  for (let i = 0; i < sites.length; i++) {
    if (sites[i].status === committed[i].status) continue;
    pins = replacePinStatus(pins, sites[i].id, sites[i].status);
    pinsChanged = true;
  }
  if (pinsChanged) await writeFile(pinsFile, pins);

  for (const site of changed) {
    const file = path.join(root, DETAIL_DIR, `${site.state}.json`);
    const group = JSON.parse(await readFile(file, "utf8")) as Record<string, DataCenter>;
    group[site.id] = site;
    await writeFile(file, JSON.stringify(group));
  }

  const manifestFile = path.join(root, "data", "manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  manifest.dataCenters.byStatus = Object.fromEntries(DATA_CENTER_STATUSES.map((s) => [s, sites.filter((d) => d.status === s).length]));
  await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
