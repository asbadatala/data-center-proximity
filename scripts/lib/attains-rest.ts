import type {
  ApprovedCycle,
  Cause,
  Cycle,
  StreamAssessment,
  Tmdl,
  TmdlAction,
  UseStatus,
} from "../../lib/stream-assessments";
import { retryDelayMs } from "./fetch-cache";

/**
 * The ATTAINS REST API, which unlike the map service in attains.ts carries the states' newest cycle even
 * before EPA approves it. It needs a free api.data.gov key, which is sent as a header so it never appears in
 * a URL, a cache entry or an error message.
 */
export const ATTAINS_API = "https://api.epa.gov/attains";
export const EPA_APPROVED = "EPA Final Action";

/** Fetches a URL and returns its parsed JSON. */
export type Api = (url: string) => Promise<unknown>;

export const assessmentsUrl = (org: string, ids: string[], cycle?: number) =>
  `${ATTAINS_API}/assessments?` +
  new URLSearchParams({ organizationId: org, assessmentUnitIdentifier: ids.join(","), ...(cycle ? { reportingCycle: String(cycle) } : {}) });

export const actionsUrl = (org: string, ids: string[]) =>
  `${ATTAINS_API}/actions?` + new URLSearchParams({ organizationId: org, actionIdentifier: ids.join(",") });

// ---------------------------------------------------------------------------------------------------------
// Response shapes (only what is read)

type RawUse = {
  useName: string;
  useAttainmentCode: string;
  assessmentMetadata?: { assessmentActivity?: { assessmentDate?: string | null } | null } | null;
};
type RawParameter = {
  parameterStatusName: string;
  parameterName: string;
  associatedUses?: { associatedUseName: string }[];
  associatedActions?: { associatedActionIdentifier: string }[];
  impairedWatersInformation?: {
    listingInformation?: {
      cycleFirstListedText?: string | null;
      cycleScheduledForTMDLText?: string | null;
      CWA303dPriorityRankingText?: string | null;
    } | null;
  } | null;
};
type RawAssessment = {
  assessmentUnitIdentifier: string;
  epaIRCategory?: string | null;
  overallStatus?: string | null;
  useAttainments?: RawUse[];
  parameters?: RawParameter[];
  probableSources?: { sourceName: string }[];
};
export type AssessmentsBody = {
  items?: { reportingCycleText: string; reportStatusCode: string; assessments?: RawAssessment[] }[];
};
export type ActionsBody = {
  items?: {
    actions?: {
      actionIdentifier: string;
      actionName?: string | null;
      actionTypeCode?: string;
      completionDate?: string | null;
    }[];
  }[];
};

// ---------------------------------------------------------------------------------------------------------
// Parsing

const OVERALL: Record<string, UseStatus> = {
  "Fully Supporting": "F",
  "Not Supporting": "N",
  "Insufficient Information": "I",
  "Not Assessed": "X",
};
const STATUS_CODES = new Set<string>(["F", "N", "I", "X"]);
const useStatus = (code: string): UseStatus => (STATUS_CODES.has(code) ? (code as UseStatus) : "X");
const PRIORITIES = ["High", "Medium", "Low"] as const;
const year = (text: string | null | undefined) => (/^\d{4}$/.test(text ?? "") ? Number(text) : null);

/** Cleanup plans (TMDLs) by action id. Other action types are left out. */
export function parseActions(body: ActionsBody): Map<string, TmdlAction> {
  const out = new Map<string, TmdlAction>();
  for (const item of body.items ?? []) {
    for (const a of item.actions ?? []) {
      if (a.actionTypeCode !== "TMDL") continue;
      out.set(a.actionIdentifier, {
        id: a.actionIdentifier,
        name: a.actionName?.trim() || null,
        year: year(a.completionDate?.slice(0, 4)),
      });
    }
  }
  return out;
}

/** Ids of every action linked to a cause in these assessments, for one actions request. */
export function actionIds(body: AssessmentsBody): string[] {
  const ids = new Set<string>();
  for (const item of body.items ?? [])
    for (const a of item.assessments ?? [])
      for (const p of a.parameters ?? []) for (const x of p.associatedActions ?? []) ids.add(x.associatedActionIdentifier);
  return [...ids];
}

function toCycle(a: RawAssessment, cycle: number, approved: boolean, actions: Map<string, TmdlAction>): Cycle {
  const causes: Cause[] = [];
  const found = new Map<string, TmdlAction>();
  let scheduled: number | null = null;
  let priority: Tmdl["priority"] = null;
  for (const p of a.parameters ?? []) {
    if (p.parameterStatusName !== "Cause") continue;
    const listing = p.impairedWatersInformation?.listingInformation;
    causes.push({
      name: p.parameterName,
      uses: [...new Set((p.associatedUses ?? []).map((u) => u.associatedUseName))],
      since: year(listing?.cycleFirstListedText),
    });
    const due = year(listing?.cycleScheduledForTMDLText);
    if (due !== null && (scheduled === null || due < scheduled)) scheduled = due;
    const rank = PRIORITIES.find((x) => x === listing?.CWA303dPriorityRankingText);
    if (rank && (!priority || PRIORITIES.indexOf(rank) < PRIORITIES.indexOf(priority))) priority = rank;
    for (const x of p.associatedActions ?? []) {
      const action = actions.get(x.associatedActionIdentifier);
      if (action) found.set(action.id, action);
    }
  }
  const dates = (a.useAttainments ?? []).map((u) => u.assessmentMetadata?.assessmentActivity?.assessmentDate ?? "").filter(Boolean);
  const base = {
    cycle,
    assessed: dates.sort().at(-1) ?? null,
    overall: OVERALL[a.overallStatus ?? ""] ?? "X",
    category: a.epaIRCategory ?? "",
    uses: (a.useAttainments ?? []).map((u) => ({ use: u.useName, status: useStatus(u.useAttainmentCode) })),
    causes,
    tmdl: { actions: [...found.values()], scheduled, priority },
    sources: [...new Set((a.probableSources ?? []).map((s) => s.sourceName))],
  };
  return approved ? { ...base, status: "approved" } : { ...base, status: "awaiting" };
}

