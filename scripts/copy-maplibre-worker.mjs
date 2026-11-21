// MapLibre locates its web worker relative to its own module URL, which the
// Next bundler doesn't preserve. Serve the worker as a static file instead.
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("public/maplibre", { recursive: true });
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/maplibre/maplibre-gl-worker.mjs");
