import manifest from "@/data/manifest.json";
import airMonitors from "@/public/data/air-monitors.json";

/** Busts browser cache for static registry files when `npm run data` or refresh updates them. */
export const REGISTRY_DATA_VERSION = manifest.dataCenters.fetchedAt;

export const AIR_MONITORS_DATA_VERSION = airMonitors.asOf;