/** Every assessment unit in a response, as the cycle that response is for. */
export function parseAssessments(body: AssessmentsBody, actions = new Map<string, TmdlAction>()): Map<string, Cycle> {
  const out = new Map<string, Cycle>();
  for (const item of body.items ?? []) {
    const cycle = Number(item.reportingCycleText);
    if (!Number.isInteger(cycle)) continue;
    for (const a of item.assessments ?? [])
      out.set(a.assessmentUnitIdentifier, toCycle(a, cycle, item.reportStatusCode === EPA_APPROVED, actions));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Fetching

const chunk = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Virginia reports every two years, so the cycle before the newest is two years back. */
const CYCLE_STEP = 2;
const MAX_CYCLES_BACK = 3;
export const ASSESSMENT_BATCH = 25;
const ACTION_BATCH = 50;

/**
 * The newest cycle and the newest EPA-approved cycle for each assessment unit. Cycles after the newest are
 * asked for in turn only for units whose newest cycle isn't approved.
 */
export async function fetchStreamAssessments(
  org: string,
  ids: string[],
  api: Api,
): Promise<Record<string, StreamAssessment>> {
  const batches = chunk(ids, ASSESSMENT_BATCH);
  const bodies: AssessmentsBody[] = [];
  const get = async (url: string) => {
    const body = (await api(url)) as AssessmentsBody;
    bodies.push(body);
    return body;
  };

  const latestRefs = new Map<string, { cycle: number; approved: boolean; body: AssessmentsBody }>();
  for (const batch of batches) {
    const body = await get(assessmentsUrl(org, batch));
    for (const item of body.items ?? [])
      for (const a of item.assessments ?? [])
        latestRefs.set(a.assessmentUnitIdentifier, {
          cycle: Number(item.reportingCycleText),
          approved: item.reportStatusCode === EPA_APPROVED,
          body,
        });
  }

  const approvedBodies = new Map<string, AssessmentsBody>();
  const newest = Math.max(...[...latestRefs.values()].map((r) => r.cycle));
  let pending = ids.filter((id) => latestRefs.has(id) && !latestRefs.get(id)!.approved);
  for (let back = 1; back <= MAX_CYCLES_BACK && pending.length; back++) {
    const cycle = newest - CYCLE_STEP * back;
    const still: string[] = [];
    for (const batch of chunk(pending, ASSESSMENT_BATCH)) {
      const body = await get(assessmentsUrl(org, batch, cycle));
      const hit = new Set<string>();
      for (const item of body.items ?? [])
        if (item.reportStatusCode === EPA_APPROVED)
          for (const a of item.assessments ?? []) {
            approvedBodies.set(a.assessmentUnitIdentifier, body);
            hit.add(a.assessmentUnitIdentifier);
          }
      still.push(...batch.filter((id) => !hit.has(id)));
    }
    pending = still;
  }

  const actions = new Map<string, TmdlAction>();
  for (const batch of chunk([...new Set(bodies.flatMap(actionIds))], ACTION_BATCH))
    for (const [id, a] of parseActions((await api(actionsUrl(org, batch))) as ActionsBody)) actions.set(id, a);

  const out: Record<string, StreamAssessment> = {};
  for (const id of ids) {
    const ref = latestRefs.get(id);
    if (!ref) continue;
    const latest = parseAssessments(ref.body, actions).get(id)!;
    if (latest.status === "approved") {
      out[id] = { latest };
      continue;
    }
    const body = approvedBodies.get(id);
    const approved = body ? (parseAssessments(body, actions).get(id) as ApprovedCycle) : null;
    out[id] = { latest, approved };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// HTTP

const MAX_ATTEMPTS = 4;
/** Data.gov allows about 1,000 requests an hour; this keeps a run to a small fraction of that. */
const MIN_GAP_MS = 1200;

/** An {@link Api} that sends `key` as X-Api-Key, waits between requests and retries rate limits and server errors. */
export function createAttainsApi(key: string, fetchImpl: typeof fetch = fetch, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Api {
  let last = 0;
  return async (url) => {
    let failure = "";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const wait = last + MIN_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      let retryAfter: string | null = null;
      try {
        const res = await fetchImpl(url, {
          headers: { "X-Api-Key": key, "User-Agent": "data-center-proximity data build" },
          signal: AbortSignal.timeout(60_000),
        });
        retryAfter = res.headers.get("retry-after");
        if (res.ok) return await res.json();
        failure = `HTTP ${res.status}`;
        if (res.status < 500 && res.status !== 429) break;
      } catch (err) {
        failure = String((err as Error)?.message ?? err).replaceAll(key, "[key]");
      }
      if (attempt < MAX_ATTEMPTS) await sleep(retryDelayMs(attempt, retryAfter));
    }
    throw new Error(`ATTAINS API request failed (${failure}): ${url}`);
  };
}
