import { z } from "zod";
import { DATA_CENTER_STATUSES, RECEPTION_LABELS, STATUS_LABELS, type DataCenterStatus, type Reception } from "./domain";

/** Questions longer than this never reach the model. */
export const ASK_QUESTION_MAX = 300;

/** Used when someone names a place and no distance. The chip shows the number. */
export const DEFAULT_RADIUS_MI = 25;

export const QUERY_LIMIT_DEFAULT = 50;
export const QUERY_LIMIT_MAX = 100;
export const RADIUS_MI_MAX = 500;

export const STATE_CODES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL",
  "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME",
  "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH",
  "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "PR",
  "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "VI", "WA",
  "WV", "WI", "WY", "AS", "GU", "MP",
] as const;
export type StateCode = (typeof STATE_CODES)[number];

export const STATE_NAMES: Record<StateCode, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida",
  GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana",
  IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine",
  MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi",
  MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", PR: "Puerto Rico",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", VI: "U.S. Virgin Islands", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", AS: "American Samoa", GU: "Guam",
  MP: "Northern Mariana Islands",
};

const STATE_CODE_SET = new Set<string>(STATE_CODES);

const shared = {
  states: z.array(z.enum(STATE_CODES)).max(STATE_CODES.length),
  county: z.string().trim().min(2).max(40).nullable(),
  status: z.array(z.enum(DATA_CENTER_STATUSES)).max(DATA_CENTER_STATUSES.length),
  operator: z.string().trim().min(2).max(60).nullable(),
  reception: z.array(z.enum(["supported", "mixed", "contested", "opposed", "litigation"])).max(5),
  facility_type: z.enum(["data_center", "crypto_mining"]).nullable(),
  capacity_mw_min: z.number().nonnegative().max(20_000).nullable(),
  capacity_mw_max: z.number().nonnegative().max(20_000).nullable(),
  limit: z.number().int().min(1).max(QUERY_LIMIT_MAX),
};

const nearQuerySchema = z.object({
  mode: z.literal("near"),
  place: z.string().trim().min(2).max(120),
  radius_mi: z.number().positive().max(RADIUS_MI_MAX),
  sort: z.enum(["distance", "capacity"]),
  ...shared,
});

const catalogQuerySchema = z.object({
  mode: z.literal("catalog"),
  sort: z.literal("capacity"),
  ...shared,
});

function capacityInOrder(query: { capacity_mw_min: number | null; capacity_mw_max: number | null }, ctx: z.RefinementCtx) {
  if (query.capacity_mw_min != null && query.capacity_mw_max != null && query.capacity_mw_min > query.capacity_mw_max) {
    ctx.addIssue({ code: "custom", message: "capacity minimum is above the maximum", path: ["capacity_mw_min"] });
  }
}

/**
 * A radius exists only on a `near` query, which always has a place.
 * A catalog query has no place, so it cannot sort by distance.
 */
export const mapQuerySchema = z.discriminatedUnion("mode", [nearQuerySchema, catalogQuerySchema]).superRefine(capacityInOrder);

export type MapQuery = z.infer<typeof mapQuerySchema>;

/** Flat shape the model fills. The strict MapQuery is built from it afterwards. */
export const modelDraftSchema = z.object({
  supported: z.boolean().describe("False when the question needs data this map does not have."),
  place: z.string().nullable().describe("City, county, or address to geocode. Null when the question has no place."),
  radius_mi: z.number().nullable().describe("Miles around place. Null when there is no place. 25 when they say near without a number."),
  states: z.array(z.string()).describe("USPS state or territory codes. Empty when no state was named."),
  county: z.string().nullable().describe("County name without the word County, or null."),
  status: z.array(z.string()).describe("operational, under_construction, permitted, proposed, cancelled. Empty means every status."),
  operator: z.string().nullable().describe("Short company name to match, or null."),
  reception: z.array(z.string()).describe("supported, mixed, contested, opposed, litigation. Empty means every reception."),
  facility_type: z.string().nullable().describe("data_center, crypto_mining, or null."),
  capacity_mw_min: z.number().nullable().describe("Minimum site capacity in MW, or null."),
  capacity_mw_max: z.number().nullable().describe("Maximum site capacity in MW, or null."),
  sort: z.enum(["distance", "capacity"]).nullable().describe("distance beside a place, capacity for largest or when there is no place."),
  limit: z.number().nullable().describe("10 for a largest or top list, otherwise 50."),
});

export type ModelDraft = z.infer<typeof modelDraftSchema>;

export type DraftResult = { ok: true; query: MapQuery } | { ok: false; reason: "unsupported" | "needs_place" | "unusable" };

export const UNSUPPORTED_MESSAGE =
  "This map can't filter on that. You can ask about a place and a distance, state, county, status (operating, under construction, permitted, proposed, or cancelled), operator, community reception, data center or crypto mining, and capacity in megawatts.";

export const NEEDS_PLACE_MESSAGE = "A distance needs a place. Name a city and state, for example within 20 miles of Columbus, Ohio.";

export const UNUSABLE_MESSAGE = "I couldn't turn that into a filter. Try a place, a state, an operator, a status, or a capacity in megawatts.";

