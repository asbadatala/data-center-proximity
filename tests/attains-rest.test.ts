import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  actionIds,
  actionsUrl,
  assessmentsUrl,
  fetchStreamAssessments,
  parseActions,
  parseAssessments,
  type Api,
  type AssessmentsBody,
} from "../lib/attains";
import { createAttainsApi } from "../scripts/lib/attains-rest";

// Recorded from api.epa.gov on 2026-11-24: Virginia's 2026 and 2024 assessments of South Fork Broad Run and Piney Run.
const fixture = (name: string) => JSON.parse(readFileSync(path.join(__dirname, "fixtures", "attains-rest", name), "utf8"));
const latest: AssessmentsBody = fixture("assessments-latest.json");
const cycle2024: AssessmentsBody = fixture("assessments-2024.json");
const actionsBody = fixture("actions-21109.json");

const SFBR = "VAN-A09R_SOR01A04";
const PINEY = "VAN-A01R_PIA01A00";

describe("parseAssessments", () => {
  const actions = parseActions(actionsBody);
  const c2026 = parseAssessments(latest, actions).get(SFBR)!;
  const c2024 = parseAssessments(cycle2024, actions).get(SFBR)!;

  it("tags the 2026 cycle as awaiting EPA approval and the 2024 cycle as EPA-approved", () => {
    expect([c2026.cycle, c2026.status]).toEqual([2026, "awaiting"]);
    expect([c2024.cycle, c2024.status]).toEqual([2024, "approved"]);
  });

  it("reads overall status, category, uses and assessment date", () => {
    expect(c2026).toMatchObject({ overall: "N", category: "5", assessed: "2025-10-17" });
    expect(c2024).toMatchObject({ overall: "N", category: "5", assessed: "2023-11-02" });
    expect(c2026.uses).toEqual([
      { use: "Recreation", status: "N" },
      { use: "Aquatic Life", status: "N" },
      { use: "Fish Consumption", status: "I" },
      { use: "Wildlife", status: "F" },
    ]);
    expect(c2024.uses.find((u) => u.use === "Fish Consumption")?.status).toBe("F");
  });

  it("keeps only the parameters that are causes, with the uses they affect and when each was first listed", () => {
    expect(c2026.causes).toEqual([
      { name: "BENTHIC MACROINVERTEBRATES BIOASSESSMENTS", uses: ["Aquatic Life"], since: 2014 },
      { name: "ESCHERICHIA COLI (E. COLI)", uses: ["Recreation"], since: 2014 },
    ]);
  });

  it("reads the TMDL schedule and priority, and names no plan when no action is linked", () => {
    expect(c2026.tmdl).toEqual({ actions: [], scheduled: 2026, priority: "High" });
  });

  it("keeps the probable sources as published and leaves stream length out", () => {
    expect(c2026.sources).toEqual(["SOURCE UNKNOWN"]);
    expect(JSON.stringify(c2026)).not.toMatch(/length|miles/i);
  });

  it("names a TMDL only from the actions service", () => {
    expect([...actions.values()]).toEqual([{ id: "21109", name: "Piney Run Watershed", year: 2004 }]);
    expect(parseAssessments(latest, actions).get(PINEY)!.tmdl.actions).toEqual([{ id: "21109", name: "Piney Run Watershed", year: 2004 }]);
    expect(parseAssessments(latest).get(PINEY)!.tmdl.actions).toEqual([]);
    expect(actionIds(latest)).toEqual(["21109"]);
  });

  it("ignores actions that are not TMDLs", () => {
    const other = { items: [{ actions: [{ actionIdentifier: "1", actionName: "Plan", actionTypeCode: "Watershed Plan" }] }] };
    expect(parseActions(other).size).toBe(0);
  });
});

