import type { Metadata } from "next";
import Link from "next/link";
import airMonitorsJson from "@/public/data/air-monitors.json";
import manifest from "@/data/manifest.json";
import layersManifest from "@/data/layers-manifest.json";
import {
  ENVIRONMENT_NOTE,
  MONITOR_NEARBY_MILES,
  MONITOR_REGIONAL_MILES,
  POLLUTANTS,
  type AirMonitorsDataset,
} from "@/lib/environment";
import { ATTAINS_LINES_URL } from "@/lib/attains";
import { formatDate } from "@/lib/format";
import { STATUS_LABELS, type DataCenterStatus } from "@/lib/domain";
import { SATELLITE_ATTRIBUTION } from "@/lib/map-layers";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Methodology and sources",
  description: "How distances are measured, where the data comes from, and what it can't tell you.",
  alternates: { canonical: "/methodology" },
};

const notExact = {
  approximate: manifest.dataCenters.byPrecision.approximate,
  address: manifest.dataCenters.byPrecision.address,
  representative_multi_site: manifest.dataCenters.byPrecision.representative_multi_site,
};
const airMonitors = airMonitorsJson as AirMonitorsDataset;
const sources = manifest.sources;
const merged = { dcnm: sources.dataCentersNearMe, epoch: sources.epochAi, osm: sources.openStreetMap };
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
        <p className="text-sm font-semibold">{SITE_NAME}</p>
        <h1 className="text-2xl font-semibold leading-tight">Methodology and sources</h1>
        <p>How the distances on this site are measured, where each dataset comes from, and what the numbers can&apos;t tell you.</p>
      </header>

      <div role="note" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
        <p className="font-semibold">Read this before relying on a number</p>
        <p>
          This is a screening tool, not a survey. Distances are straight lines to a single point for each data center,
          not to the building or property line, and not driving distance.{" "}
          {(notExact.approximate + notExact.representative_multi_site).toLocaleString()} of the {dc.kept.toLocaleString()} sites
          have a location the registry marks as approximate, or share one point with other sites. The registry
          doesn&apos;t say how approximate, so a distance to one of those is marked &ldquo;≈&rdquo;.{" "}
          {notExact.address.toLocaleString()} are placed from a published street address and are usually within a few
          hundred feet. Records can lag behind permits, sales and cancellations. Check county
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
          territories. The result shows the nearest site and the four after it. A site whose location the registry marks
          approximate ({notExact.approximate.toLocaleString()} sites) or one point for several sites (
          {notExact.representative_multi_site.toLocaleString()}) is marked &ldquo;≈&rdquo;. A street address ({notExact.address.toLocaleString()} sites) is usually within a few hundred
          feet and is shown as a number. We still show the rough locations, because a nearby project is more useful to
          know about than to hide.
        </p>
        <p>
          Every site is its own dot at every zoom, smaller when the whole country is on screen. A hollow dot is a site
          whose coordinates are only approximate. A solid dot is a street address or a point checked on the building.
        </p>
        <p>Air quality and impaired waters cover the whole country.</p>
      </Section>

      <Section id="data-centers" title="Data centers">
        <p>
          The base is the{" "}
          <a href={dc.page} className={linkClass}>
            US Data Center Registry
          </a>{" "}
          published by SueDataCenters.org, downloaded on {dc.fetchedAt} from{" "}
          <a href={dc.url} className={linkClass}>
            {dc.url}
          </a>
          . Of its {dc.sourceRows.toLocaleString()} rows, {dc.rejectedRows} failed validation. Merged with{" "}
          {merged.dcnm.added.toLocaleString()} sites that only{" "}
          <a href={sources.dataCentersNearMe.page} className={linkClass}>
            Data Centers Near Me
          </a>{" "}
          lists, {dc.kept.toLocaleString()} are shown, across {dc.states} states and territories. We show every status, and nothing is hidden by default:{" "}
          {Object.entries(dc.byStatus)
            .map(([s, n]) => `${STATUS_LABELS[s as DataCenterStatus].toLowerCase()} ${n}`)
            .join(", ")}
          .
        </p>
        <p>
          Operating, under construction, permitted, and proposed are the registry&apos;s words for a project still in
          play. Cancelled or withdrawn is a project the registry lists as dropped, and it is left out of the nearest
          ranking unless it is the only status on the map. Denied (under appeal) is a project a local board has denied
          that is still in court. It has its own marker and it counts in that ranking. The registry still marks two of
          those as cancelled: Aligned Pataskala, OH, and Servistar Westfield, MA. We relabel those as Denied (under
          appeal) from the news reports linked on each site&apos;s page, and we drop the correction if the registry
          status changes. We have not yet reviewed the other 168 cancelled records for denials that are still in court;
          those stay cancelled, stay on the map, and stay out of the default nearest ranking.
        </p>
        <p>
          The registry&apos;s community reception fields (contested, opposed, in litigation) are shown as published.
          Where the registry marks a site&apos;s location approximate, Exa
          looks for one numbered street address on a page from the operator, a permit, a zoning decision, or county GIS.
          Exa returns the address and a link to that page, not coordinates. The U.S. Census Bureau geocoder places the
          address. The point is kept only when it falls in the same state and county as the registry record and within
          25 km of the original pin. Checked against sites whose location was already known, 97% of these points fell
          within 500 m. The rest of the registry stays as published. If a record looks wrong, the detail view links the
          address to its source, and the registry page explains how to send a correction.
        </p>
        <p>
          Data Centers Near Me, Epoch AI and OpenStreetMap are merged in, in that order. Two records are the same site
          when they are in the same county and within 500 m, or within 3 km with a matching name or operator. A
          registry pin that is only approximate also matches the one site of that name in its county. The most precise
          point wins: a parcel or surveyed point, then a building outline, then a street address, then a county center.
          That moved {(merged.dcnm.upgraded + merged.epoch.upgraded + merged.osm.upgraded).toLocaleString()} pins. A
          point we checked by hand is never moved, and a merge never changes a status. Likely matches that fail those
          rules, {sources.review.toLocaleString()} of them, are left for review rather than merged. Data Centers Near
          Me withholds the coordinates it has from Cleanview; we don&apos;t use them. Each site&apos;s page lists every
          source that has it.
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
            records. For the street-address placements above, the map point is the Census geocoder&apos;s, which is
            public domain.
          </p>
          <p>
            Data Centers Near Me, retrieved from{" "}
            <a href={sources.dataCentersNearMe.page} className={linkClass}>
              {sources.dataCentersNearMe.page}
            </a>{" "}
            on {sources.dataCentersNearMe.fetchedAt}, ODbL 1.0. It contains data © DataCentersExposed contributors
            (ODbL 1.0), © OpenStreetMap contributors (ODbL 1.0), and AI GridWatch (CC BY 4.0). Epoch AI, &ldquo;AI data
            centers,&rdquo;{" "}
            <a href={sources.epochAi.page} className={linkClass}>
              {sources.epochAi.page}
            </a>
            , CC BY 4.0. Data ©{" "}
            <a href="https://www.openstreetmap.org/copyright" className={linkClass}>
              OpenStreetMap contributors
            </a>
            , ODbL 1.0.
          </p>
          <p>
            The merged site database this site publishes is available under the{" "}
            <a href="https://opendatacommons.org/licenses/odbl/1-0/" className={linkClass}>
              Open Database License (ODbL) 1.0
            </a>
            , with the credits above. Download it as{" "}
            <a href="/data/sites.geojson" className={linkClass}>
              sites.geojson
            </a>{" "}
            (every site&apos;s pin, name, operator, status and precision), with each state&apos;s full records, sources included, at{" "}
            <code>/data/sites/XX.json</code> (for example{" "}
            <a href="/data/sites/VA.json" className={linkClass}>
              VA.json
            </a>
            ). The code is MIT.
          </p>
        </div>
      </Section>

      <Section id="environmental-context" title="Environmental context">
        <p>
          Each data center&apos;s detail view, and each search result, shows the air quality around that point. {ENVIRONMENT_NOTE}{" "}
          A monitor measures the air where it stands, from every source nearby, and we don&apos;t score or rank sites.
        </p>
        <h3 id="air-monitors" className="font-semibold">
          Air monitors: EPA Air Quality System
        </h3>
        <p>
          A search result and every data center&apos;s detail view show the nearest regulatory air monitor for PM2.5 (fine
          particles) and for NO2 (nitrogen dioxide, mostly from burning fuel), from EPA&apos;s{" "}
          <a href={airMonitors.url} className={linkClass}>
            annual summary file
          </a>{" "}
          for {airMonitors.year} (downloaded {formatDate(airMonitors.asOf)}). EPA&apos;s query API needs a key, so we use this
          public download instead. Each pollutant comes from the nearest monitor that measures it, and the row names that
          monitor and its straight-line distance. A monitor more than {MONITOR_NEARBY_MILES} miles away isn&apos;t used: the row
          says no monitor is in range instead. One more than {MONITOR_REGIONAL_MILES} miles away is labeled a regional reading,
          since it describes the wider area more than the spot. On a detail view the distance runs from the site&apos;s pin,
          so it is approximate whenever the pin is. The file covers {airMonitors.monitors.length} monitors across the United
          States. EPA data is in the public domain.
        </p>
        <p>
          Each pollutant has two readings, because EPA sets two kinds of limit. The <strong>average</strong> is the
          year&apos;s mean, against the annual standard: {POLLUTANTS.pm25.standard} {POLLUTANTS.pm25.unit} for PM2.5 (set in
          2024) and {POLLUTANTS.no2.standard} {POLLUTANTS.no2.unit} for NO2. The <strong>worst days</strong> (PM2.5) or{" "}
          <strong>worst hours</strong> (NO2) are the year&apos;s 98th percentile, the value EPA compares to the short-term
          standard: {POLLUTANTS.pm25.peakStandard} {POLLUTANTS.pm25.unit} over 24 hours for PM2.5, and{" "}
          {POLLUTANTS.no2.peakStandard} {POLLUTANTS.no2.unit} over one hour for NO2. Short bursts, such as diesel backup
          generators run for testing or an outage, barely move a yearly average, but they show up here. A worst-days or
          worst-hours value over its limit is highlighted.
        </p>
        <p>
          The <strong>trend</strong> is the annual average for each year from {airMonitors.trendFrom ?? airMonitors.year} to{" "}
          {airMonitors.year}, drawn as a small line with the annual limit dashed when it fits, and summarized as up, down
          or about the same. &ldquo;About the same&rdquo; means the first and last years are within 10% of each other. A
          year the monitor didn&apos;t report is skipped. The trend shows how the area&apos;s air changed, not why.
        </p>
        <p>
          Values are as measured, including days EPA flags for wildfire smoke and other exceptional events. Where a site
          runs more than one monitor for a pollutant, we use the one EPA marks complete with the most samples. Some
          monitors miss samples in part of a year; their values are shown as EPA published them. EPA judges compliance on three-year values, so a single year above or below a limit isn&apos;t a finding either
          way, and recent years may not yet be certified. We don&apos;t show ozone, which forms over a whole region and
          doesn&apos;t point to any one facility.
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
          current reading, only the annual monitor readings are shown. Live air quality is looked up for a searched
          address, which is already sent to a server, and for a data center&apos;s own location. It is skipped for
          &ldquo;Use my location&rdquo;, so that precise position isn&apos;t sent for air quality.
        </p>
        <h3 id="impaired-waters" className="font-semibold">
          {/* The old anchor, so links to #impaired-streams still land here. */}
          <span id="impaired-streams" />
          Impaired waters: EPA ATTAINS
        </h3>
        <p>
          The optional &ldquo;Impaired waters&rdquo; map layer covers the whole country. Zoom in to neighborhood level and it
          shows the waters that states and tribes reported to EPA as impaired (Integrated Report categories 4 and 5) in
          their latest EPA-approved assessment. States report each water one of three ways, and the layer draws all
          three: streams and rivers as lines, lakes, reservoirs, bays and estuaries as shaded areas, and some waters as
          a monitoring point (South Carolina reports only points, and Florida and New Jersey only areas). Each map tile is looked up live from EPA&apos;s{" "}
          <a href={ATTAINS_LINES_URL} className={linkClass}>
            ATTAINS assessment map service
          </a>{" "}
          and kept for a day. Shapes are simplified to about 20 meters, so they can sit slightly off the mapped water. A
          point marks where a state assessed the water, not its full extent. If EPA&apos;s service is down, the layer
          shows an &ldquo;unavailable&rdquo; note instead. EPA data is in the public domain.
        </p>
        <p>
          Tapping a stream, lake or point shows its name, the groups of causes EPA lists for it (such as &ldquo;bacteria&rdquo; or
          &ldquo;impaired aquatic life, cause unknown&rdquo;), its category, and its distance from the searched
          address (zero from inside a lake or bay). The map service only publishes these cause groups; each stream&apos;s EPA waterbody report, linked
          from the popup, names the specific causes and their likely sources. Category 4A means a cleanup plan (TMDL)
          is approved, and category 5 means one is still needed.
        </p>
        <p>
          States send EPA a new assessment every two years, and EPA takes months to approve it. For streams with
          newer data, the popup shows the state&apos;s newest assessment with an &ldquo;Awaiting EPA approval&rdquo;
          tag when EPA hasn&apos;t approved it yet. &ldquo;Details&rdquo; sets it beside the newest EPA-approved
          assessment, marks the uses whose status changed, and lists the causes with the year each was first listed,
          the cleanup plan, the likely sources and the assessment dates. This comes from the{" "}
          <a href="https://www.epa.gov/waterdata/attains" className={linkClass}>
            ATTAINS web services
          </a>
          . A cleanup plan is named only when ATTAINS lists one for the stream; otherwise the detail says none is
          recorded yet. A newest assessment can still change before EPA approves it. When the ATTAINS web services can&apos;t be reached, the detail shows only the EPA-approved assessment from the map service.
        </p>
      </Section>

      <Section id="context-layers" title="Hazard risk, water stress and transmission lines">
        <p>
          Three optional layers, off by default, add context around a place. Each shows its source&apos;s own classes and
          labels; we don&apos;t rename, re-bin or score them, and none of them is about a data center. Only one shaded
          layer shows at a time.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Hazard risk:{" "}
            <a href={layersManifest.hazard.page} className={linkClass}>
              FEMA National Risk Index
            </a>{" "}
            {layersManifest.hazard.version}, the composite Risk Index rating (RISK_RATNG) for each of{" "}
            {layersManifest.hazard.features.toLocaleString()} counties, from FEMA&apos;s county layer, downloaded{" "}
            {layersManifest.hazard.fetchedAt}. Public domain. County, not census tract.
          </li>
          <li>
            Water stress:{" "}
            <a href={layersManifest.water.page} className={linkClass}>
              WRI Aqueduct 4.0
            </a>{" "}
            baseline annual water stress (bws_cat, bws_label) for {layersManifest.water.features.toLocaleString()} basins in the
            50 states and D.C., downloaded {layersManifest.water.fetchedAt}. Kuzma, S. et al. 2023. &ldquo;Aqueduct 4.0: Updated
            decision-relevant global water risk indicators.&rdquo; World Resources Institute. CC BY 4.0.
          </li>
          <li>
            Transmission lines: HIFLD Electric Power Transmission Lines, the February 2025 snapshot archived on ICPSR
            DataLumos after HIFLD Open was retired. {layersManifest.transmission.features.toLocaleString()} lines of 345 kV and
            up, with their voltage class and owner; lines of unknown voltage are left out. Public domain.
          </li>
        </ul>
        <p>Outlines are simplified to about 500 m for the areas and 50 m for the lines, so an edge can sit slightly off.</p>
      </Section>

      <Section id="sources" title="Sources and credits">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Data centers:{" "}
            <a href="https://suedatacenters.org/data-centers/data" className={linkClass}>
              SueDataCenters.org
            </a>
            , US Data Center Registry, on Compute Atlas (CC BY 4.0);{" "}
            <a href="https://datacentersnearme.org/data" className={linkClass}>
              Data Centers Near Me
            </a>{" "}
            with DataCentersExposed (ODbL) and AI GridWatch (CC BY 4.0);{" "}
            <a href="https://epoch.ai/data/ai-data-centers" className={linkClass}>
              Epoch AI
            </a>{" "}
            (CC BY 4.0); and © OpenStreetMap contributors (ODbL). The merged dataset is ODbL 1.0.
          </li>
          <li>Air quality: EPA AirNow and the EPA Air Quality System.</li>
          <li>
            Impaired waters: EPA{" "}
            <a href="https://www.epa.gov/waterdata/attains" className={linkClass}>
              ATTAINS
            </a>
            .
          </li>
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
            Hazard risk: FEMA National Risk Index v1.20 (public domain). Water stress: WRI Aqueduct 4.0 (CC BY 4.0), World
            Resources Institute. Transmission lines: HIFLD (public domain), February 2025 snapshot via ICPSR DataLumos.
          </li>
          <li>
            Satellite imagery: Esri World Imagery ({SATELLITE_ATTRIBUTION}).{" "}
            <a href="https://www.esri.com/en-us/legal/terms/data-attributions" className={linkClass}>
              Esri data attributions
            </a>
            .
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