const NAME_TO_CODE = new Map<string, StateCode>(
  (Object.entries(STATE_NAMES) as [StateCode, string][]).map(([code, name]) => [normalizeToken(name), code]),
);
NAME_TO_CODE.set("washington dc", "DC");
NAME_TO_CODE.set("washington d c", "DC");
NAME_TO_CODE.set("d c", "DC");
NAME_TO_CODE.set("district of columbia", "DC");
NAME_TO_CODE.set("virgin islands", "VI");
NAME_TO_CODE.set("us virgin islands", "VI");
NAME_TO_CODE.set("u s virgin islands", "VI");

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function splitList(values: string[]): string[] {
  return values.flatMap((value) => value.split(/,|\band\b/i)).map((part) => part.trim()).filter(Boolean);
}

export function parseStateCode(raw: string): StateCode | null {
  return stateCode(raw);
}

function stateCode(raw: string): StateCode | null {
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (STATE_CODE_SET.has(upper)) return upper as StateCode;
  return NAME_TO_CODE.get(normalizeToken(trimmed)) ?? null;
}

const STATUS_WORDS: Record<string, DataCenterStatus> = {
  operational: "operational",
  operating: "operational",
  operation: "operational",
  "in operation": "operational",
  "under construction": "under_construction",
  under_construction: "under_construction",
  construction: "under_construction",
  permitted: "permitted",
  permit: "permitted",
  proposed: "proposed",
  proposal: "proposed",
  cancelled: "cancelled",
  canceled: "cancelled",
  withdrawn: "cancelled",
  "cancelled or withdrawn": "cancelled",
};

const RECEPTION_WORDS: Record<string, Reception> = {
  supported: "supported",
  support: "supported",
  mixed: "mixed",
  contested: "contested",
  opposed: "opposed",
  opposition: "opposed",
  litigation: "litigation",
  "in litigation": "litigation",
};

function unique<T extends string>(values: T[]): T[] {
  return [...new Set(values)];
}

function cleanText(value: string | null, max: number): string | null {
  if (!value) return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length < 2 || text.length > max) return text.length > max ? text.slice(0, max).trim() : null;
  return text;
}

function facilityOf(value: string | null): "data_center" | "crypto_mining" | null | undefined {
  if (!value || !value.trim()) return null;
  const token = normalizeToken(value);
  if (["data center", "data centers", "datacenter", "data_center"].includes(token)) return "data_center";
  if (["crypto", "crypto mining", "cryptocurrency", "bitcoin", "bitcoin mining", "mining", "crypto_mining"].includes(token)) return "crypto_mining";
  if (["any", "either", "both", "all"].includes(token)) return null;
  return undefined;
}

function finiteOrNull(value: number | null): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Builds a MapQuery from the model's flat draft. Illegal combinations come back as a reason, not a query. */
export function draftToQuery(draft: ModelDraft): DraftResult {
  if (!draft.supported) return { ok: false, reason: "unsupported" };

  const stateInput = splitList(draft.states);
  const states = unique(stateInput.map(stateCode).filter((code): code is StateCode => code != null));
  if (stateInput.length > 0 && states.length === 0) return { ok: false, reason: "unusable" };

  const statusInput = splitList(draft.status);
  const status = unique(
    statusInput.map((word) => STATUS_WORDS[normalizeToken(word)]).filter((status): status is DataCenterStatus => status != null),
  );
  if (statusInput.length > 0 && status.length === 0) return { ok: false, reason: "unusable" };

  const receptionInput = splitList(draft.reception);
  const reception = unique(
    receptionInput.map((word) => RECEPTION_WORDS[normalizeToken(word)]).filter((reception): reception is Reception => reception != null),
  );
  if (receptionInput.length > 0 && reception.length === 0) return { ok: false, reason: "unusable" };

  const facility = facilityOf(draft.facility_type);
  if (facility === undefined) return { ok: false, reason: "unusable" };

  let county = cleanText(draft.county, 40);
  if (county) county = county.replace(/\s+county$/i, "").trim();
  if (county && county.length < 2) county = null;

  const operator = cleanText(draft.operator, 60);
  const place = cleanText(draft.place, 120);
  const min = finiteOrNull(draft.capacity_mw_min);
  const max = finiteOrNull(draft.capacity_mw_max);
  if (min != null && min < 0) return { ok: false, reason: "unusable" };
  if (max != null && max < 0) return { ok: false, reason: "unusable" };
  if (min != null && max != null && min > max) return { ok: false, reason: "unusable" };

  const radius = finiteOrNull(draft.radius_mi);
  if (radius != null && radius > RADIUS_MI_MAX) return { ok: false, reason: "unusable" };
  if ((radius != null && radius > 0) && !place) return { ok: false, reason: "needs_place" };

  const requested = finiteOrNull(draft.limit);
  const limit = requested == null || requested < 1 ? QUERY_LIMIT_DEFAULT : Math.min(QUERY_LIMIT_MAX, Math.round(requested));

  const filters = {
    states,
    county,
    status,
    operator,
    reception,
    facility_type: facility,
    capacity_mw_min: min,
    capacity_mw_max: max,
    limit,
  };

  if (place) {
    const sort = draft.sort === "capacity" ? "capacity" : "distance";
    const parsed = mapQuerySchema.safeParse({
      mode: "near",
      place,
      radius_mi: radius != null && radius > 0 ? radius : DEFAULT_RADIUS_MI,
      sort,
      ...filters,
    });
    return parsed.success ? { ok: true, query: parsed.data } : { ok: false, reason: "unusable" };
  }

  const parsed = mapQuerySchema.safeParse({ mode: "catalog", sort: "capacity", ...filters });
  return parsed.success ? { ok: true, query: parsed.data } : { ok: false, reason: "unusable" };
}

