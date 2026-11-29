import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/waterbody/route";

const fixture = (...parts: string[]) => readFileSync(path.join(__dirname, "fixtures", ...parts), "utf8");
// Recorded on 2026-11-24: Virginia's 2026 (awaiting) and 2024 (approved) assessments of South Fork Broad Run, and the map service's rows for it and for a Texas bayou.
const latest = fixture("attains-rest", "assessments-latest.json");
const cycle2024 = fixture("attains-rest", "assessments-2024.json");
const actions = fixture("attains-rest", "actions-21109.json");
const mapSfbr = fixture("attains-map", "unit-va-sfbr.json");
const mapTexas = fixture("attains-map", "unit-tx-1013c.json");

const KEY = "SECRET-DATA-GOV-KEY";
const SFBR = "?org=21VASWCB&id=VAN-A09R_SOR01A04";
const TEXAS = "?org=TCEQMAIN&id=TX-1013C_01";
const call = (qs: string) => GET(new Request(`http://localhost/api/waterbody${qs}`));

type Seen = { url: string; key: string | null };
/** A fetch that answers each EPA service from its recording, or fails the ones named in `down`. */
function epa(seen: Seen[], { down = [] as ("api" | "map")[], map = mapSfbr } = {}) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    seen.push({ url, key: new Headers(init?.headers).get("x-api-key") });
    const service = url.startsWith("https://api.epa.gov/attains") ? "api" : "map";
    if (down.includes(service)) return new Response("down", { status: 503 });
    if (service === "map") return new Response(map);
    if (url.includes("/actions")) return new Response(actions);
    return new Response(url.includes("reportingCycle=2024") ? cycle2024 : latest);
  });
}

let logged: string[];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, "error").mockImplementation((...args) => void logged.push(args.join(" ")));
  vi.spyOn(console, "log").mockImplementation((...args) => void logged.push(args.join(" ")));
  vi.spyOn(console, "warn").mockImplementation((...args) => void logged.push(args.join(" ")));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/waterbody with DATA_GOV_API_KEY", () => {
  it("returns the newest assessment beside the newest EPA-approved one", async () => {
    vi.stubEnv("DATA_GOV_API_KEY", KEY);
    const seen: Seen[] = [];
    vi.stubGlobal("fetch", epa(seen));
    const res = await call(SFBR);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/s-maxage=86400, stale-while-revalidate=\d+/);
    const body = await res.json();
    expect(body).toMatchObject({ status: "ok", source: "rest", org: "21VASWCB" });
    expect(body.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.assessment.latest).toMatchObject({ cycle: 2026, status: "awaiting" });
    expect(body.assessment.approved).toMatchObject({ cycle: 2024, status: "approved", assessed: "2023-11-02" });
    // Never the map service when the API answered.
    expect(seen.every((s) => s.url.startsWith("https://api.epa.gov/attains"))).toBe(true);
  });

  it("sends the key as a header only, and never logs it", async () => {
    vi.stubEnv("DATA_GOV_API_KEY", KEY);
    const seen: Seen[] = [];
    vi.stubGlobal("fetch", epa(seen, { down: ["api"] }));
    const res = await call(SFBR);
    expect(seen.filter((s) => s.key).length).toBeGreaterThan(0);
    expect(seen.every((s) => s.key === null || s.key === KEY)).toBe(true);
    expect(seen.some((s) => s.url.includes(KEY))).toBe(false);
    expect(JSON.stringify(await res.json())).not.toContain(KEY);
    expect(res.headers.get("cache-control")).not.toContain(KEY);
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.join("\n")).not.toContain(KEY);
  });

  it("scrubs the key from a network error that echoes it", async () => {
    vi.stubEnv("DATA_GOV_API_KEY", KEY);
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.startsWith("https://api.epa.gov/attains")) throw new Error(`socket closed, X-Api-Key: ${KEY}`);
      return new Response(mapSfbr);
    });
    vi.stubGlobal("fetch", fetchImpl);
    const res = await call(SFBR);
    expect((await res.json()).source).toBe("map-service");
    expect(logged.join("\n")).toContain("[key]");
    expect(logged.join("\n")).not.toContain(KEY);
  });

  it("falls back to the approved cycle from the map service when EPA's API fails", async () => {
    vi.stubEnv("DATA_GOV_API_KEY", KEY);
    vi.stubGlobal("fetch", epa([], { down: ["api"] }));
    const res = await call(SFBR);
    expect(res.status).toBe(200);
    // A stand-in is kept for a shorter time than the full answer.
    expect(res.headers.get("cache-control")).toMatch(/s-maxage=3600,/);
    const body = await res.json();
    expect(body).toMatchObject({ status: "ok", source: "map-service" });
    expect(body.assessment).toEqual({ latest: expect.objectContaining({ cycle: 2024, status: "approved", category: "5" }) });
  });
});

