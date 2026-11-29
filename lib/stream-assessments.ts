import { IMPAIRED_CATEGORIES } from "./environment";

/** ATTAINS use attainment codes: Fully supporting, Not supporting, Insufficient information, Not assessed. */
export type UseStatus = "F" | "N" | "I" | "X";

export type UseAssessment = { use: string; status: UseStatus };

/** An impairment cause with the designated uses it affects and the cycle it was first listed. */
export type Cause = { name: string; uses: string[]; since: number | null };

/** A cleanup plan from the ATTAINS actions service. `name` is null when that service didn't return one. */
export type TmdlAction = { id: string; name: string | null; year: number | null };

export type Tmdl = {
  actions: TmdlAction[];
  /** Cycle the state scheduled a TMDL for. */
  scheduled: number | null;
  priority: "High" | "Medium" | "Low" | null;
};

type CycleBase = {
  cycle: number;
  /** Most recent use assessment date, YYYY-MM-DD. */
  assessed: string | null;
  overall: UseStatus;
  /** EPA Integrated Report category, e.g. "5" or "4A". */
  category: string;
  uses: UseAssessment[];
  causes: Cause[];
  tmdl: Tmdl;
  /** ATTAINS source names as published, e.g. "SOURCE UNKNOWN". */
  sources: string[];
};

/** A cycle EPA has acted on ("EPA Final Action"). */
export type ApprovedCycle = CycleBase & { status: "approved" };
/** The state has submitted a cycle EPA hasn't approved yet. */
export type AwaitingCycle = CycleBase & { status: "awaiting" };
export type Cycle = ApprovedCycle | AwaitingCycle;

/** The newest cycle and the newest EPA-approved one. When the newest is approved, they are the same cycle. */
export type StreamAssessment =
  | { latest: ApprovedCycle; approved?: undefined }
  | { latest: AwaitingCycle; approved: ApprovedCycle | null };

export type StreamAssessments = {
  asOf: string;
  /** ATTAINS organization id, used in report links. */
  org: string;
  units: Record<string, StreamAssessment>;
};

export const reportUrl = (org: string, id: string, cycle: number) =>
  `https://mywaterway.epa.gov/waterbody-report/${org}/${id}/${cycle}`;

export const approvedCycle = (a: StreamAssessment): ApprovedCycle | null => a.approved ?? (a.latest.status === "approved" ? a.latest : null);

// ---------------------------------------------------------------------------------------------------------
// Plain-language labels

export const STATUS_LABELS: Record<UseStatus, string> = {
  F: "Meets standards",
  N: "Impaired",
  I: "Not enough data",
  X: "Not assessed",
};

const USE_LABELS: Record<string, string> = {
  recreation: "Swimming and recreation",
  "aquatic life": "Fish and aquatic life",
  "fish consumption": "Eating fish from here",
  wildlife: "Wildlife",
  "public water supply": "Drinking water supply",
  "shellfish harvesting": "Shellfish harvesting",
  agriculture: "Farm use",
};

const CAUSE_LABELS: Record<string, { short: string; long: string }> = {
  "ESCHERICHIA COLI (E. COLI)": { short: "E. coli", long: "E. coli bacteria" },
  "BENTHIC MACROINVERTEBRATES BIOASSESSMENTS": { short: "stream insects", long: "Stream insect (benthic) community is unhealthy" },
  "DISSOLVED OXYGEN": { short: "low oxygen", long: "Low dissolved oxygen" },
  "POLYCHLORINATED BIPHENYLS (PCBS)": { short: "PCBs", long: "PCBs" },
  "PCB IN FISH TISSUE": { short: "PCBs", long: "PCBs in fish" },
  "MERCURY IN FISH TISSUE": { short: "mercury", long: "Mercury in fish" },
  PH: { short: "pH", long: "pH" },
};

const ACRONYMS = /\b(e\. coli|pcbs?|ddt|pfas|ph)\b/g;

