import dataCenters from "@/data/data-centers.json";
import { ogImage } from "@/lib/og";

// Nothing here depends on the request, so the image is rendered once at build time.
export function GET() {
  return ogImage({ kind: "site" }, dataCenters.length);
}
