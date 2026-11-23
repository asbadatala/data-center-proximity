import type { StreamProperties } from "../../lib/environment";

// EPA ATTAINS assessed waters, through its public map service. The ATTAINS REST API needs a key; this doesn't.
export const ATTAINS_LINES_URL = "https://gispub.epa.gov/arcgis/rest/services/OW/ATTAINS_Assessment/MapServer/1";

// EPA's cause groups, as columns whose value is "Cause" when the group impairs the water.
const CAUSES: Record<string, string> = {
  algal_growth: "algal growth",
  ammonia: "ammonia",
  biotoxins: "biotoxins",
  cause_unknown: "cause unknown",
  cause_unknown_fish_kills: "fish kills, cause unknown",
  cause_unknown_impaired_biota: "impaired aquatic life, cause unknown",
  chlorine: "chlorine",
  dioxins: "dioxins",
  fish_consumption_advisory: "fish consumption advisory",
  flow_alterations: "flow alterations",
  habitat_alterations: "habitat alterations",
  hydrologic_alteration: "hydrologic alteration",
  mercury: "mercury",
  metals_other_than_mercury: "metals other than mercury",
  noxious_aquatic_plants: "noxious aquatic plants",
  nuisance_exotic_species: "nuisance exotic species",
  nuisance_native_species: "nuisance native species",
  nutrients: "nutrients",
  oil_and_grease: "oil and grease",
  oxygen_depletion: "low oxygen",
  other_cause: "other cause",
  pathogens: "bacteria (pathogens)",
  pesticides: "pesticides",
  pfas: "PFAS",
  ph_acidity_caustic_conditions: "pH",
  polychlorinated_biphenyls_pcbs: "PCBs",
  radiation: "radiation",
  solids_chlorides_sulfates: "solids, chlorides or sulfates",
  sediment: "sediment",
  taste_color_and_odor: "taste, color or odor",
  temperature: "temperature",
  total_toxics: "toxics",
  toxic_inorganics: "toxic inorganics",
  toxic_organics: "toxic organics",
  trash: "trash",
  turbidity: "turbidity",
};

const FIELDS = ["assessmentunitidentifier", "assessmentunitname", "ircategory", "reportingcycle", "waterbodyreportlink"];

/** Virginia's Category 4 and 5 (impaired) stream segments touching `bounds`, simplified to about 50 m. */
export function attainsQueryUrl([[west, south], [east, north]]: [[number, number], [number, number]]): string {
  return (
    `${ATTAINS_LINES_URL}/query?` +
    new URLSearchParams({
      where: "state = 'VA' AND (ircategory LIKE '4%' OR ircategory LIKE '5%')",
      geometry: [west, south, east, north].join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: [...FIELDS, ...Object.keys(CAUSES)].join(","),
      returnGeometry: "true",
      outSR: "4326",
      maxAllowableOffset: "0.0005",
      geometryPrecision: "4",
      orderByFields: "assessmentunitidentifier",
      f: "json",
    })
  );
}

type EsriResponse = {
  exceededTransferLimit?: boolean;
  features: { attributes: Record<string, string | null>; geometry: { paths: number[][][] } | null }[];
};

/**
 * One feature per assessment unit. The service repeats segments, sometimes identically,
 * so identical paths are kept once.
 */
export function toImpairedStreams(body: EsriResponse): GeoJSON.FeatureCollection<GeoJSON.MultiLineString, StreamProperties> {
  if (body.exceededTransferLimit) throw new Error("ATTAINS: more features than one query returns");
  const units = new Map<string, { props: StreamProperties; causes: Set<string>; paths: Map<string, number[][]> }>();
  for (const { attributes: a, geometry } of body.features) {
    const id = a.assessmentunitidentifier ?? "";
    if (!id || !geometry?.paths.length) continue;
    const unit = units.get(id) ?? {
      props: {
        id,
        name: (a.assessmentunitname ?? id).trim(),
        category: a.ircategory ?? "",
        causes: "",
        cycle: Number(a.reportingcycle),
        url: a.waterbodyreportlink ?? "",
      },
      causes: new Set<string>(),
      paths: new Map(),
    };
    units.set(id, unit);
    for (const [field, label] of Object.entries(CAUSES)) if (a[field] === "Cause") unit.causes.add(label);
    for (const path of geometry.paths) if (path.length > 1) unit.paths.set(JSON.stringify(path), path);
  }
  return {
    type: "FeatureCollection",
    features: [...units.values()].map(({ props, causes, paths }) => ({
      type: "Feature",
      properties: { ...props, causes: [...causes].join(", ") },
      geometry: { type: "MultiLineString", coordinates: [...paths.values()] },
    })),
  };
}