describe("GET /api/waterbody without DATA_GOV_API_KEY", () => {
  it("finds a lake in the area layer when the line layer has no such unit", async () => {
    vi.stubEnv("DATA_GOV_API_KEY", undefined);
    const seen: string[] = [];
    const lake = JSON.parse(mapTexas);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        seen.push(url);
        return new Response(url.includes("/MapServer/2/") ? JSON.stringify(lake) : JSON.stringify({ features: [] }));
      }),
    );
    const res = await call("?org=21FL303D&id=FL3226H3");
    expect((await res.json()).status).toBe("ok");
    expect(seen.map((u) => /MapServer\/(\d)\//.exec(u)![1])).toEqual(["1", "2"]);
  });

  it.each([["unset", undefined], ["blank", "  "]])("never calls the API when the key is %s", async (_name, value) => {
    vi.stubEnv("DATA_GOV_API_KEY", value);
    const seen: Seen[] = [];
    vi.stubGlobal("fetch", epa(seen, { map: mapTexas }));
    const res = await call(TEXAS);
    expect(res.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toMatch(/^https:\/\/gispub\.epa\.gov\/arcgis\//);
    expect(seen[0].key).toBeNull();

    const { assessment, ...rest } = await res.json();
    expect(rest).toMatchObject({ status: "ok", source: "map-service", org: "TCEQMAIN" });
    expect(assessment.approved).toBeUndefined();
    expect(assessment.latest).toEqual({
      status: "approved",
      cycle: 2026,
      assessed: null,
      overall: "N",
      category: "5",
      uses: [
        { use: "Aquatic Life", status: "N" },
        { use: "Recreation", status: "N" },
        { use: "Other", status: "I" },
      ],
      causes: [
        { name: "low oxygen", uses: [], since: null },
        { name: "bacteria (pathogens)", uses: [], since: null },
      ],
      tmdl: { actions: [], scheduled: null, priority: null },
      sources: [],
    });
  });

  it("still answers 200, uncacheable, when EPA is down altogether", async () => {
    vi.stubEnv("DATA_GOV_API_KEY", KEY);
    vi.stubGlobal("fetch", epa([], { down: ["api", "map"] }));
    const res = await call(TEXAS);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "unavailable" });
    expect(logged.join("\n")).not.toContain(KEY);
  });

  it("answers unavailable when the map service doesn't know the unit", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ features: [] }))));
    expect(await (await call(TEXAS)).json()).toEqual({ status: "unavailable" });
  });
});

describe("GET /api/waterbody input", () => {
  it.each(["", "?org=21VASWCB", "?id=X", "?org=21VASWCB&id=", `${SFBR}&x=1`, "?org=a'b&id=c", "?org=TCEQMAIN&id=TX-1' OR '1'='1", `?org=TCEQMAIN&id=${"a".repeat(65)}`])(
    "rejects %j without calling EPA",
    async (qs) => {
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);
      const res = await call(qs);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it("accepts the ids some states use, with spaces and parentheses, and quotes them for the map service", async () => {
    const seen: Seen[] = [];
    vi.stubGlobal("fetch", epa(seen));
    await call(`?org=21NC01WQ&id=${encodeURIComponent("NC12-(27.5)b")}`);
    await call(`?org=21IOWA&id=${encodeURIComponent("IA 06-LSR-1579")}`);
    expect(seen.map((s) => new URL(s.url).searchParams.get("where"))).toEqual([
      "organizationid = '21NC01WQ' AND assessmentunitidentifier = 'NC12-(27.5)b'",
      "organizationid = '21IOWA' AND assessmentunitidentifier = 'IA 06-LSR-1579'",
    ]);
  });
});
