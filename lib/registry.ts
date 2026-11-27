import raw from "@/data/data-centers.json";
import type { DataCenter } from "./domain";

/** The static registry. The model never sees this list; fact gathering reads it in our code. */
export function loadRegistry(): readonly DataCenter[] {
  return raw as DataCenter[];
}
