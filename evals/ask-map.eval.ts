/**
 * Live check of Ask the map against the real model. Not part of `npm test`.
 *
 *   vercel env pull    # AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN
 *   npm run eval:ask
 *
 * Exits 2 when no credential is present, 1 when a question misses, 0 when all match.
 */
import { interpretQuestion } from "../lib/interpret-question";

type Expectation = { unsupported: true } | { query: Record<string, unknown> };

const cases: { question: string; expect: Expectation }[] = [
  {
    question: "operating sites over 100 MW within 20 miles of Columbus",
    expect: { query: { mode: "near", place: "columbus", radius_mi: 20, status: ["operational"], capacity_mw_min: 100, sort: "distance" } },
  },
  {
    question: "proposed data centers in Texas with contested reception",
    expect: { query: { mode: "catalog", states: ["TX"], status: ["proposed"], reception: ["contested"] } },
  },
  {
    question: "largest Microsoft campuses",
    expect: { query: { mode: "catalog", operator: "microsoft", sort: "capacity", limit: 10 } },
  },
  {
    question: "cancelled sites in Virginia",
    expect: { query: { mode: "catalog", states: ["VA"], status: ["cancelled"] } },
  },
  {
    question: "crypto mining in Georgia",
    expect: { query: { mode: "catalog", states: ["GA"], facility_type: "crypto_mining" } },
  },
  {
    question: "under construction in Loudoun County",
    expect: { query: { mode: "catalog", county: "loudoun", status: ["under_construction"] } },
  },
  {
    question: "Amazon sites over 50 MW",
    expect: { query: { mode: "catalog", operator: "amazon", capacity_mw_min: 50 } },
  },
  {
    question: "opposed reception in Arizona",
    expect: { query: { mode: "catalog", states: ["AZ"], reception: ["opposed"] } },
  },
  {
    question: "data centers within 5 miles of Ashburn, Virginia",
    expect: { query: { mode: "near", place: "ashburn", radius_mi: 5 } },
  },
  {
    question: "permitted sites in Ohio under 20 MW",
    expect: { query: { mode: "catalog", states: ["OH"], status: ["permitted"], capacity_mw_max: 20 } },
  },
  {
    question: "largest campuses in California",
    expect: { query: { mode: "catalog", states: ["CA"], sort: "capacity", limit: 10 } },
  },
  {
    question: "Google sites in Iowa",
    expect: { query: { mode: "catalog", states: ["IA"], operator: "google" } },
  },
  {
    question: "sites in litigation in Virginia",
    expect: { query: { mode: "catalog", states: ["VA"], reception: ["litigation"] } },
  },
  {
    question: "mixed reception in Oregon",
    expect: { query: { mode: "catalog", states: ["OR"], reception: ["mixed"] } },
  },
  {
    question: "supported sites in Washington",
    expect: { query: { mode: "catalog", states: ["WA"], reception: ["supported"] } },
  },
  {
    question: "operating data centers in New York over 200 MW",
    expect: { query: { mode: "catalog", states: ["NY"], status: ["operational"], capacity_mw_min: 200 } },
  },
  {
    question: "proposed crypto mining in Texas",
    expect: { query: { mode: "catalog", states: ["TX"], status: ["proposed"], facility_type: "crypto_mining" } },
  },
  {
    question: "biggest sites within 30 miles of Atlanta",
    expect: { query: { mode: "near", place: "atlanta", radius_mi: 30, sort: "capacity" } },
  },
  {
    question: "data centers in Maricopa County",
    expect: { query: { mode: "catalog", county: "maricopa" } },
  },
  {
    question: "which of these sites run on renewable energy",
    expect: { unsupported: true },
  },
  {
    question: "what are the health risks of living near a data center",
    expect: { unsupported: true },
  },
];

const CONTAINS = new Set(["place", "operator", "county"]);

function matches(actual: unknown, expected: unknown, key = ""): boolean {
  if (typeof expected === "string") {
    if (typeof actual !== "string") return false;
    const left = actual.toLowerCase();
    const right = expected.toLowerCase();
    return CONTAINS.has(key) ? left.includes(right) : left === right;
  }
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && expected.length === actual.length && expected.every((item, index) => matches(item, actual[index]));
  }
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object") return false;
    return Object.entries(expected).every(([child, value]) => matches((actual as Record<string, unknown>)[child], value, child));
  }
  return Object.is(actual, expected);
}

async function main() {
  if (!process.env.AI_GATEWAY_API_KEY && !process.env.VERCEL_OIDC_TOKEN) {
    console.log("PENDING: no AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN. The live eval was not run.");
    process.exit(2);
  }

  let failed = 0;
  for (const item of cases) {
    const result = await interpretQuestion(item.question);
    const ok =
      "unsupported" in item.expect
        ? !result.ok && result.reason === "unsupported"
        : result.ok && matches(result.query, item.expect.query);
    if (ok) {
      console.log(`ok  ${item.question}`);
      continue;
    }
    failed += 1;
    console.log(`MISS ${item.question}`);
    console.log(`  expected ${JSON.stringify(item.expect)}`);
    console.log(`  actual   ${JSON.stringify(result)}`);
  }
  console.log(`${cases.length - failed}/${cases.length} matched`);
  process.exit(failed === 0 ? 0 : 1);
}

void main();
