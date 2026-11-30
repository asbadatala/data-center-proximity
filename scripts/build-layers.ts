/**
 * Builds the three optional map layers the Layers control can turn on:
 *   public/data/layers/hazard-risk.pmtiles    FEMA National Risk Index v1.20, composite rating, by county
 *   public/data/layers/water-stress.pmtiles   WRI Aqueduct 4.0 baseline water stress, by basin, US only
 *   public/data/layers/transmission.pmtiles   HIFLD transmission lines, 345 kV and up
 *   data/layers-manifest.json                 each source's URL, version, download date, checksum, counts and sizes
 *
 * Raw downloads live in ~/.cache/howclose-layers (outside git). Pass --refresh to fetch FEMA and WRI again.
 * HIFLD has to be downloaded by hand: DataLumos sits behind a browser check. Put the zip in that folder; the
 * build checks its SHA-256 and fails if it is missing or different.
 *
 * Needs GDAL (ogr2ogr) and tippecanoe on the PATH: `brew install gdal tippecanoe`.
 * Every step is deterministic, so running it twice writes the same bytes.
 * Run with: npm run data:layers
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  LAYER_FILES,
  LayerError,
  NRI_CLASSES,
  SIZE_BUDGETS,
  TRANSMISSION_CLASSES,
  WRI_CLASSES,
  checkSize,
  classCounts,
  hazardFeatures,
  sha256,
  transmissionFeatures,
  waterFeatures,
  type FeatureCollection,
  type LayerId,
} from "./lib/context-layers";

const CACHE = path.join(os.homedir(), ".cache", "howclose-layers");
const refresh = process.argv.includes("--refresh");

/** FEMA's own ArcGIS Online layer for NRI counties (owner FEMA_NationalRiskIndex). The data download page now redirects. */
const NRI_SERVICE =
  "https://services.arcgis.com/XG15cJAlne2vxtgt/arcgis/rest/services/National_Risk_Index_Counties/FeatureServer/0";
const NRI_VERSION = "December 2025";
/** SHA-256 of the v1.20 county FIPS codes, sorted and comma-joined. A live service has no file checksum to pin. */
const NRI_FIPS_SHA256 = "57b722732f75535d8ecfdaf02f38277524c3f78d9f756e1e6144b1f069343003";
const AQUEDUCT_URL = "https://files.wri.org/aqueduct/aqueduct-4-0-water-risk-data.zip";
const AQUEDUCT_SHA256 = "bd3ed2bce88d6ff1b89191632ad134a2436e1e1d49599382f23a04d513624fc3";
const AQUEDUCT_GDB = "Aqueduct40_waterrisk_download_Y2023M07D05/GDB/Aq40_Y2023D07M05.gdb";
const HIFLD_FILE = "transmission-lines-1-shapefile.zip";
const HIFLD_SHA256 = "19118a348f106fe99029944924f4df0601c31dae0f275eccffc68c7d0730383b";
const HIFLD_PAGE = "https://www.datalumos.org/datalumos/search/studies?q=HIFLD%20Electric%20Power%20Transmission%20Lines";

function run(cmd: string, args: string[], cwd?: string) {
  execFileSync(cmd, args, { cwd, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, OGR_ORGANIZE_POLYGONS: "SKIP", CPL_LOG: "/dev/null" } });
}

function requireTool(cmd: string) {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
  } catch {
    throw new LayerError(`${cmd} is not installed. Run: brew install gdal tippecanoe`);
  }
}

async function cached(name: string, fetcher: () => Promise<Uint8Array>): Promise<{ file: string; fetchedAt: string }> {
  const file = path.join(CACHE, name);
  const stamp = `${file}.fetched`;
  if (!refresh && existsSync(file)) {
    const fetchedAt = existsSync(stamp) ? (await readFile(stamp, "utf8")).trim() : (await stat(file)).mtime.toISOString().slice(0, 10);
    return { file, fetchedAt };
  }
  const bytes = await fetcher();
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, bytes);
  const fetchedAt = new Date().toISOString().slice(0, 10);
  await writeFile(stamp, fetchedAt + "\n");
  return { file, fetchedAt };
}