export function normalizeQuestion(raw: string): { ok: true; question: string; cacheKey: string } | { ok: false; message: string } {
  const question = raw.replace(/\s+/g, " ").trim();
  if (!question) return { ok: false, message: "Ask a question about the sites on the map." };
  if (question.length > ASK_QUESTION_MAX) return { ok: false, message: `Keep the question under ${ASK_QUESTION_MAX} characters.` };
  if (/[\u0000-\u001f<>]/.test(question)) return { ok: false, message: "That question has characters we can't use." };
  return { ok: true, question, cacheKey: question.toLowerCase() };
}

export type QueryChip = { id: string; label: string };

function numberText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function capacityLabel(query: MapQuery): string | null {
  const { capacity_mw_min: min, capacity_mw_max: max } = query;
  if (min == null && max == null) return null;
  if (min != null && max != null) return `${numberText(min)}–${numberText(max)} MW`;
  if (min != null) return `${numberText(min)} MW or more`;
  return `Up to ${numberText(max as number)} MW`;
}

function countyLabel(county: string): string {
  return /county|parish|borough|census area|municipality/i.test(county) ? county : `${county} County`;
}

/** Plain-language summary of a query. One chip per constraint the user can clear. */
export function queryChips(query: MapQuery, originLabel: string | null): QueryChip[] {
  const chips: QueryChip[] = [];
  if (query.mode === "near") {
    chips.push({ id: "place", label: `Within ${numberText(query.radius_mi)} mi of ${originLabel || query.place}` });
  }
  for (const code of query.states) chips.push({ id: `state:${code}`, label: STATE_NAMES[code] });
  if (query.county) chips.push({ id: "county", label: countyLabel(query.county) });
  for (const status of query.status) chips.push({ id: `status:${status}`, label: STATUS_LABELS[status] });
  if (query.operator) chips.push({ id: "operator", label: `Operator: ${query.operator}` });
  for (const reception of query.reception) chips.push({ id: `reception:${reception}`, label: RECEPTION_LABELS[reception] });
  if (query.facility_type) chips.push({ id: "facility_type", label: query.facility_type === "data_center" ? "Data centers" : "Crypto mining" });
  const capacity = capacityLabel(query);
  if (capacity) chips.push({ id: "capacity", label: capacity });
  if (query.mode === "near" && query.sort === "capacity") chips.push({ id: "sort", label: "Largest capacity" });
  return chips;
}

type Constraints = Omit<MapQuery, "mode" | "sort" | "place" | "radius_mi">;

function hasConstraint(query: Constraints): boolean {
  return (
    query.states.length > 0 ||
    query.county != null ||
    query.status.length > 0 ||
    query.operator != null ||
    query.reception.length > 0 ||
    query.facility_type != null ||
    query.capacity_mw_min != null ||
    query.capacity_mw_max != null
  );
}

function asCatalog(query: MapQuery): MapQuery | null {
  const { states, county, status, operator, reception, facility_type, capacity_mw_min, capacity_mw_max, limit } = query;
  const next: MapQuery = { mode: "catalog", sort: "capacity", states, county, status, operator, reception, facility_type, capacity_mw_min, capacity_mw_max, limit };
  return hasConstraint(next) ? next : null;
}

/** Drops one chip. Null means nothing is left to filter on. */
export function withoutChip(query: MapQuery, chipId: string): MapQuery | null {
  if (chipId === "place") return query.mode === "near" ? asCatalog(query) : query;
  if (chipId === "sort") return query.mode === "near" ? { ...query, sort: "distance" } : query;
  if (chipId === "county") return finish({ ...query, county: null });
  if (chipId === "operator") return finish({ ...query, operator: null });
  if (chipId === "facility_type") return finish({ ...query, facility_type: null });
  if (chipId === "capacity") return finish({ ...query, capacity_mw_min: null, capacity_mw_max: null });
  if (chipId.startsWith("state:")) return finish({ ...query, states: query.states.filter((code) => code !== chipId.slice("state:".length)) });
  if (chipId.startsWith("status:")) return finish({ ...query, status: query.status.filter((status) => status !== chipId.slice("status:".length)) });
  if (chipId.startsWith("reception:")) {
    return finish({ ...query, reception: query.reception.filter((reception) => reception !== chipId.slice("reception:".length)) });
  }
  return query;
}

function finish(query: MapQuery): MapQuery | null {
  if (query.mode === "near") return query;
  return hasConstraint(query) ? query : null;
}
