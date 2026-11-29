import Link from "next/link";
import { SITE_NAME } from "@/lib/site";
import { SATELLITE_ATTRIBUTION, type MapBasemap } from "@/lib/map-layers";

/** The short credit in the map corner. It links to the full list of sources and their licenses. */
export default function MapCredit({ basemap }: { basemap: MapBasemap }) {
  const credit =
    basemap === "satellite" ? `${SITE_NAME} · © ${SATELLITE_ATTRIBUTION}` : `${SITE_NAME} · © OpenStreetMap · Sue registry`;
  return (
    <Link
      href="/methodology#sources"
      data-map-overlay
      aria-label={`${credit}. Sources and credits`}
      className={
        basemap === "satellite"
          ? "pointer-events-auto fixed bottom-2 left-2 z-10 block max-w-[calc(100%-5.5rem)] min-h-11 rounded-lg bg-white/95 px-2 py-1.5 text-left text-[11px] leading-snug text-neutral-800 underline decoration-neutral-400 underline-offset-2 shadow-md ring-1 ring-black/5 focus-visible:outline-2 focus-visible:outline-blue-600 dark:bg-neutral-900/95 dark:text-neutral-100 dark:ring-white/10"
          : "pointer-events-auto fixed bottom-1 left-2 z-10 inline-flex min-h-11 items-end pb-1 text-[11px] leading-none text-neutral-800 underline decoration-neutral-400 underline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-neutral-100 dark:decoration-neutral-500"
      }
    >
      {credit}
    </Link>
  );
}
