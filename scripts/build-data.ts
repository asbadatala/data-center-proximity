/**
 * Builds the static dataset the app ships with:
 *   data/data-centers.json     every US data center in the Sue registry
 *   public/data/sites.geojson  the same sites, slimmed to what the map and search need
 *   public/data/sites/XX.json  each state's full records, keyed by site id, loaded when a site is opened
 *   public/data/parcels.json   sampled residential parcel centroids
 *   data/manifest.json         sources, counts and rejected rows
 *
 * Raw downloads are cached in .cache/raw (gitignored). Pass --refresh to refetch.
 * Pass --datacenters-only to refresh just the registry: the parcel sample is left as committed and the manifest's
 * parcel statistics are kept, except the distance bands, which are recomputed against the new registry.
 * Pass --refresh-sources to refetch live sources while keeping immutable downloads (see fetch-cache.ts).
 * data/precision-overrides.json relabels pins that were checked against the building. It changes precision
 * only, and only while the upstream pin is still the verified point.
 * data/address-overrides.json places some sites from a published street address via the Census geocoder.
 * An exact pin wins, so precision overrides are applied before address placements.
 * Run with: npm run data
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  COORDINATE_PRECISIONS,
  DATA_CENTER_STATUSES,
  DISTANCE_BAND_COUNT,
  HOUSING_TYPES,
  JURISDICTIONS,
  type DataCenter,
  type HousingType,
  type JurisdictionId,
  type ParcelDataset,
  type ParcelPoint,
} from "../lib/domain";
import { distanceBand, nearestMiles } from "../lib/geo";
import { cachedArcgis, cachedGet } from "./lib/fetch-cache";
import { classifiers, evenSample, polygonCentroid, sqlIn } from "./lib/parcels";
import { detailsByState, pinsGeoJson } from "../lib/sites";
import { DETAIL_DIR, PINS_FILE } from "./lib/refresh";
import { applyAddressOverrides, formatAddressOverrideWarning, loadAddressOverrides } from "./lib/address-overrides";
import { applyPrecisionOverrides, formatPrecisionOverrideWarning, loadPrecisionOverrides } from "./lib/precision-overrides";
import { SUE_CSV_URL, parseSueCsv, withinBbox } from "./lib/sue";

type ParcelSource = {
  jurisdiction: JurisdictionId;
  publisher: string;
  portal: string;
  layerUrl: string;
  codeField: string;
  extraFields?: string[];
  // When land use and geometry live in different layers, join on a key.
  join?: { keyField: string; geomLayerUrl: string; geomKeyField: string; numericKey?: boolean };
  targets: Record<HousingType, number>;
};

const PARCEL_SOURCES: ParcelSource[] = [
  {
    jurisdiction: "loudoun",
    publisher: "Loudoun County Department of Planning and Zoning, Existing Parcels land use",
    portal: "https://logis.loudoun.gov/gis/rest/services/Projects/BuildOut_LandUse/MapServer/1",
    layerUrl: "https://logis.loudoun.gov/gis/rest/services/Projects/BuildOut_LandUse/MapServer/1",
    codeField: "LU_USE",
    targets: { owner: 900, rental: 300 },
  },
  {
    jurisdiction: "fairfax",
    publisher: "Fairfax County Tax Administration parcel data, joined to Fairfax County Parcels",
    portal: "https://data-fairfaxcountygis.opendata.arcgis.com/datasets/Fairfaxcountygis::tax-administration-real-estate-parcels-data",
    layerUrl: "https://services1.arcgis.com/ioennV6PpG5Xodq0/ArcGIS/rest/services/OpenData_A6/FeatureServer/1",
    codeField: "LUC_DESC",
    join: {
      keyField: "PARID",
      geomLayerUrl: "https://services1.arcgis.com/ioennV6PpG5Xodq0/ArcGIS/rest/services/Parcels/FeatureServer/0",
      geomKeyField: "PIN",
    },
    targets: { owner: 1300, rental: 400 },
  },
  {
    jurisdiction: "prince_william",
    publisher: "Prince William County GIS, Parcel CAMA Public",
    portal: "https://gisweb.pwcva.gov/arcgis/rest/services/GTS/Cadastral/MapServer/5",
    layerUrl: "https://gisweb.pwcva.gov/arcgis/rest/services/GTS/Cadastral/MapServer/5",
    codeField: "CAMA_USECODE",
    extraFields: ["UseDescription"],
    targets: { owner: 900, rental: 250 },
  },
  {
    jurisdiction: "manassas",
    publisher: "City of Manassas GIS, Taxable Parcels",
    portal: "https://gis.manassasva.gov/server2/rest/services/EnerGov/EnerGov_Map/FeatureServer/1",
    layerUrl: "https://gis.manassasva.gov/server2/rest/services/EnerGov/EnerGov_Map/FeatureServer/1",
    codeField: "USE_CODE",
    targets: { owner: 250, rental: 150 },
  },
  {
    jurisdiction: "manassas_park",
    publisher:
      "Virginia statewide parcels (VGIN) and Manassas Park tax table, as republished by VIMS",
    portal: "https://cmap22.vims.edu/arcgis/rest/services/VirginiaAndBaywide/VirginiaParcelsAndTables/MapServer",
    layerUrl: "https://cmap22.vims.edu/arcgis/rest/services/VirginiaAndBaywide/VirginiaParcelsAndTables/MapServer/76",
    codeField: "taxStateCl",
    join: {
      keyField: "VGIN_QPID",
      geomLayerUrl:
        "https://cmap22.vims.edu/arcgis/rest/services/VirginiaAndBaywide/VirginiaParcelsAndTables/MapServer/0",
      geomKeyField: "VGIN_QPID",
      numericKey: true,
    },
    targets: { owner: 250, rental: 60 },
  },
];

const PARCEL_BBOX = { minLat: 38.4, maxLat: 39.4, minLon: -78.0, maxLon: -77.0 };

type Feature = { attributes: Record<string, unknown>; geometry?: { rings?: number[][][] } };

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

function queryUrl(layerUrl: string, params: Record<string, string>) {
  return `${layerUrl}/query?${new URLSearchParams({ f: "json", ...params })}`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function distinctCodes(src: ParcelSource): Promise<{ value: string; count: number }[]> {
  const { data } = await cachedArcgis<{ features: Feature[] }>(
    queryUrl(src.layerUrl, {
      where: "1=1",
      groupByFieldsForStatistics: src.codeField,
      outStatistics: JSON.stringify([
        { statisticType: "count", onStatisticField: "OBJECTID", outStatisticFieldName: "n" },
      ]),
    }),
  );
  return data.features
    .map((f) => ({ value: f.attributes[src.codeField], count: Number(f.attributes.n) }))
    .filter((r): r is { value: string; count: number } => typeof r.value === "string");
}

async function buildParcels(src: ParcelSource, log: string[]) {
  const classify = classifiers[src.jurisdiction];
  const codes = await distinctCodes(src);
  const points: { lon: number; lat: number; type: HousingType }[] = [];
  const stats: Record<string, unknown> = {};

  for (const type of HOUSING_TYPES) {
    const raw = codes.filter((c) => classify({ [src.codeField]: c.value }) === type);
    const candidates = raw.reduce((s, c) => s + c.count, 0);
    if (raw.length === 0) throw new Error(`${src.jurisdiction}: no ${type} codes found`);

    const { data: idData } = await cachedArcgis<{ objectIds: number[] | null }>(
      queryUrl(src.layerUrl, { where: sqlIn(src.codeField, raw.map((c) => c.value)), returnIdsOnly: "true" }),
    );
    const sample = evenSample(idData.objectIds ?? [], src.targets[type]);

    const outFields = [src.codeField, ...(src.extraFields ?? []), ...(src.join ? [src.join.keyField] : [])];
    const features: Feature[] = [];
    for (const ids of chunk(sample, 100)) {
      const { data } = await cachedArcgis<{ features: Feature[] }>(
        queryUrl(src.layerUrl, {
          objectIds: ids.join(","),
          outFields: outFields.join(","),
          returnGeometry: src.join ? "false" : "true",
          outSR: "4326",
          geometryPrecision: "6",
        }),
      );
      features.push(...data.features);
    }

    let geometries: Map<string, number[][][]> | null = null;
    if (src.join) {
      const { keyField, geomLayerUrl, geomKeyField, numericKey } = src.join;
      geometries = new Map();
      const keys = [...new Set(features.map((f) => f.attributes[keyField]).filter((k) => k != null).map(String))];
      for (const group of chunk(keys, 50)) {
        const where = numericKey
          ? `${geomKeyField} IN (${group.join(",")})`
          : sqlIn(geomKeyField, group);
        const { data } = await cachedArcgis<{ features: Feature[] }>(
          queryUrl(geomLayerUrl, { where, outFields: geomKeyField, returnGeometry: "true", outSR: "4326", geometryPrecision: "6" }),
        );
        for (const f of data.features) {
          const k = String(f.attributes[geomKeyField]);
          if (f.geometry?.rings && !geometries.has(k)) geometries.set(k, f.geometry.rings);
        }
      }
    }

    let excluded = 0;
    let noGeometry = 0;
    let outOfArea = 0;
    for (const f of features) {
      if (classify(f.attributes) !== type) {
        excluded++;
        continue;
      }
      const rings = geometries ? geometries.get(String(f.attributes[src.join!.keyField])) : f.geometry?.rings;
      const c = rings ? polygonCentroid(rings) : null;
      if (!c) {
        noGeometry++;
        continue;
      }
      const [lon, lat] = c;
      if (!withinBbox({ lat, lon }, PARCEL_BBOX)) {
        outOfArea++;
        continue;
      }
      points.push({ lon: round(lon, 5), lat: round(lat, 5), type });
    }

    const kept = points.filter((p) => p.type === type).length;
    stats[type] = {
      codes: raw.map((c) => c.value),
      candidateParcels: candidates,
      sampled: sample.length,
      kept,
      excluded,
      noGeometry,
      outOfArea,
    };
    log.push(
      `${src.jurisdiction} ${type}: ${candidates} candidates, sampled ${sample.length}, kept ${kept}` +
        (excluded + noGeometry + outOfArea
          ? ` (dropped: ${excluded} reclassified, ${noGeometry} no geometry, ${outOfArea} outside area)`
          : ""),
    );
  }
  return { points, stats };
}

async function main() {
  const log: string[] = [];

  // Data centers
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
  const byStatus = Object.fromEntries(
    DATA_CENTER_STATUSES.map((s) => [s, dataCenters.filter((d) => d.status === s).length]),
  );
  const byPrecision = Object.fromEntries(
    COORDINATE_PRECISIONS.map((p) => [p, dataCenters.filter((d) => d.precision === p).length]),
  );
  const states = new Set(dataCenters.map((d) => d.state)).size;
  log.push(`Sue CSV: ${rows.length + rejected.length} rows, ${rejected.length} rejected, ${dataCenters.length} sites in ${states} states and territories`);
  for (const r of rejected) log.push(`  rejected line ${r.line} (${r.id || "no id"}): ${r.reason}`);

  const root = process.cwd();
  const jurisdictions = JURISDICTIONS.map((j) => j.id);
  const registryOnly = process.argv.includes("--datacenters-only");
  const registryManifest = {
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
  };

  const writeRegistry = async () => {
    await writeFile(path.join(root, "data", "data-centers.json"), JSON.stringify(dataCenters, null, 1) + "\n");
    await writeFile(path.join(root, PINS_FILE), JSON.stringify(pinsGeoJson(dataCenters)));
    const detailDir = path.join(root, DETAIL_DIR);
    await rm(detailDir, { recursive: true, force: true });
    await mkdir(detailDir, { recursive: true });
    for (const [state, sites] of detailsByState(dataCenters)) {
      await writeFile(path.join(detailDir, `${state}.json`), JSON.stringify(sites));
    }
  };

  // Distances, using every status, for the summary only. The app recomputes
  // them in the browser so status filters apply.
  const bandCountsFor = (points: ParcelPoint[]) => {
    const bandCounts = Object.fromEntries(
      HOUSING_TYPES.map((t) => [t, Array.from({ length: DISTANCE_BAND_COUNT }, () => 0)]),
    );
    for (const [lon, lat, , t] of points) {
      bandCounts[HOUSING_TYPES[t]][distanceBand(nearestMiles(lat, lon, dataCenters))]++;
    }
    return bandCounts;
  };

  await mkdir(path.join(root, "data"), { recursive: true });
  await mkdir(path.join(root, "public", "data"), { recursive: true });

  if (registryOnly) {
    await writeRegistry();
    const manifestFile = path.join(root, "data", "manifest.json");
    const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
    const parcels = JSON.parse(await readFile(path.join(root, "public", "data", "parcels.json"), "utf8")) as ParcelDataset;
    manifest.dataCenters = registryManifest;
    manifest.parcels.bandCountsAllStatuses = bandCountsFor(parcels.points);
    await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
    log.push(`Wrote ${dataCenters.length} data centers; parcels left as committed.`);
    console.log(log.join("\n"));
    return;
  }

  // Parcels
  const points: ParcelPoint[] = [];
  const parcelStats: Record<string, unknown> = {};
  for (const src of PARCEL_SOURCES) {
    const { points: pts, stats } = await buildParcels(src, log);
    parcelStats[src.jurisdiction] = stats;
    const j = jurisdictions.indexOf(src.jurisdiction);
    for (const p of pts) points.push([p.lon, p.lat, j, HOUSING_TYPES.indexOf(p.type)]);
  }

  const parcels: ParcelDataset = {
    generatedAt: sue.fetchedAt.slice(0, 10),
    jurisdictions,
    housingTypes: [...HOUSING_TYPES],
    points,
  };

  const manifest = {
    dataCenters: registryManifest,
    parcels: {
      total: points.length,
      sources: PARCEL_SOURCES.map((s) => ({
        jurisdiction: s.jurisdiction,
        publisher: s.publisher,
        url: s.portal,
        stats: parcelStats[s.jurisdiction],
      })),
      bandCountsAllStatuses: bandCountsFor(points),
    },
  };

  await writeRegistry();
  await writeFile(path.join(root, "public", "data", "parcels.json"), JSON.stringify(parcels));
  await writeFile(path.join(root, "data", "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  log.push(`Wrote ${dataCenters.length} data centers and ${points.length} parcels.`);
  console.log(log.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
