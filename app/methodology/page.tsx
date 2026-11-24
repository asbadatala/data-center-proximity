import type { Metadata } from "next";
import Link from "next/link";
import airMonitorsJson from "@/public/data/air-monitors.json";
import airPermitsJson from "@/data/air-permits.json";
import manifest from "@/data/manifest.json";
import {
  ENVIRONMENT_NOTE,
  POLLUTANTS,
  type AirMonitorsDataset,
  type AirPermitsDataset,
} from "@/lib/environment";
import { ATTAINS_LINES_URL } from "@/lib/attains";
import { formatDate } from "@/lib/format";
import { DISTANCE_BAND_LABELS, JURISDICTIONS, STATUS_LABELS, type DataCenterStatus } from "@/lib/domain";

export const metadata: Metadata = {
  title: "Methodology and sources: Data Center Proximity",
  description: "How distances are measured, where the data comes from, and what it can't tell you.",
};

const { exact, ...notExact } = manifest.dataCenters.byPrecision;
const approximateCount = manifest.dataCenters.kept - exact;
const jurisdictionList = JURISDICTIONS.map((j) => j.name).join(", ");
const parcelSources = manifest.parcels.sources;
const airPermits = airPermitsJson as AirPermitsDataset;
const airMonitors = airMonitorsJson as AirMonitorsDataset;
const airSites = Object.values(airPermits.sites);
const airMatched = (c: "exact" | "likely") =>
  airSites.filter(
    (rs) =>
      rs.some((r) => r.confidence === c && r.permit) && (c === "exact" || !rs.some((r) => r.confidence === "exact" && r.permit)),
  ).length;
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
          not to the building or property line, and not driving distance.{" "}
          {approximateCount.toLocaleString()} of the {dc.kept.toLocaleString()} sites have only an approximate
          location (usually the center of a city or county), so the distance to those sites can be off by several
          miles. Every such distance is marked approximate. Records can lag behind permits, sales and cancellations. Check county
          records and visit the area before making a decision.
        </p>
      </div>

      <Section id="distance" title="How distance is measured">
        <p>
          When you pick an address suggestion, the distance is measured from that suggestion&apos;s coordinates.
          Searching without one, or opening a shared link, uses the U.S. Census Bureau geocoder to turn the address
          into a latitude and longitude and to tell us which county or city it&apos;s in. We then compute the
          great-circle (haversine) distance, using an Earth
          radius of 3,958.8 miles, from that point to every data center that matches your status filters, and show
          the closest. Hovering or tapping any pin shows its distance from the point too.
        </p>
        <p>
          &ldquo;Use my location&rdquo; asks your browser for your device&apos;s position and measures from there the
          same way. The precise position stays in your browser: it isn&apos;t sent to the Census geocoder, it isn&apos;t
          stored, and it isn&apos;t put in a link. Address suggestions are biased to the map center. If location access
          was already allowed, that bias uses your position rounded to about a kilometer instead, and only to rank
          streets.
        </p>
        <p>
          Searches work for any U.S. address the Census geocoder can match, including D.C., Puerto Rico and the other
          territories. The result shows the nearest site and the four after it. When a site&apos;s map point isn&apos;t
          exact, its distance is shown with &ldquo;≈&rdquo; and the reason: the registry placed it at the center of a
          city or county ({notExact.approximate.toLocaleString()} sites), from a street address (
          {notExact.address.toLocaleString()}), or as one point for several sites (
          {notExact.representative_multi_site.toLocaleString()}). We still show these sites, because a nearby
          project with a rough location is more useful to know about than to hide.
        </p>
        <p>
          Every site is its own dot at every zoom, smaller when the whole country is on screen. A hollow dot is a site
          whose coordinates are only approximate. In Northern Virginia, each sampled home is
          colored by its straight-line distance to the nearest data center that matches your filters, using these bands: {DISTANCE_BAND_LABELS.join(", ")}. A home exactly on a band edge
          (for example, exactly 1 mile) falls in the closer band.
        </p>
        <p>
          Some detail is still only available in Northern Virginia ({jurisdictionList}): the sampled homes, air
          permits, EPA compliance records and impaired streams. Sites with that extra detail carry a &ldquo;Deep
          data&rdquo; badge.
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
          . Of its {dc.sourceRows.toLocaleString()} rows, {dc.rejectedRows} failed validation and{" "}
          {dc.kept.toLocaleString()} are shown, across {dc.states} states and territories. We show every status, including cancelled projects, and nothing is hidden by default:{" "}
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
            records. This site changed the data only by converting it to smaller files: one with
            every site&apos;s map point, and one per state with the full records.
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

      <Section id="environmental-context" title="Environmental context">
        <p>
          A site&apos;s detail view lists public records about the air permits that may cover it. {ENVIRONMENT_NOTE}{" "}
          These records describe what a facility is permitted to run and how regulators have inspected it, not what it
          actually releases, and we don&apos;t score or rank sites.
        </p>
        <h3 className="font-semibold">Air permits: Virginia DEQ</h3>
        <p>
          The Virginia Department of Environmental Quality publishes a list of{" "}
          <a href={airPermits.deq.url} className={linkClass}>
            issued air permits for data centers
          </a>
          . We keep the {airPermits.deq.permits} permit registrations in the five covered jurisdictions, using the most
          recent permit for each registration number. DEQ&apos;s website refuses automated downloads, so the list and
          the permit PDFs come from the{" "}
          <a href="https://web.archive.org/" className={linkClass}>
            Internet Archive
          </a>
          &apos;s copies of those exact pages ({airPermits.deq.via}). The detail view links to DEQ&apos;s own copy of each
          permit. Permits are Virginia public records.
        </p>
        <p>
          Generator counts are read from each permit&apos;s equipment table. Permits list generators in many layouts,
          so we only report a count when the table&apos;s numbers agree with each other; otherwise the detail view says
          the count couldn&apos;t be read. That happened for {airPermits.deq.permits - airPermits.deq.pdfsRead} of{" "}
          {airPermits.deq.permits} permits. Tables are read whole: equipment permitted earlier counts too, and
          equipment a permit replaces does not. Permits that are scans are read by optical character recognition
          (OCR) when the scan&apos;s own text layer is unusable, and only when every row starts with its count and
          each engine&apos;s kilowatts agree with its horsepower. &ldquo;Emergency&rdquo; and &ldquo;non-emergency&rdquo; follow the
          permit&apos;s own wording, and megawatts are the generators&apos; rated output added together. Being permitted
          to run a generator is not the same as running it.
        </p>
        <h3 className="font-semibold">Air compliance: EPA ECHO</h3>
        <p>
          Status, permit class, compliance, inspections, formal enforcement actions and penalties come from the EPA&apos;s{" "}
          <a href={airPermits.echo.url} className={linkClass}>
            Enforcement and Compliance History Online (ECHO)
          </a>{" "}
          air facility search, retrieved {formatDate(airPermits.echo.retrieved)}. ECHO counts inspections, actions and
          penalties over the last five years, and quarters in violation over the last twelve quarters. ECHO data is a
          U.S. government work in the public domain. Each detail view links to ECHO&apos;s full facility report.
        </p>
        <h3 className="font-semibold">How records are matched to sites</h3>
        <p>
          The registry, DEQ and ECHO don&apos;t share an identifier, and the registry has no street addresses, so we
          match by operator, building code, name and distance. DEQ permits join to ECHO through the registration
          number at the end of ECHO&apos;s Virginia source ID, an identical name, or the one ECHO facility at an
          address the permit names. Each permit&apos;s cover page says where its equipment is, with building labels
          such as &ldquo;VA5&rdquo;; we use those labels as building codes and place the addresses on the map with
          the U.S. Census geocoder, since ECHO&apos;s own coordinates are often a shared placeholder.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Exact</strong>: the same operator and the same building code, such as &ldquo;Aligned IAD-03&rdquo;
            and &ldquo;Aligned Data Centers IAD03&rdquo;.
          </li>
          <li>
            <strong>Possible match</strong>: the same operator plus a shared distinctive name, or locations within a
            quarter mile when both are precise, or the operator&apos;s only site and only permit in a county. These are
            labeled &ldquo;possible match, not confirmed&rdquo; with the reason.
          </li>
          <li>
            A permit for one building is not matched to a different building code of the same operator, however
            close. Anything more than 3 miles from every point we have is not matched.
          </li>
          <li>
            Plausible matches that fall short of these rules, such as the same operator a third of a mile away, or a
            building code more than 3 miles away, are <strong>not shown</strong>. They are flagged for manual review
            in the report below, because a wrong match is worse than none.
          </li>
          <li>
            A site with no match says why it is not expected to have one when it is proposed, cancelled, approved or
            under construction. An operating site says only that no permit was matched; it may be filed under another
            name.
          </li>
        </ul>
        <p>
          Of the {airSites.length} registry sites in the covered jurisdictions, {airMatched("exact")} have an exact
          permit match, {airMatched("likely")} more have only possible matches, and{" "}
          {airSites.filter((rs) => rs.length === 0).length} have no match. A permit can cover a campus of several
          registry sites. Many registry sites have only approximate locations, so distance can rule a match out but
          never confirm one for them. Every match and non-match, with its reason, is listed in a review report kept
          with this site&apos;s data (<code>data/review/air-permit-matches.md</code>).
        </p>
        <h3 id="air-monitors" className="font-semibold">
          Air monitors: EPA Air Quality System
        </h3>
        <p>
          After a search, the result shows the nearest regulatory air monitor and its {airMonitors.year} annual average,
          from EPA&apos;s{" "}
          <a href={airMonitors.url} className={linkClass}>
            annual summary file
          </a>{" "}
          (downloaded {formatDate(airMonitors.asOf)}). EPA&apos;s query API needs a key, so we use this public download
          instead. If the nearest monitor doesn&apos;t measure PM2.5, the nearest one that does is shown too. Distances
          are straight lines from the searched address. The file covers {airMonitors.monitors.length} monitors across the
          United States. EPA data is in the public domain.
        </p>
        <p>
          Values are the annual mean as measured, including days EPA flags for wildfire smoke and other exceptional
          events. Where a site runs more than one monitor for a pollutant, we use the one EPA marks complete with the
          most samples. &ldquo;Incomplete year&rdquo; means EPA&apos;s completeness check found too few samples in at
          least one quarter. The federal limits are the national annual standards: {POLLUTANTS.pm25.standard}{" "}
          {POLLUTANTS.pm25.unit} for PM2.5 (set in 2024) and {POLLUTANTS.no2.standard} {POLLUTANTS.no2.unit} for NO2.
          EPA judges PM2.5 against its standard with a three-year average, so a single year above or below the limit
          isn&apos;t a finding either way, and recent years may not yet be certified. A monitor measures the air where
          it stands, which can differ from the air at a home miles away. We don&apos;t show ozone, whose standard also
          rests on a three-year value.
        </p>
        <p>
          When the site has an AirNow key, the same row also shows the current Air Quality Index from{" "}
          <a href="https://www.airnow.gov/" className={linkClass}>
            EPA AirNow
          </a>
          : the highest NowCast AQI among the pollutants AirNow reports, which also gives the main pollutant, and the hour it
          was observed. Each pollutant comes from the closest AirNow monitor within 50 miles, and the row names that
          monitor, so the reading describes the air at the monitor, which can be miles from the searched address.
          If AirNow&apos;s service is rate limited or down, the same reading is taken from AirNow&apos;s public hourly
          observation file, which lists the same monitors. AirNow data is preliminary and can change after quality
          checks. A reading older than four hours isn&apos;t shown, and times are in your time zone. When AirNow has no
          current reading, the row shows the {airMonitors.year} annual monitor average alone, labeled as one. Live air quality is looked up only for a searched address, which is already sent to a server;
          it is skipped for &ldquo;Use my location&rdquo;, so that precise position isn&apos;t sent for air quality.
        </p>
        <h3 id="impaired-streams" className="font-semibold">
          Impaired streams: EPA ATTAINS
        </h3>
        <p>
          The optional &ldquo;Impaired streams&rdquo; map layer covers the whole country. Zoom in to street level and it
          shows the stream and river segments that states and tribes reported to EPA as impaired (Integrated Report
          categories 4 and 5) in their latest EPA-approved assessment. Each map tile is looked up live from EPA&apos;s{" "}
          <a href={ATTAINS_LINES_URL} className={linkClass}>
            ATTAINS assessment map service
          </a>{" "}
          and kept for a day. Lakes and reservoirs aren&apos;t included. Lines are simplified to about 20 meters, so they
          can sit slightly off the mapped stream. If EPA&apos;s service is down, the layer shows an
          &ldquo;unavailable&rdquo; note instead of streams. EPA data is in the public domain.
        </p>
        <p>
          Tapping a stream shows its name, the groups of causes EPA lists for it (such as &ldquo;bacteria&rdquo; or
          &ldquo;impaired aquatic life, cause unknown&rdquo;), its category, and its distance from the searched
          address. The map service only publishes these cause groups; each stream&apos;s EPA waterbody report, linked
          from the popup, names the specific causes and their likely sources. Category 4A means a cleanup plan (TMDL)
          is approved, and category 5 means one is still needed.
        </p>
        <p>
          States send EPA a new assessment every two years, and EPA takes months to approve it. For streams with
          newer data, the popup shows the state&apos;s newest assessment with an &ldquo;Awaiting EPA approval&rdquo;
          tag when EPA hasn&apos;t approved it yet. &ldquo;Read more&rdquo; sets it beside the newest EPA-approved
          assessment, marks the uses whose status changed, and lists the causes with the year each was first listed,
          the cleanup plan, the likely sources and the assessment dates. This comes from the{" "}
          <a href="https://www.epa.gov/waterdata/attains" className={linkClass}>
            ATTAINS web services
          </a>
          . A cleanup plan is named only when ATTAINS lists one for the stream; otherwise the detail says none is
          recorded yet. A newest assessment can still change before EPA approves it. When the ATTAINS web services can&apos;t be reached, the detail shows only the EPA-approved assessment from the map service.
        </p>
      </Section>

      <Section id="other-sources" title="Other sources">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Address suggestions:{" "}
            <a href="https://photon.komoot.io" className={linkClass}>
              Photon
            </a>
            , ©{" "}
            <a href="https://www.openstreetmap.org/copyright" className={linkClass}>
              OpenStreetMap
            </a>{" "}
            contributors. The text you type is sent to Photon to list matching US streets. Picking one uses its
            coordinates. A search with no suggestion, and a shared link, still go to the{" "}
            <a href="https://geocoding.geo.census.gov/geocoder/" className={linkClass}>
              U.S. Census Bureau Geocoder
            </a>
            , current benchmark and vintage.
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
