import raw from "@/data/data-centers.json";
import type { DataCenter } from "./domain";

/** The static registry. The model never sees it; only applyQuery does. */
export function loadRegistry(): readonly DataCenter[] {
  return raw as DataCenter[];
}