async function getBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { headers: { "User-Agent": "data-center-proximity layer build" }, signal: AbortSignal.timeout(900_000) });
  if (!res.ok) throw new LayerError(`${url}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** v1.20 has 3,232 counties and county equivalents. A release that adds or drops one should be looked at, not absorbed. */
const NRI_COUNTIES = 3232;

async function getJson<T>(url: string): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await getBytes(url))) as T;
}

/**
 * Every county, paged in FIPS order, with the outline generalized to about 500 m by FEMA's server. The server caps
 * a page at its own limit (2,000 today) whatever is asked, so the offset moves by what came back, and only an empty
 * page ends the loop. The total must equal FEMA's own count and the pinned one, with no county twice.
 */
async function fetchNri(): Promise<Uint8Array> {
  const { count } = await getJson<{ count?: number }>(`${NRI_SERVICE}/query?${new URLSearchParams({ where: "1=1", returnCountOnly: "true", f: "json" })}`);
  if (count !== NRI_COUNTIES) throw new LayerError(`hazard: FEMA reports ${count} counties, expected ${NRI_COUNTIES}`);
  const features: { properties?: { STCOFIPS?: string } }[] = [];
  for (let page = 0; ; page++) {
    if (page > 50) throw new LayerError("hazard: FEMA's service kept paging past every county");
    const q = new URLSearchParams({
      where: "1=1",
      outFields: "STCOFIPS,COUNTY,COUNTYTYPE,STATEABBRV,RISK_RATNG,NRI_VER",
      returnGeometry: "true",
      outSR: "4326",
      maxAllowableOffset: "0.005",
      geometryPrecision: "4",
      orderByFields: "STCOFIPS",
      resultOffset: String(features.length),
      resultRecordCount: "1000",
      f: "geojson",
    });
    const body = await getJson<{ features?: typeof features }>(`${NRI_SERVICE}/query?${q}`);
    if (!Array.isArray(body.features)) throw new LayerError("hazard: FEMA's service did not return features");
    if (body.features.length === 0) break;
    features.push(...body.features);
  }
  const fips = new Set(features.map((f) => f.properties?.STCOFIPS));
  if (features.length !== NRI_COUNTIES || fips.size !== NRI_COUNTIES) {
    throw new LayerError(`hazard: got ${features.length} counties (${fips.size} distinct), expected ${NRI_COUNTIES}`);
  }
  return new TextEncoder().encode(JSON.stringify({ type: "FeatureCollection", features }));
}

async function ogrToJson(tmp: string, name: string, args: string[]): Promise<unknown> {
  const out = path.join(tmp, `${name}.geojson`);
  run("ogr2ogr", ["-f", "GeoJSON", out, ...args, "-lco", "RFC7946=YES", "-lco", "COORDINATE_PRECISION=5"]);
  return JSON.parse(await readFile(out, "utf8"));
}

/** tippecanoe writes its file name and command line into the archive, so it runs in a fixed folder with fixed names. */
async function tile(tmp: string, layer: LayerId, fc: FeatureCollection, options: string[]): Promise<Uint8Array> {
  const dir = path.join(tmp, "tiles");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir);
  await writeFile(path.join(dir, "in.geojson"), JSON.stringify(fc));
  run(
    "tippecanoe",
    ["-q", "-o", "out.pmtiles", "-n", layer, "-N", "", "-l", layer, "--no-tile-stats", "--force", "--preserve-input-order", ...options, "in.geojson"],
    dir,
  );
  return new Uint8Array(await readFile(path.join(dir, "out.pmtiles")));
}

async function main() {
  requireTool("ogr2ogr");
  requireTool("tippecanoe");
  const root = process.cwd();
  const tmp = await mkdtemp(path.join(os.tmpdir(), "howclose-layers-"));
  const log: string[] = [];
  const manifest: Record<string, unknown> = {};
  try {
    // FEMA National Risk Index, counties.
    const nri = await cached("nri-counties.geojson", fetchNri);
    const hazardRaw = JSON.parse(await readFile(nri.file, "utf8")) as FeatureCollection;
    const versions = new Set(hazardRaw.features.map((f) => f.properties?.NRI_VER));
    if (versions.size !== 1 || !versions.has(NRI_VERSION)) throw new LayerError(`hazard: expected NRI ${NRI_VERSION}, got ${[...versions].join(", ")}`);
    const hazard = hazardFeatures(hazardRaw);
    // The cached copy is checked as hard as a fresh one: every county, once, and the same county list as v1.20.
    const fipsList = hazard.features.map((f) => String(f.properties!.fips));
    if (fipsList.length !== NRI_COUNTIES || new Set(fipsList).size !== NRI_COUNTIES) {
      throw new LayerError(`hazard: ${fipsList.length} counties (${new Set(fipsList).size} distinct), expected ${NRI_COUNTIES}`);
    }
    const fipsSum = sha256(fipsList.join(","));
    if (fipsSum !== NRI_FIPS_SHA256) throw new LayerError(`hazard: the county list changed (SHA-256 ${fipsSum}); check the NRI release`);

    // WRI Aqueduct 4.0, baseline annual. Only the fields used, US basins only, simplified to about 500 m.
    const aq = await cached("aqueduct40.zip", () => getBytes(AQUEDUCT_URL));
    const aqSum = sha256(await readFile(aq.file));
    if (aqSum !== AQUEDUCT_SHA256) throw new LayerError(`water: aqueduct40.zip has SHA-256 ${aqSum}, expected ${AQUEDUCT_SHA256}`);
    const waterRaw = await ogrToJson(tmp, "water", [
      `/vsizip/${aq.file}/${AQUEDUCT_GDB}`,
      "-dialect",
      "SQLITE",
      "-sql",
      "SELECT string_id AS id, name_1, CAST(bws_cat AS INTEGER) AS cat, bws_label AS label, Shape FROM baseline_annual WHERE gid_0 = 'USA' ORDER BY string_id",
      "-simplify",
      "0.005",
    ]);
    const water = waterFeatures(waterRaw);

    // HIFLD transmission lines, the DataLumos copy. Dropping lines under 345 kV happens in SQL and again, checked, in code.
    const hifldFile = path.join(CACHE, HIFLD_FILE);
    if (!existsSync(hifldFile)) throw new LayerError(`transmission: download the HIFLD snapshot from ${HIFLD_PAGE} to ${hifldFile}`);
    const hifldSum = sha256(await readFile(hifldFile));
    if (hifldSum !== HIFLD_SHA256) throw new LayerError(`transmission: ${HIFLD_FILE} has SHA-256 ${hifldSum}, expected ${HIFLD_SHA256}`);
    const linesRaw = await ogrToJson(tmp, "transmission", [
      `/vsizip/${hifldFile}/Transmission_Lines.shp`,
      "-t_srs",
      "EPSG:4326",
      "-dialect",
      "SQLITE",
      "-sql",
      "SELECT ID, VOLTAGE, VOLT_CLASS, OWNER, Geometry FROM Transmission_Lines WHERE VOLTAGE >= 345 ORDER BY ID",
      "-simplify",
      "0.0005",
    ]);
    const lines = transmissionFeatures(linesRaw);

    const outputs: Record<LayerId, Uint8Array> = {
      hazard: await tile(tmp, "hazard", hazard, ["-Z2", "-z7", "--coalesce-densest-as-needed", "--detect-shared-borders"]),
      water: await tile(tmp, "water", water, ["-Z2", "-z7", "--coalesce-densest-as-needed", "--detect-shared-borders"]),
      transmission: await tile(tmp, "transmission", lines, ["-Z2", "-z10", "--simplification=4", "--drop-densest-as-needed"]),
    };
    for (const [layer, bytes] of Object.entries(outputs) as [LayerId, Uint8Array][]) checkSize(layer, bytes.length);

    await mkdir(path.join(root, "public", "data", "layers"), { recursive: true });
    for (const [layer, bytes] of Object.entries(outputs) as [LayerId, Uint8Array][]) {
      await writeFile(path.join(root, LAYER_FILES[layer]), bytes);
      log.push(`${layer}: ${bytes.length.toLocaleString("en-US")} bytes (budget ${SIZE_BUDGETS[layer].toLocaleString("en-US")})`);
    }

    manifest.hazard = {
      source: "FEMA National Risk Index, Counties",
      url: NRI_SERVICE,
      page: "https://hazards.fema.gov/nri/data-resources",
      version: `v1.20 (${NRI_VERSION})`,
      license: "Public domain (U.S. government work)",
      fetchedAt: nri.fetchedAt,
      field: "RISK_RATNG",
      features: hazard.features.length,
      classes: classCounts(hazard, "rating", NRI_CLASSES),
      bytes: outputs.hazard.length,
      budget: SIZE_BUDGETS.hazard,
    };
    manifest.water = {
      source: "WRI Aqueduct 4.0, baseline annual water stress",
      url: AQUEDUCT_URL,
      page: "https://www.wri.org/data/aqueduct-global-maps-40-data",
      version: "4.0 (Y2023M07D05)",
      license: "CC BY 4.0",
      sha256: aqSum,
      fetchedAt: aq.fetchedAt,
      field: "bws_cat, bws_label",
      features: water.features.length,
      classes: classCounts(water, "label", WRI_CLASSES.map((c) => c.label)),
      bytes: outputs.water.length,
      budget: SIZE_BUDGETS.water,
    };
    manifest.transmission = {
      source: "HIFLD Electric Power Transmission Lines (archived copy, ICPSR DataLumos)",
      page: HIFLD_PAGE,
      file: HIFLD_FILE,
      sha256: hifldSum,
      version: "February 2025 snapshot (newest SOURCEDATE 2024-09-26)",
      license: "Public domain (U.S. government work)",
      fetchedAt: (await stat(hifldFile)).mtime.toISOString().slice(0, 10),
      filter: "VOLTAGE >= 345; unknown voltage dropped",
      features: lines.features.length,
      classes: classCounts(lines, "cls", TRANSMISSION_CLASSES),
      bytes: outputs.transmission.length,
      budget: SIZE_BUDGETS.transmission,
    };
    await writeFile(path.join(root, "data", "layers-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    console.log(log.join("\n"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof LayerError ? `Layer build failed: ${err.message}` : err);
  process.exit(1);
});