/** "RUNOFF FROM FOREST/GRASSLAND" becomes "Runoff from forest/grassland". */
export function sentenceCase(raw: string): string {
  const s = raw
    .trim()
    .toLowerCase()
    .replace(ACRONYMS, (m) => (m === "e. coli" ? "E. coli" : m === "ph" ? "pH" : m === "pcbs" ? "PCBs" : m.toUpperCase()));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const usageLabel = (use: string) => USE_LABELS[use.toLowerCase()] ?? sentenceCase(use);
export const causeLabel = (name: string) => CAUSE_LABELS[name.toUpperCase()]?.long ?? sentenceCase(name);
const shortCause = (name: string) => CAUSE_LABELS[name.toUpperCase()]?.short ?? sentenceCase(name).toLowerCase();

export const sourceLabel = (name: string) => (/^source unknown$/i.test(name.trim()) ? "Unknown" : sentenceCase(name));

/** Likely sources, plain-language and without repeats; "Unknown" comes out as such. */
export const sourceLabels = (c: Cycle): string[] => [...new Set(c.sources.map(sourceLabel))];

// ---------------------------------------------------------------------------------------------------------
// Popup headline

const impairedPhrase = (use: string, causes: string): string => {
  switch (use.toLowerCase()) {
    case "recreation":
      return `Not safe for swimming${causes}`;
    case "aquatic life":
      return `Aquatic life impaired${causes}`;
    case "fish consumption":
      return `Eating fish from here not advised${causes}`;
    default:
      return `${usageLabel(use)} impaired${causes}`;
  }
};

/**
 * What is wrong with the water in this cycle, one short phrase per impaired use, e.g. ["Not safe for swimming (E. coli)",
 * "Aquatic life impaired"]. Empty when no use is impaired.
 */
export function problems(c: Cycle): string[] {
  return c.uses
    .filter((u) => u.status === "N")
    .map((u) => {
      // Causes are named only for swimming: they are what a buyer wants to know there.
      const named = u.use.toLowerCase() === "recreation" ? c.causes.filter((x) => x.uses.includes(u.use)) : [];
      return impairedPhrase(u.use, named.length ? ` (${named.map((x) => shortCause(x.name)).join(", ")})` : "");
    });
}

/** The same as one line, e.g. "Not safe for swimming (E. coli) · Aquatic life impaired". */
export function headline(c: Cycle): string {
  const parts = problems(c);
  if (parts.length === 0) return `Listed as impaired by EPA (category ${c.category})`;
  return parts.length > 2 ? `${parts.slice(0, 2).join(" · ")} · +${parts.length - 2} more` : parts.join(" · ");
}

// ---------------------------------------------------------------------------------------------------------
// Comparing the newest cycle with the newest EPA-approved one

export type UseRow = { use: string; latest: UseStatus | null; approved: UseStatus | null; changed: boolean };

/** Every use in either cycle, newest status beside approved status. `changed` is true when the two differ. */
export function compareUses(latest: Cycle, approved: Cycle | null): UseRow[] {
  const find = (c: Cycle | null, use: string) => c?.uses.find((u) => u.use === use)?.status ?? null;
  const names = [...new Set([...latest.uses, ...(approved?.uses ?? [])].map((u) => u.use))];
  return names.map((use) => {
    const l = find(latest, use);
    const a = find(approved, use);
    return { use, latest: l, approved: a, changed: approved !== null && l !== a };
  });
}

export type CauseRow = Cause & { isNew: boolean };

/** The newest cycle's causes, flagging those the approved cycle doesn't list. */
export function compareCauses(latest: Cycle, approved: Cycle | null): CauseRow[] {
  const before = new Set(approved?.causes.map((c) => c.name));
  return latest.causes.map((c) => ({ ...c, isNew: approved !== null && !before.has(c.name) }));
}

/** Causes the approved cycle lists that the newest no longer does. */
export const resolvedCauses = (latest: Cycle, approved: Cycle | null): Cause[] =>
  approved ? approved.causes.filter((c) => !latest.causes.some((x) => x.name === c.name)) : [];

// ---------------------------------------------------------------------------------------------------------
// Cleanup plan (TMDL)

export type TmdlSummary = { title: string; detail: string[] };

/**
 * A TMDL is named only when the ATTAINS actions service returned it; the map service's "has a TMDL" flag
 * disagrees with it, so nothing here relies on that flag.
 * `now` is the calendar year the sentence is read in. A scheduled year before that has already passed.
 */
export function tmdlSummary(c: Cycle, now = new Date().getFullYear()): TmdlSummary {
  const { actions, scheduled, priority } = c.tmdl;
  if (actions.length) {
    return {
      title: "Cleanup plan (TMDL) approved",
      detail: actions.map((a) => (a.name ? `${a.name}${a.year ? `, approved ${a.year}` : ""}` : "EPA doesn't name the plan in this record")),
    };
  }
  if (c.category === "4A") return { title: "Cleanup plan (TMDL) approved", detail: ["EPA doesn't name the plan in this record"] };
  const detail: string[] = [];
  if (scheduled) {
    const line = `The state scheduled one for ${scheduled}`;
    detail.push(scheduled < now ? `${line}; it hasn't been completed yet.` : line);
  }
  if (priority) detail.push(`${priority} priority`);
  const meaning = IMPAIRED_CATEGORIES[c.category];
  if (/^4[BC]/.test(c.category) && meaning) return { title: "No TMDL needed", detail: [sentenceCase(meaning)] };
  return { title: "No cleanup plan (TMDL) yet", detail };
}

/** When the state last assessed it: the cycle's one date, e.g. "Oct 17, 2025". */
export const assessedDate = (c: Cycle, format: (iso: string) => string): string => (c.assessed ? format(c.assessed) : "Date not published");