describe("fetchStreamAssessments", () => {
  const serve = (calls: string[] = [], newest: AssessmentsBody = latest): Api =>
    async (url) => {
      calls.push(url);
      if (url.includes("/actions")) return actionsBody;
      return url.includes("reportingCycle=2024") ? cycle2024 : newest;
    };

  it("pairs each awaiting newest cycle with the newest EPA-approved cycle", async () => {
    const calls: string[] = [];
    const units = await fetchStreamAssessments("21VASWCB", [SFBR, PINEY], serve(calls));
    expect(units[SFBR].latest).toMatchObject({ cycle: 2026, status: "awaiting" });
    expect(units[SFBR].approved).toMatchObject({ cycle: 2024, status: "approved", assessed: "2023-11-02" });
    expect(units[PINEY].approved?.tmdl.actions[0].name).toBe("Piney Run Watershed");
    expect(calls).toEqual([
      assessmentsUrl("21VASWCB", [SFBR, PINEY]),
      assessmentsUrl("21VASWCB", [SFBR, PINEY], 2024),
      actionsUrl("21VASWCB", ["21109"]),
    ]);
  });

  it("asks once for a batch of ids, not once per stream", () => {
    expect(new URL(assessmentsUrl("21VASWCB", [SFBR, PINEY], 2024)).searchParams.get("assessmentUnitIdentifier")).toBe(`${SFBR},${PINEY}`);
  });

  it("does not ask again when the newest cycle is already approved", async () => {
    const calls: string[] = [];
    const units = await fetchStreamAssessments("21VASWCB", [SFBR], serve(calls, cycle2024));
    expect(units[SFBR].latest.status).toBe("approved");
    expect("approved" in units[SFBR]).toBe(false);
    expect(calls.filter((u) => u.includes("reportingCycle"))).toEqual([]);
  });

  it("looks further back when the cycle before the newest isn't approved either", async () => {
    const unapproved = { ...cycle2024, items: [{ ...cycle2024.items![0], reportStatusCode: "Organization Final Action - Submittal" }] };
    const api: Api = async (url) => {
      if (url.includes("/actions")) return actionsBody;
      if (url.includes("reportingCycle=2024")) return unapproved;
      if (url.includes("reportingCycle=2022")) return { items: [{ ...cycle2024.items![0], reportingCycleText: "2022" }] };
      return latest;
    };
    const units = await fetchStreamAssessments("21VASWCB", [SFBR], api);
    expect(units[SFBR].approved).toMatchObject({ cycle: 2022, status: "approved" });
  });

  it("has no approved cycle for a stream that was first assessed in the newest one", async () => {
    const api: Api = async (url) => (url.includes("/actions") ? actionsBody : url.includes("reportingCycle") ? { items: [] } : latest);
    const units = await fetchStreamAssessments("21VASWCB", [SFBR], api);
    expect(units[SFBR].approved).toBeNull();
  });
});

describe("createAttainsApi", () => {
  const sleep = async () => {};
  const ok = () => new Response(JSON.stringify({ items: [] }), { status: 200 });

  it("sends the key as a header, never in the URL", async () => {
    const fetchImpl = vi.fn(async () => ok());
    await createAttainsApi("secret-key", fetchImpl as unknown as typeof fetch, sleep)(assessmentsUrl("21VASWCB", [SFBR]));
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("secret-key");
    expect((init.headers as Record<string, string>)["X-Api-Key"]).toBe("secret-key");
  });

  it("retries a rate limit", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "1" } }))
      .mockResolvedValueOnce(ok());
    await expect(createAttainsApi("k", fetchImpl as unknown as typeof fetch, sleep)("https://api.epa.gov/attains/x")).resolves.toEqual({ items: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry a rejected key, and its error never repeats the key", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 403 }));
    const api = createAttainsApi("secret-key", fetchImpl as unknown as typeof fetch, sleep);
    const err = await api("https://api.epa.gov/attains/x").catch((e: Error) => e);
    expect(String(err)).toContain("HTTP 403");
    expect(String(err)).not.toContain("secret-key");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
