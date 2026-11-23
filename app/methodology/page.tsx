import type { Metadata } from "next";
import Link from "next/link";
import dataCenters from "@/data/data-centers.json";
import manifest from "@/data/manifest.json";
import { DISTANCE_BAND_LABELS, JURISDICTIONS, STATUS_LABELS, type DataCenter, type DataCenterStatus } from "@/lib/domain";

export const metadata: Metadata = {
  title: "Methodology and sources: Data Center Proximity",
  description: "How distances are measured, where the data comes from, and what it can't tell you.",
};

const dcs = dataCenters as DataCenter[];
const approximateCount = dcs.filter((d) => d.precision !== "exact").length;
const parcelSources = manifest.parcels.sources;
const jurisdictionName = (id: string) => JURISDICTIONS.find((j) => j.id === id)?.name ?? id;

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

const linkClass = "break-words text-blue-700 underline underline-offset-2 dark:text-blue-300";

export default function MethodologyPage() {
  const dc = manifest.dataCenters;
  return (
    <main className="mx-auto max-w-2xl space-y-8 px-4 py-6 text-[15px] leading-relaxed text-neutral-800 md:py-10 dark:text-neutral-200">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm text-blue-700 dark:text-blue-300">
        ← Back to the map
      </Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold leading-tight">Methodology and sources</h1>
        <p>How the distances on this site are measured, where each dataset comes from, and what the numbers can&apos;t tell you.</p>
      </header>

      <div role="note" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
        <p className="font-semibold">Read this before relying on a number</p>
        <p>
          This is a screening tool, not a survey. Distances are straight lines to a single point for each data center,
          not to the building or property line, and not driving distance. {approximateCount} of the {dc.kept} sites
          in this area have only an approximate location (the center of a city or county), so the distance to those
          sites can be off by several miles. Records can lag behind permits, sales and cancellations. Check county
          records and visit the area before making a decision.
        </p>
      </div>

      <Section id="distance" title="How distance is measured">
        <p>
          When you search an address, the U.S. Census Bureau geocoder turns it into a latitude and longitude and tells
          us which county or city it&apos;s in. We then compute the great-circle (haversine) distance, using an Earth
          radius of 3,958.8 miles, from that point to every data center that matches your status filters, and list
          them from closest to farthest.
        </p>
        <p>
          &ldquo;Use my location&rdquo; asks your browser for your device&apos;s position and measures from there the
          same way. The position stays in your browser: it isn&apos;t sent to our server or the Census geocoder, and
          it isn&apos;t stored. Because of that we can&apos;t look up your county, so we treat a location as covered
          when it is within 2 miles of a sampled home. Near a county line that can count a spot just outside the
          area as covered, or the reverse.
        </p>
        <p>
          On the map, each sampled home is colored by its straight-line distance to the nearest data center that
          matches your filters, using these bands: {DISTANCE_BAND_LABELS.join(", ")}. A home exactly on a band edge
          (for example, exactly 1 mile) falls in the closer band.
        </p>
        <p>
          Searches only work for addresses in {JURISDICTIONS.map((j) => j.name).join(", ")}. For an address elsewhere
          we tell you which county it&apos;s in rather than giving a distance. Data centers outside these places, up to
          about 10 miles past their edges (including sites in D.C., Maryland, West Virginia and neighboring Virginia
          counties), are still counted, because a nearby site across a county line matters to a home.
        </p>
      </Section>

      <Section id="data-centers" title="Data centers">
        <p>
          Every data center on this site comes from the{" "}
          <a href={dc.page} className={linkClass}>
            US Data Center Registry
          </a>{" "}
          published by SueDataCenters.org, downloaded on {dc.fetchedAt} from{" "}
          <a href={dc.url} className={linkClass}>
            {dc.url}
          </a>
          . Of its {dc.sourceRows.toLocaleString()} rows, {dc.rejectedRows} failed validation and {dc.kept} fall in or
          near the covered area. We show every status, including cancelled projects, and nothing is hidden by default:{" "}
          {Object.entries(dc.byStatus)
            .map(([s, n]) => `${STATUS_LABELS[s as DataCenterStatus].toLowerCase()} ${n}`)
            .join(", ")}
          .
        </p>
        <p>
          The registry&apos;s status and community reception fields (contested, opposed, in litigation) are shown as
          published. We don&apos;t add, remove or move any sites. If a record looks wrong, the detail view links to its
          registry page, which explains how to send a correction.
        </p>
        <div className="space-y-2 rounded-xl bg-neutral-100 p-4 text-sm dark:bg-neutral-900">
          <p className="font-semibold">Citation and license</p>
          <p>
            SueDataCenters.org, &ldquo;US Data Center Registry,&rdquo; version 1.35.1, November 5, 2026,{" "}
            <a href="https://suedatacenters.org/data-centers/data" className={linkClass}>
              https://suedatacenters.org/data-centers/data
            </a>
            . Base data: Compute Atlas v1.35.1,{" "}
            <a href="https://doi.org/10.5281/zenodo.22284476" className={linkClass}>
              https://doi.org/10.5281/zenodo.22284476
            </a>
            .
          </p>
          <p>
            Both are licensed under{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/" className={linkClass}>
              Creative Commons Attribution 4.0 International (CC BY 4.0)
            </a>
            . Compute Atlas compiled the base survey; SueDataCenters.org added joins, corrections and additional
            records. This site changed the data only by filtering it to Northern Virginia and nearby areas and
            converting it to a smaller file.
          </p>
        </div>
      </Section>

      <Section id="homes" title="Homes on the map">
        <p>
          The colored dots are a sample of {manifest.parcels.total.toLocaleString()} residential parcels, not every
          home. For each jurisdiction we pulled the parcels whose land-use code matches the housing type, took an
          evenly spaced sample of them (the same sample every time the data is rebuilt), and placed a dot at each
          parcel&apos;s center. There are no prices or owner names.
        </p>
        <p>
          <strong>Buying</strong> shows types that are usually owner-occupied: single-family detached homes,
          townhouses, duplexes and condos. <strong>Renting</strong> shows apartment buildings and other multifamily
          rental properties. The split comes from each jurisdiction&apos;s land-use codes, which describe the building,
          not whether the current occupant owns or rents.
        </p>
        <div className="-mx-4 overflow-x-auto px-4">
          <table className="w-full min-w-[22rem] text-left text-sm">
            <caption className="sr-only">Parcel sample by jurisdiction</caption>
            <thead>
              <tr className="border-b border-neutral-300 dark:border-neutral-700">
                <th className="py-2 pr-3 font-semibold">Jurisdiction</th>
                <th className="py-2 pr-3 font-semibold">Buying</th>
                <th className="py-2 font-semibold">Renting</th>
              </tr>
            </thead>
            <tbody>
              {parcelSources.map((s) => (
                <tr key={s.jurisdiction} className="border-b border-neutral-200 align-middle dark:border-neutral-800">
                  <td className="pr-3">
                    <a href={s.url} className={`${linkClass} inline-flex min-h-11 items-center`}>
                      {jurisdictionName(s.jurisdiction)}
                    </a>
                  </td>
                  <td className="py-2 pr-3">
                    {s.stats.owner.kept.toLocaleString()} of {s.stats.owner.candidateParcels.toLocaleString()}
                  </td>
                  <td className="py-2">
                    {s.stats.rental.kept.toLocaleString()} of {s.stats.rental.candidateParcels.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Each cell is the number of sampled parcels shown on the map, out of all parcels matching that housing
          type. Rental counts are parcels, and one apartment parcel can hold hundreds of units.
        </p>
      </Section>

      <Section id="approximations" title="Known approximations, by jurisdiction">
        <dl className="space-y-4">
          <div>
            <dt className="font-semibold">Loudoun County</dt>
            <dd>
              The county&apos;s planning land-use layer records the building type but not tenure. Its multifamily
              category (garden, mid-rise and high-rise buildings) includes both apartment and condo buildings, and we
              treat all of it as rental. Some Loudoun condo buildings therefore appear under Renting and not under
              Buying. Single-family detached, single-family attached and stacked townhouses appear under Buying.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Fairfax County, including Tysons</dt>
            <dd>
              Uses the Tax Administration land-use descriptions, which do separate condo and rental buildings.{" "}
              {parcelSources.find((s) => s.jurisdiction === "fairfax")!.stats.rental.noGeometry} sampled rental and{" "}
              {parcelSources.find((s) => s.jurisdiction === "fairfax")!.stats.owner.noGeometry} sampled owner records
              had no matching parcel shape and were dropped.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Prince William County</dt>
            <dd>
              Uses the assessor&apos;s use codes. Homes that still carry a residential code but are described as bought
              for a data center project are excluded.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">City of Manassas</dt>
            <dd>
              The city doesn&apos;t publish a legend for its use codes, so we worked out their meanings from the records
              themselves: detached, semi-detached and townhouse codes and condo unit codes under Buying, and apartment
              complexes plus condo units held by a single apartment owner (codes ending in &ldquo;R&rdquo;) under
              Renting. Expect some misclassified parcels.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">City of Manassas Park</dt>
            <dd>
              The city has no public parcel service. We use the Virginia statewide parcel layer (VGIN) and the
              city&apos;s tax table as republished by the Virginia Institute of Marine Science, which dates from the
              third quarter of 2022, so newer construction is missing. Classes follow the state land book: detached,
              townhouse and condo under Buying, apartment complexes under Renting. Only{" "}
              {parcelSources.find((s) => s.jurisdiction === "manassas_park")!.stats.rental.candidateParcels} apartment
              parcels exist in that data, so Renting shows very few dots there.
            </dd>
          </div>
        </dl>
      </Section>

      <Section id="other-sources" title="Other sources">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Address lookup:{" "}
            <a href="https://geocoding.geo.census.gov/geocoder/" className={linkClass}>
              U.S. Census Bureau Geocoder
            </a>
            , current benchmark and vintage. Addresses you search are sent to the Census Bureau to be located.
          </li>
          <li>
            Base map:{" "}
            <a href="https://openfreemap.org" className={linkClass}>
              OpenFreeMap
            </a>{" "}
            tiles, ©{" "}
            <a href="https://openmaptiles.org" className={linkClass}>
              OpenMapTiles
            </a>
            , data ©{" "}
            <a href="https://www.openstreetmap.org/copyright" className={linkClass}>
              OpenStreetMap contributors
            </a>
            .
          </li>
        </ul>
      </Section>

      <Link href="/" className="inline-flex min-h-11 items-center text-sm text-blue-700 dark:text-blue-300">
        ← Back to the map
      </Link>
    </main>
  );
}
