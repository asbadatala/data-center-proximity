import { describe, expect, it } from "vitest";
import { THEME_INIT_SCRIPT, THEME_KEY, isDark, parseChoice } from "../lib/theme";

describe("parseChoice", () => {
  it("accepts the three choices", () => {
    expect(["system", "light", "dark"].map(parseChoice)).toEqual(["system", "light", "dark"]);
  });
  it("defaults to system for nothing saved or anything unknown", () => {
    expect(parseChoice(null)).toBe("system");
    expect(parseChoice("sepia")).toBe("system");
  });
});

describe("isDark", () => {
  it("follows the OS only for system", () => {
    expect(isDark("system", true)).toBe(true);
    expect(isDark("system", false)).toBe(false);
  });
  it("lets an explicit choice override the OS", () => {
    expect(isDark("dark", false)).toBe(true);
    expect(isDark("light", true)).toBe(false);
  });
});

describe("THEME_INIT_SCRIPT", () => {
  const run = (saved: string | null, osDark: boolean) => {
    const classes = new Set<string>();
    const doc = { documentElement: { classList: { toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) } } };
    const store = { getItem: (k: string) => (k === THEME_KEY ? saved : null) };
    new Function("matchMedia", "document", "localStorage", THEME_INIT_SCRIPT)(
      () => ({ matches: osDark, addEventListener() {} }),
      doc,
      store,
    );
    return classes.has("dark");
  };
  it("agrees with isDark for every saved value and OS setting", () => {
    for (const saved of [null, "system", "light", "dark", "junk"])
      for (const os of [true, false]) expect(run(saved, os), `${saved}/${os}`).toBe(isDark(parseChoice(saved), os));
  });
});
