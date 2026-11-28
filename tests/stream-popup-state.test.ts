import { describe, expect, it } from "vitest";
import type { Waterbody } from "../lib/attains";
import type { StreamProperties } from "../lib/environment";
import { applyStreamResult, beginStreamPopup, type StreamClick } from "../lib/stream-popup-state";

const props = (id: string): StreamProperties => ({
  id,
  name: id,
  org: "21VASWCB",
  category: "5",
  causes: "bacteria (pathogens)",
  cycle: 2026,
});

const click = (id: string): StreamClick => ({ props: props(id), miles: null, lngLat: [0, 0] });

const found: Waterbody = {
  status: "ok",
  source: "map-service",
  asOf: "2026-11-24",
  org: "21VASWCB",
  assessment: { latest: { status: "approved", cycle: 2024, assessed: null, overall: "N", category: "5", uses: [], causes: [], tmdl: { actions: [], scheduled: null, priority: null }, sources: [] } },
};

describe("stream popup results", () => {
  it("opens on the loading card and ignores an answer for a stream the user already left", () => {
    const first = beginStreamPopup(null, click("a"));
    expect(first.phase).toBe("loading");
    const second = beginStreamPopup(first, click("b"));
    expect(second.token).toBe(first.token + 1);
    expect(second.click.props.id).toBe("b");
    expect(applyStreamResult(second, first.token, { ok: true, found })).toBe(second);
    expect(applyStreamResult(second, second.token, { ok: true, found })?.phase).toBe("ready");
  });

  it("ignores an answer that arrives after the popup has closed and another has opened with a reused count", () => {
    const first = beginStreamPopup(null, click("a"));
    const second = beginStreamPopup(null, click("b"), first.token);
    expect(second.token).not.toBe(first.token);
    expect(applyStreamResult(second, first.token, { ok: true, found })).toBe(second);
    expect(second.phase).toBe("loading");
  });

  it("turns a failed lookup into an error, and a retry will not take the failed request's answer", () => {
    const opened = beginStreamPopup(null, click("a"));
    const failed = applyStreamResult(opened, opened.token, { ok: false });
    expect(failed?.phase).toBe("error");
    const retry = beginStreamPopup(failed, click("a"));
    expect(retry.phase).toBe("loading");
    expect(retry.token).toBe(opened.token + 1);
    expect(applyStreamResult(retry, opened.token, { ok: true, found })?.phase).toBe("loading");
    expect(applyStreamResult(retry, retry.token, { ok: true, found })?.phase).toBe("ready");
  });

  it("keeps the map-service summary when the lookup has no assessment, and a closed popup stays closed", () => {
    const opened = beginStreamPopup(null, click("a"));
    expect(applyStreamResult(opened, opened.token, { ok: true, found: { status: "unavailable" } })?.phase).toBe("summary");
    expect(applyStreamResult(null, opened.token, { ok: true, found })).toBeNull();
  });
});
