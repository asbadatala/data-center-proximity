import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("ai", () => ({
  generateText: vi.fn(),
  Output: { object: (options: unknown) => options },
}));

import { generateText } from "ai";
import { ASK_MODEL_ID, ASK_MODEL_TIMEOUT_MS, interpretQuestion } from "../lib/interpret-question";

const draft = {
  supported: true,
  place: null,
  radius_mi: null,
  states: ["Texas"],
  county: null,
  status: ["proposed"],
  operator: null,
  reception: ["contested"],
  facility_type: null,
  capacity_mw_min: null,
  capacity_mw_max: null,
  sort: null,
  limit: null,
};

beforeEach(() => vi.mocked(generateText).mockReset());

describe("interpretQuestion", () => {
  it("asks the gateway model for a filter and does not retry", async () => {
    vi.mocked(generateText).mockResolvedValue({ output: draft } as never);
    const result = await interpretQuestion("proposed data centers in Texas with contested reception");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query).toMatchObject({ mode: "catalog", states: ["TX"], status: ["proposed"], reception: ["contested"] });

    const call = vi.mocked(generateText).mock.calls[0][0] as unknown as {
      model: string;
      prompt: string;
      maxRetries: number;
      reasoning: string;
      timeout: number;
      output: { schema: { safeParse: (value: unknown) => { success: boolean } } };
    };
    expect(call.model).toBe(ASK_MODEL_ID);
    expect(call.prompt).toBe("proposed data centers in Texas with contested reception");
    expect(call.maxRetries).toBe(0);
    expect(call.reasoning).toBe("none");
    expect(call.timeout).toBe(ASK_MODEL_TIMEOUT_MS);
    expect(call.output.schema.safeParse(draft).success).toBe(true);
  });

  it("reports an unsupported question and a failed call without inventing a filter", async () => {
    vi.mocked(generateText).mockResolvedValueOnce({ output: { ...draft, supported: false, states: [] } } as never);
    expect(await interpretQuestion("health risks near data centers")).toEqual({ ok: false, reason: "unsupported" });

    vi.mocked(generateText).mockRejectedValueOnce(new Error("gateway down"));
    expect(await interpretQuestion("sites in Ohio")).toEqual({ ok: false, reason: "model_failed" });

    vi.mocked(generateText).mockResolvedValueOnce({ output: null } as never);
    expect(await interpretQuestion("sites in Ohio")).toEqual({ ok: false, reason: "model_failed" });
  });
});
